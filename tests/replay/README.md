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

## Evaluation redraw

Use the pinned Node, pnpm and Playwright Chromium versions. After installing
dependencies, run from the repository root on an idle machine.

```sh
git rev-parse HEAD
pnpm install --frozen-lockfile
pnpm --filter @trace-internal/dashboard exec playwright install chromium
pnpm build
sh tests/browser-suite.sh redraw 9
node apps/dashboard/qa/evaluation-timing.mjs
```

CI checks four production browser actions and five workload and sampling
controls without gating on runner speed. The final command measures 20
rounds of all four paths, rotating the first action each round. Each trial
starts a new headless dashboard with a dedicated indexed copy of the
unchanged synthetic Codex normal control and a two-axis local profile.
The production worker uses the deterministic local rubric. There is no
model inference, remote call or estimate for a larger history.

| Path | State before confirmation | Expected result |
| --- | --- | --- |
| cache | Matching completed attempt | Validated cache hit, total 60 |
| weights | Matching chart, proposed weights 40 and 40 | Total 50, history unchanged |
| reuse | Prior success on a different prompt | Warm analysis, new local scoring, total 60 |
| fresh | No analysis or score | Cold analysis and local scoring, total 60 |

The clock runs in Chromium from the click event on Run evaluation or
Apply weights through two consecutive animation frames showing the expected
applied attempt, total and both meters (100 and 0). This includes a rendering
opportunity and excludes user reading time, browser startup, indexing,
priming, profile preview and subsequent persisted-history checks. A cache
hit can reuse unchanged pixels. The new applied attempt must still match
the saved ID. The source bytes must remain unchanged.

Keep the revision and JSON together. It includes hardware, load, input
sizes and per-path milliseconds in trial order. Report the middle-pair
median and nearest-rank p95 (19th of 20), range and misses over 100 ms
for weights and about 5,000 ms for the new prompt. A failed trial or wrong
mode suppresses that distribution and exits unsuccessfully. Do not retry
individual samples or pool the paths.

The separate cancellation probe waits 5.1 seconds after a local SDK double
starts. It checks abort propagation, the persisted cancellation, the prior
success and the ignored late reply. Its delay and cancellation time are
outside the browser measurements.
