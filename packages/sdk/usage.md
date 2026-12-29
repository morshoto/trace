# Private usage series

After sync, read `log.usage` from SDK inspection, CLI `inspect --json` or the
local worker's scoped detail response. The [v3 contract](../../contracts/v3/replay.md)
validates the revision, anchors, sample order and bin totals. A changed snapshot
requires reopening the worker. This reader revision invalidates older cache
fingerprints. Run sync to rebuild them.

The adapters pass only accepted, deduplicated rows to the SDK projection.
Raw rows exist only for this read. A telemetry record absorbed into an earlier
v1 message gets its own `lineN` omission in v3. The existing Session, Activity
and UTC stats use their original events and timestamps. Do not add the v3
measurements to those totals.

## Supported observations

- Codex uses `turn_context` and assistant fallbacks for model turns. A
  supported usage envelope with a turn ID can establish or fill a model.
  Missing or unsafe model identifiers stay null. Only the main actor is
  summarized. Unsupported or child records do not supply counters.
- Read `token_usage_record` payload counters, `usage` or `token_usage`,
  and `token_count` info. Prefer `total_token_usage` snapshots over
  `last_token_usage` deltas within one observation. Cached input is already
  part of input. Compute total from input and output when both exist.
- Difference snapshots before date filtering. An unchanged snapshot
  contributes nothing, and a counter decrease begins a fresh baseline.
  Intervening deltas advance the baseline. Pair opposite-channel observations
  once when their turn IDs agree (or both are absent and timestamps match)
  and all shared delta counters agree. Retain distinct same-channel deltas.
  Without stable IDs, overlapping partial histories and coincident identical
  measurements can remain ambiguous.
- Claude assistant usage is read once per accepted message across its blocks.
  Add cache creations and cache reads to uncached input and report only
  reads as cached input. A repeated UUID in another actor's scope cannot
  take the main message's event anchor. Only synthetic layouts were checked.
- Null is unavailable. A measured zero has a sample. Partial observations
  count only measured fields. An uncovered turn lowers coverage. Incomparable
  totals stay null. Aggregate overflow suppresses the counters without
  discarding the session.

## Output bins and verification

For N measured outputs in source order use K = min(N, 20) bins. Bin i covers
indices from floor(i × N / K) inclusive to floor((i + 1) × N / K) exclusive.
Sum the samples in that slice. N = 0 gives no bins. Measurement UTC times
may be absent or out of order. Bins are independent of wall-clock intervals.

Run `pnpm exec vitest run usage.test.ts projection.test.ts stats.test.ts`
and `pnpm build`. The build compares the [synthetic cases](../../fixtures/synthetic/v3/usage.json)
across SDK inspection, built CLI and worker, including a stale worker after
resync. The focused tests also cover 41 observations, partial counters,
model changes, actor collisions and unchanged daily totals.
