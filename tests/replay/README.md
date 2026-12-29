# CLI and SDK checkpoint

Use the same integrated SHA for both sides. From a clean checkout run

```sh
pnpm install --frozen-lockfile
pnpm build
node --test tests/replay/*.test.mjs
for provider in codex claude; do
  for scenario in unevaluated unknown_date view_only; do
    node tests/replay/compare.mjs "$provider" "$scenario"
  done
done
node tests/replay/benchmark.mjs
```

For each pair, use the corresponding #69 selector. Supply one optional third
argument to compare.mjs, a JSON file containing only the rendered metadata
in the emitted shape. Use provider, id, numeric revision, events in order
with id, speaker and UTC epoch millisecond time or null, and capability
with tier and reason. A mismatch exits 1 without dumping either side.
check.test.mjs changes just the first speaker in each disposable copy.

The SDK starts from invented v1 normal envelopes. Add UTC observations
0, 1, 1 for dated cases. Remove version certainty for view_only. Sync,
listing and scoped detail each run in a fresh process. Compare with frozen
normalized metadata before checking an optional browser capture. The
matrix is the oracle, never an SDK input. Source digests bracket replay.
Block fetch, TCP connect and UDP send in child processes. This is scoped
instrumentation, not a machine-wide traffic audit. No renderer in this test.

## Local measurement

Apple M4 Pro, 64 GiB, macOS 26.5.1 arm64, Node 22.24.0, pnpm 10.28.0.
20 process launches per timed group, equal provider counts. Wall time
includes startup, discovery, decoding, full rebuild, flush, rename and
result collection. Fixture creation, priming, source hashing and separate
restart verification are outside the timer. OS caches warm. Median of
middle two and nearest-rank p95 in milliseconds.

| Input | Bytes | Events | Median | p95 | PRD |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100 files, no prior index | 46,475 | 300 | 63.88 | 68.24 | 3,000 |
| One Codex append among 1,000 indexed files | 467,398 | 3,001 | 122.76 | 133.87 | 1,000 |

Both groups met the provisional limits on these small synthetic files.
The second group rereads all files. No incremental implementation or
live-provider claim. The script prints every sample. Recovery checks
kill a disposable process immediately before rename and test cache
corruption, deletion, duplicates and malformed input.
