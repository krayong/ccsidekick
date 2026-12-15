import { COMPACT_URGENT_PCT, type SignalLevel } from "../domain";
import type { Payload, TranscriptScan } from "../sources";

import { contextBand } from "./signals";

export interface ContextInfo {
	/** Claude Code's `used_percentage`: `usedTokens` against the auto-compact window (100 = compaction fires), or against `windowSize` when auto-compact is off. */
	readonly usedPct: number;
	readonly usedTokens: number;
	readonly windowSize: number;
	/**
	 * Estimated window `usedPct` counts against, back-computed from `usedTokens`: the auto-compact window, or
	 * `windowSize` when the percentage agrees with it. Absent until the payload reports usage.
	 */
	readonly pctWindow?: number;
	readonly band: SignalLevel;
	readonly compactions: number;
	/** Cache-read share of input-class tokens, 0–100. */
	readonly cacheHitPct: number;
	/** True once `usedPct` passes the auto-compact-imminent cutoff; trips the `compact_hint` pressure mood. */
	readonly compactPressure: boolean;
}

/** The estimated window is shown to this grain: `used_percentage` is too coarse to resolve it any finer. */
const PCT_WINDOW_STEP = 100_000;

/**
 * The payload carries no auto-compact window, so recover it as `usedTokens / usedPct`. `used_percentage`
 * arrives rounded, so the estimate snaps to `windowSize` when that lies inside the rounding interval, and
 * otherwise rounds to `PCT_WINDOW_STEP`; when that would land below the tokens in use the raw estimate stands.
 */
function pctWindow(usedPct: number, usedTokens: number, windowSize: number): number | undefined {
	if (usedPct < 1 || usedTokens <= 0 || windowSize <= 0) return undefined;
	const lo = (usedTokens * 100) / (usedPct + 0.5);
	const hi = (usedTokens * 100) / (usedPct - 0.5);
	if (windowSize >= lo && windowSize <= hi) return windowSize;
	const est = (usedTokens * 100) / usedPct;
	const rounded = Math.round(est / PCT_WINDOW_STEP) * PCT_WINDOW_STEP;
	return Math.min(rounded < usedTokens ? Math.round(est) : rounded, windowSize);
}

/**
 * Context-window usage and compactions. The band uses the fixed context cutoffs (`signals.contextBand`);
 * `cacheHitPct` is the payload's `prompt_cache.hit_ratio` as a percent, falling back (older CLIs, or a null
 * ratio) to `cache_read / (input + cache_read + cache_creation)` over the transcript; `compactPressure` trips when usage
 * passes the auto-compact-imminent cutoff.
 */
export function deriveContext(payload: Payload, scan: TranscriptScan): ContextInfo {
	const cw = payload.context_window;
	const usedPct = cw?.used_percentage ?? 0;
	const usedTokens = cw?.total_input_tokens ?? 0;
	const windowSize = cw?.context_window_size ?? 0;

	const t = scan.tokens;
	const cacheCreation = t.cache_creation_5m + t.cache_creation_1h;
	const denom = t.input + t.cache_read + cacheCreation;
	const hitRatio = payload.prompt_cache?.hit_ratio;
	const cacheHitPct =
		hitRatio !== undefined ? hitRatio * 100
		: denom > 0 ? (t.cache_read / denom) * 100
		: 0;

	const estWindow = pctWindow(usedPct, usedTokens, windowSize);

	return {
		usedPct,
		usedTokens,
		windowSize,
		...(estWindow !== undefined ? { pctWindow: estWindow } : {}),
		band: contextBand(usedPct),
		compactions: scan.compactions,
		cacheHitPct,
		compactPressure: usedPct > COMPACT_URGENT_PCT,
	};
}
