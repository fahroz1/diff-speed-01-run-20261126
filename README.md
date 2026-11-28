# Diff two texts faster — make.fun entry

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/fahroz1/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/fahroz1/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own `makefun-diff` 1.0.0: `solve.js` returns
exactly the same patch for every `{ old, new }` input, and `main.ts` is the
driver the harness runs (`node /bot/main.ts`).

## How it is fast

- Every line is interned to one small integer id, so a line comparison is a
  single integer compare instead of a string compare.
- The common prefix and suffix are trimmed first, then Myers's greedy
  search runs on the integer arrays with flat `Int32Array` V rows — no heap
  object is built per search step.
- The edit script is rebuilt by backtracking through the stored V rows,
  replaying the reference's exact rule: furthest into the old text wins, a
  deletion wins a tie, no step past either text's end, no edge diagonal
  pruned.
- The patch writer follows the same hunk rule: 3 kept lines of context,
  runs at most 6 kept lines apart share a hunk, deletions before insertions
  inside a run, `%` after a line that ends its text with no newline.

## Layout

- `solve.js` — `run(input)`, the diff itself (dependency-free ES module).
- `main.ts` — reads `/input/cases.json`, answers each case with `run`,
  writes `/output/answers.json`.
- `LICENSE` — MIT.

## License

MIT — see [LICENSE](LICENSE).
