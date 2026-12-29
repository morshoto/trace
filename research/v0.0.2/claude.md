# Claude Code replay · [#10](https://github.com/morshoto/trace/issues/10)

**R2 · Conditional for controlled replay.** No personal transcripts were authorized for this run. The local files are invented. No installed Claude Code release is certified.

| Field | Synthetic version 1.0 | Other / installed versions |
| --- | --- | --- |
| Session and message IDs | Available via sessionId and uuid | Untested |
| Block identity | Provider ID unavailable, derive from session, agent, uuid and block index | Untested |
| Order | Available within file, conditional across files | Untested |
| Speaker and message | Conditional on matching role and recognized content | Untested |
| Tool result | Available in tool_result blocks, link conditional on tool_use_id | Untested |
| Model | Conditional on assistant message.model | Untested |
| Usage | Conditional on message.usage, emitted once per message | Untested |
| Child session | Conditional on agentId or isSidechain, spawn link unavailable in sample | Untested |

## AC1 observations

The a→b and a→c fork retains both branches. Replaying the shared root from a resumed file adds no second root. A conflicting UUID retains the first record with a warning. One malformed line and one unresolved parent produce two gaps without losing the next sibling. A mixed user envelope yields separate tool and user blocks. A child can reuse the root UUID under its own agent ID. Child and meta prompts stay outside developer credit.

File order is the supplied order. An ancestor appearing later produces a conservative gap. Child records without an agent ID can collide with their parent. Sidechain flags cannot prove human intent, and text alongside a tool result still needs authorship review. Unrecognized blocks, missing content and role mismatches are gaps. Read only small trusted files because replay buffers the input.

## Local measurement

Run `node --test research/v0.0.2/claude*.test.mjs` and `node research/v0.0.2/claude-bench.mjs` on Node 22.24.0. No network or model required. Measured on Apple M4 Pro, 64 GiB, macOS 26.5.1. Peak process RSS across the harness was 135,024 KiB including fixture setup.

| Work | Bytes read | Events indexed | n | Median ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty index, 100 files | 256,800 | 2,000 | 20 | 3.401 | 3.933 |
| One appended file among 1,000 | 2,679 | 20,001 | 20 | 0.040 | 0.057 |

Each repetition creates files, starts an empty Map, populates the remaining 900 entries outside timing and rereads the single known changed file. Times cover read, decode and Map replacement. Nearest-rank p95. OS caches were warm. Discovery, change detection, persistence and process startup are excluded. Both medians fit the provisional budgets for this narrow workload. Validate real versions, larger files and end-to-end indexing before claiming product performance.
