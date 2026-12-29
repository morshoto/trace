# Session statistics · #100

After the [synthetic sync](README.md), run the built CLI from the repository
root. Use the same explicit root and cache. Omit `--json` to see a summary
and a table of daily activity.

```sh
node apps/cli/dist/index.js stats --root "$dir/input" --cache "$dir/.trace" --json
node apps/cli/dist/index.js stats --root "$dir/input" --cache "$dir/.trace" --provider codex
```

The SDK computes `sessionStats(readIndexedSessions(cache, root), filters)`
from the greatest revision of each provider and session ID. Identical
replays count once. Divergent copies of one revision fail. A changed
source requires another sync. Only the aggregate and the five most recent
matching session summaries leave the SDK. Recent rows keep their original
dates and full counts for navigation.

- `--provider` accepts codex or claude. Optional `--from` and `--to` take
  inclusive YYYY-MM-DD dates in UTC. Use activity dates for Explorer
  drill-downs. A session spanning midnight can contribute to both days.
- `events` includes gaps and unknown dates. Without date bounds,
  `unknownDates` counts events omitted from `daily`. A date bound excludes
  unknown dates and sessions without matching events.
- `observedSessions` counts sessions with at least one usage observation
  in scope. Divide by `sessions` for coverage when nonempty. Missing usage
  is null. An observed zero is 0. Partial observation can undercount usage.
- Message deltas count once. For cumulative observations the first value
  counts in full. An increase adds the difference, a repeat adds zero and
  a decrease starts a new counter. Compute differences in replay order
  before filtering. Attribute a delta to the UTC day of its observation,
  even if it spans days. Missing intermediate samples and unobserved resets
  prevent precise allocation.

In the synthetic SDK test, Codex snapshots 10, 10, 15, 3 and 8 yield 23.
The last observation adds five undated tokens. Claude adds five message
tokens. The daily buckets show 10 and 13 against a total of 28.
Run `pnpm exec vitest run packages/sdk/src/stats.test.ts` and after
`pnpm build`, run `node --test apps/cli/stats.test.mjs`.
