# Evaluate bridge · [#12](https://github.com/morshoto/trace/issues/12)

**R3b · Conditional go for a local bridge.** A file-based page invokes Node through a Playwright binding. A child process owns session history and communicates over IPC. There is no HTTP listener. This tests local invocation and rendering. A packaged desktop transport remains undecided.

## Measurements

Apple M4 Pro, 64 GiB, macOS 26.5.1, Node 22.24.0, Playwright Core 1.56.1 and headless Chrome 160.0.8195.44. Start at the click handler and stop on the second animation frame after updating the visible result. This allows a paint opportunity, without measuring physical pixels. The browser was already open. Nearest-rank p95.

| Path | n | Median ms | p95 ms | Work |
| --- | ---: | ---: | ---: | --- |
| Cold | 20 | 56.95 | 67.4 | Spawn worker, construct sessions, extract and score |
| Warm prompt | 20 | 31.3 | 36.4 | Change from decision@1 to audit@1 using existing findings |
| Cache | 20 | 32.5 | 37.2 | Repeat prompt and weights |
| Weight edit | 20 | 32.5 | 37.6 | Reaggregate 40/60 instead of 60/40 |
| Full | 20 | 32.6 | 37.1 | Force re-extraction and scoring in the worker |
| Offline model pilot | 5 | 1,785.2 | 1,815.7 | Launch local model and score four excerpts |

Each rules cycle uses 100 synthetic A events (6,591 JSON bytes) in the listed order. The display renders a score and link count. Cache and weight paths met the 100 ms target in this setup. Frame scheduling limits comparisons between fast paths. The warm prompt selects a known rubric. No language model ran in the first five rows.

The separate pilot filters nine fixed rows to four findings and issues one 502-byte prompt to [the R3a model](./scoring.md) per click. Each call consumed 120 input and 22 generated tokens, zero remote tokens. Five repeated prompts with a new process each time fit five seconds. This is a small warm-filesystem sample. Its p95 is the maximum. It provides no guarantee for larger histories, unseen prompts, cold disk or hosted Codex. The pilot tests latency and ID validation, not calibration.

## AC3 and fallback

B throws on event access. The driver verified zero B runs, exactly one A addition per success and zero additions on failure or cancellation. Invalid weights and interrupted work retained the last visible result. A separate model abort also preserved that result. Session replacement invalidates the cache. History is in memory for one worker lifetime. The model pilot is separate from the AC3 history test.

Keep the previous run visible while working. After five seconds show continued progress with Cancel. On failure offer retry or manual review, never an implicit network request. For large sessions require explicit full analysis when prepared evidence cannot answer the prompt. The prototype assumes a single active evaluation and does not implement crash recovery.

## Reproduce from the repository root

Use installed Chrome and the local GGUF described in R3a for the optional last command.

```sh
node --test research/v0.0.2/*.test.mjs
npm install --prefix ./node_modules/bench --no-package-lock --ignore-scripts playwright-core@1.56.1
driver="$PWD/node_modules/bench/node_modules/playwright-core/index.mjs"
node research/v0.0.2/browser.mjs "$driver"
node research/v0.0.2/model-browser.mjs "$driver" "$MODEL_GGUF"
```
