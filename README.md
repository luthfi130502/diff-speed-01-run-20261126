# Diff Speed — Faster drop-in for makefun-diff 1.0.0

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/luthfi130502/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/luthfi130502/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in replacement for make.fun's own `makefun-diff` 1.0.0: it
answers exactly as the reference does on every case, only faster. It is an
entry for the [make.fun bounty "Diff two texts faster, 27 November 2026"](https://make.fun/bounty/diff-speed-01-run-20261126).

## How it works

- Lines are interned to small integers once, so line equality is one integer
  compare (the id's low bit marks a bare final line with no trailing newline).
- Common prefix, then common suffix, then Myers's greedy search over the
  middle, with the deletion winning every tie and no edge-diagonal pruning —
  the same script the reference returns.
- The search keeps one `Int32Array` of furthest-x positions per edit count,
  and the script is recovered by walking those rows back down. No per-step
  objects, no linked-list history.
- The middle slices are copied with sentinel tails, so the snake is a single
  integer compare per step with no bounds checks.
- The search runs inside the diagonal band a shortest path can use (a multiset
  lower bound on the edit distance plus 2500). When the bound is at or above
  the true distance the banded search returns exactly the unbanded script;
  when it finds nothing the search retries with the widest band, so the
  answer stays exact either way.
- Patch formatting mirrors the reference exactly (header line, hunks with 3
  lines of context, runs merged at most 6 kept lines apart, `%` after a line
  with no trailing newline).

## Results (kit `grade-local`, practice set)

- 4/4 cases passed, L1 regrade reproduced byte for byte.
- About 2.9x faster end to end than the house baseline (577–632 ms vs
  1670–1841 ms on the practice set); the diff itself runs about 4.5x faster.
- Fuzzed against the reference: 3,013 small random cases x 3 band slacks plus
  200 medium cases (100–1500 lines) — 0 mismatches. Deterministic: two runs
  produce byte-identical output.

## Layout

- `solve.js` — the fast diff implementation
- `main.ts` — the make.fun hand-in driver (unchanged house driver)
- `LICENSE` — MIT

## License

MIT — see [LICENSE](LICENSE).
