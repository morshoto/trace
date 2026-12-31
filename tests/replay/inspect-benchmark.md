# Installed detail benchmark · #264

The updated private build met 100 ms p95 on both paths across 60 samples
per path. **Under higher contention the first 20-sample block missed both
targets.** Two further blocks passed. Preserve the first result and repeat
with the frozen v0.1.0 package for #146 after #145.

## Reproduce

Use the pinned Node 22.24.0 and pnpm 10.28.0. Build each revision with
`pnpm install --frozen-lockfile`, `pnpm build` and
`node scripts/package.mjs OUTPUT` into its own empty directory. From each
output directory run `npm install --offline --ignore-scripts --no-audit --no-fund ./trace-mentor-0.0.11.tgz`.
Use the two installed executables from those directories, in order.

```sh
node tests/replay/inspect-benchmark.mjs "$BEFORE/node_modules/.bin/trace-mentor" "$AFTER/node_modules/.bin/trace-mentor"
```

Run once per block. A single executable also works for #146.
Private trial archive hashes (SHA-256) from this comparison:

- Before `233078e` · `a6f645ed14734ec138f7a17f9780bf9f78505d68d4c9ce6b587b1a89c7e15020`
- After `4e75661` · `2368f11c39b4e90b31e6fd072436e790f0b68f31ea2ad20a49bbdb891eaf27d3`

macOS 26.5.1 arm64, M4 Pro, 14 cores, 64 GiB, npm 10.2.4. Shared machine,
concurrent builds and tests, uncontrolled OS caches. One-minute load averages
at block start/end were 25.42/24.88, 18.36/16.52 and 16.52/14.56.

Each block reconstructs the #146 workload with invented records. Start with
1,510,895 bytes across 1,000 alternating Codex 0.169.1 and Claude Code
2.1.231 files, ten developer messages each. Use separate caches and the
same input tree. Append one linked message to the last Claude session per
round, alternating the first build. For each build, sync, inspect the new
revision and inspect it again. Time each installed inspect from spawn
through exit, including stdout collection. Setup, sync, JSON assertions
and source hashes are outside the clock. Abort on any failure, warning,
revision or event mismatch, changed input, or differing response. All 240
timed processes passed these checks.

## Results in milliseconds

Each cell gives median / nearest-rank p95, range, and count above 100 ms.
Rows have 20 observations per build except pooled rows with 60. Pooled
percentiles use all observations, including the higher-load block.

| Block | Path | Before | After |
| --- | --- | --- | --- |
| 1 | After append | 107.23 / 147.48, 100.02–215.19, 20 | 72.75 / 105.32, 67.66–106.69, 2 |
| 1 | Repeat | 107.32 / 205.88, 101.86–210.90, 20 | 72.55 / 105.09, 66.42–108.41, 2 |
| 2 | After append | 102.82 / 112.92, 96.39–123.58, 15 | 68.99 / 74.39, 66.11–76.19, 0 |
| 2 | Repeat | 103.43 / 118.99, 93.33–119.99, 15 | 70.58 / 76.25, 66.92–77.35, 0 |
| 3 | After append | 102.31 / 109.06, 96.02–111.35, 16 | 68.95 / 74.44, 64.18–74.73, 0 |
| 3 | Repeat | 101.70 / 110.36, 93.96–113.15, 14 | 70.73 / 75.74, 65.94–76.58, 0 |
| Pooled | After append | 103.43 / 143.10, 96.02–215.19, 51 | 70.32 / 94.74, 64.18–106.69, 2 |
| Pooled | Repeat | 104.11 / 129.46, 93.33–210.90, 49 | 70.93 / 91.76, 65.94–108.41, 2 |

## Diagnostic profile

Separately instrumented Node filesystem and JSON calls in five alternating
fresh processes per build at revision 11. Median dynamic import took
40.70 / 43.11 ms before / after and the instrumented inspect call took
88.33 / 23.22 ms. The latter excludes process lifetime and includes probe
overhead. Source descriptor checks dropped from 500 to 1, canonical path
lookups from 1,009 to 11 and JSON parses from 14 to 12. All 510 lstat calls
remained. The SDK regression also checks both index rereads using same-size
edits before and during replay. Only one index parse is necessary for
unchanged bytes. Process startup and module loading still cost time.

The appended file differs in size from its neighbors. Equal-size candidates
still require full content hashing. Incomplete tails and multiple candidate
fingerprints keep the full scan. No timing claim covers those cases, a
loaded workstation in general, or the future release archive.
