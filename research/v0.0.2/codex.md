# Codex replay · [#9](https://github.com/morshoto/trace/issues/9)

**R1 · Conditional for controlled replay.** An authorized read-only compatibility check found a vscode source label in 0.169.1 records. Keep this format view-only. CLI and desktop transcript capture remain untested. A source string alone cannot authenticate a surface.

| Field | Synthetic 1.0 CLI | Synthetic 2 CLI, desktop, vscode | 0.169.1 · vscode label |
| --- | --- | --- | --- |
| Session ID | Available via session_meta.id | Available | Available |
| Provider event ID | Unavailable, derived from session and line | Unavailable | Unavailable as a universal identifier |
| Order | Available within one file | Available | Available within file |
| Speaker and message | Conditional on semantic event_msg | Available for user_message case only | Conditional, developer authorship unavailable from transport alone |
| Tool result and call ID | Conditional on response_item | Untested | Conditional, text blocks and strings. Call ID may be absent |
| Model | Conditional on turn_context | Untested | Conditional |
| Usage | Conditional cumulative token_count | Untested | Conditional |
| Child lineage | Conditional on thread_spawn parent in separate unversioned case | Untested | Conditional, parent field observed |

The local check read only the authorized sample and verified unchanged source bytes. The matrix records format support only. All published examples and measurements are synthetic. Unmapped records and user transport without semantic attribution left gaps. The reader extracts text blocks from structured assistant and tool content and marks unreadable blocks.

The child case treats inherited instructions as context. An explicit subagent source without a parent still marks context and a lineage gap. Cumulative usage describes the last session in replay, never per-message cost. No reliable mapping from child prompt to human intent was established.

## AC1 observations

Repeated metadata resumes the session. Equal utterances at different positions survive. Mirrored transport messages are skipped, so transport-only conversations lose text. Function outputs retain tool identity. A gzip archive plus its original produces one event. Zstd also decodes. Corrupt or missing sources leave a gap and other files remain readable. A truncated tail, malformed line and compaction marker produce three gaps around surviving text. Compaction cannot recover discarded history.

Exact copies share positional IDs. Rewritten prefixes and separately numbered fragments can collide. Keep conflicting copies out of scoring and do not infer a cross-file chronology. Limit this whole-file reader to small, trusted inputs. No decompression quota is enforced.

## Local measurement

Run `node --test research/v0.0.2/codex*.test.mjs` and `node research/v0.0.2/codex-bench.mjs` on Node 22.24.0. No network or model required. Measured on Apple M4 Pro, 64 GiB, macOS 26.5.1. Peak process RSS across the harness was 125,632 KiB including fixture setup.

| Work | Bytes read | Events indexed | n | Median ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty index, 100 files | 167,090 | 2,000 | 20 | 2.279 | 2.777 |
| One appended file among 1,000 | 1,750 | 20,001 | 20 | 0.029 | 0.040 |

Each repetition creates files, starts an empty Map, populates the remaining 900 entries outside timing and rereads the single known changed file. Times cover read, decode and Map replacement. Nearest-rank p95. OS caches were warm. Discovery, change detection, persistence and process startup are excluded. Both medians fit the provisional budgets for this narrow workload. Validate real versions, larger files and end-to-end indexing before claiming product performance.

## Installed protocol cross-check

With codex-cli 0.180.0, run `codex app-server generate-json-schema --out .trace/schema` and inspect v2/ThreadReadResponse.json. Thread requires id, sessionId, source, cliVersion, modelProvider and turns. Model and parentThreadId are optional. Turn exposes ordered items. ThreadItem distinguishes userMessage, hookPrompt, agentMessage, functionCallOutput and subAgentActivity. This is an alternate protocol for future validation. Its field names and guarantees cannot be projected onto raw JSONL. No live thread was requested.
