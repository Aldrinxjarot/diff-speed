# diff-speed-01 — a faster makefun-diff

[![competition](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Aldrinxjarot/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Aldrinxjarot/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

Bounty: https://make.fun/bounty/diff-speed-01-run-20261126

A drop-in replacement for makefun-diff 1.0.0: `solve.js` exports
`run(input)`, which returns makefun-diff's own patch of a case's
`{ old, new }` texts as one string, byte for byte as the reference
answers. `main.ts` is the harness driver: it reads every case from
`/input/cases.json`, answers each with `run`, and writes
`/output/answers.json`.

The speedup comes from interning lines to integer ids so the Myers
greedy search compares integers, and from running that search over
typed arrays — one snapshot row per edit count, backtracked with the
same furthest-point, deletion-on-a-tie choice rule that built it.

Verified against the reference on the kit's practice set and on
generated cases of the same shape: every answer identical.
