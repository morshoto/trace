# Codex replay · [#9](https://github.com/morshoto/trace/issues/9)

**R1 · Conditional for controlled replay.** No personal records were authorized for this run. The examples model a JSONL envelope, not a verified product release. CLI, desktop and IDE builds remain untested. A source string alone cannot authenticate a surface.

| Field | Synthetic 1.0 CLI | Synthetic 2 CLI, desktop, vscode | Installed versions on all surfaces |
| --- | --- | --- | --- |
| Session ID | Available via session_meta.id | Available | Untested |
| Provider event ID | Unavailable, derived from session and line | Unavailable | Untested |
| Order | Available within one file | Available | Untested |
| Speaker and message | Conditional on semantic event_msg | Available for user_message case only | Untested |
| Tool result and call ID | Conditional on response_item | Untested | Untested |
| Model | Conditional on turn_context | Untested | Untested |
| Usage | Conditional cumulative token_count | Untested | Untested |
| Child lineage | Conditional on thread_spawn parent in separate unversioned case | Untested | Untested |

The child case treats inherited instructions as context. Cumulative usage describes the last session in replay, never per-message cost. No reliable mapping from child prompt to human intent was established.

## AC1 observations

Repeated metadata resumes the session. Equal utterances at different positions survive. Mirrored transport messages are skipped, so transport-only conversations lose text. Function outputs retain tool identity. A gzip archive plus its original produces one event. Zstd also decodes. Corrupt or missing sources leave a gap and other files remain readable. A truncated tail, malformed line and compaction marker produce three gaps around surviving text. Compaction cannot recover discarded history.

Exact copies share positional IDs. Rewritten prefixes and separately numbered fragments can collide. Keep conflicting copies out of scoring and do not infer a cross-file chronology. Limit this whole-file reader to small, trusted inputs. No decompression quota is enforced.

## Local measurement

Run `node --test research/v0.0.2/codex*.test.mjs` and `node research/v0.0.2/codex-bench.mjs` on Node 22.24.0. No network or model required. Measured on Apple M4 Pro, 64 GiB, macOS 26.5.1. Peak process RSS across the harness was 125,888 KiB including fixture setup.

| Work | Bytes read | Events indexed | n | Median ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty index, 100 files | 167,090 | 2,000 | 20 | 2.281 | 3.014 |
| One appended file among 1,000 | 1,750 | 20,001 | 20 | 0.031 | 0.038 |

Each repetition creates files, starts an empty Map, populates the remaining 900 entries outside timing and rereads the single known changed file. Times cover read, decode and Map replacement. Nearest-rank p95. OS caches were warm. Discovery, change detection, persistence and process startup are excluded. Both medians fit the provisional budgets for this narrow workload. Validate real versions, larger files and end-to-end indexing before claiming product performance.

## Installed protocol cross-check

With codex-cli 0.180.0, run `codex app-server generate-json-schema --out .trace/schema` and inspect v2/ThreadReadResponse.json. Thread requires id, sessionId, source, cliVersion, modelProvider and turns. Model and parentThreadId are optional. Turn exposes ordered items. ThreadItem distinguishes userMessage, hookPrompt, agentMessage, functionCallOutput and subAgentActivity. This is an alternate protocol for future validation. Its field names and guarantees cannot be projected onto raw JSONL. No live thread was requested.
