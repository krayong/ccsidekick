---
"ccsidekick": patch
---

Show context usage against the window its percentage counts against (`24% (98k/400k)`). Claude Code 2.1.336 and later report the percentage against the auto-compact window, so dividing by the full model window beside it no longer matched.
