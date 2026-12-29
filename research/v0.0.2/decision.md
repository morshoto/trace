# Feasibility decision · [#13](https://github.com/morshoto/trace/issues/13)

**R4 · Conditional go for D1 design.** Keep production ingestion and automatic developer credit gated. The evidence supports a synthetic contract exercise. No personal transcript was accessed and no provider release was validated end to end. Require #9, #10 and #12 to land before adopting this record.

## Observations

On an M4 Pro with 64 GiB, the synthetic 100-file empty-index p95 was 3.014 ms for Codex and 3.933 ms for Claude. Refreshing one known file among 1,000 took 0.038 and 0.057 ms at p95. The costs exclude discovery, process startup and persistence. Codex positional identity survived exact copies. Claude UUIDs preserved forks. Neither method established authorship from a user envelope alone.

The two offline prompts both excluded the assistant proposal. One mislabeled a revision. The browser's warm rules path took 36.4 ms at p95 over 20 trials. A separate four-finding local model pilot took 1,815.7 ms at p95 over five trials. These workloads differ. Neither establishes hosted Codex latency. Cancellation preserved the displayed result.

## Proposed input policy

| Tier | Inputs | Reason |
| --- | --- | --- |
| Supported | Synthetic envelopes and explicit IDs exercised by the replay tests, plus reviewed synthetic evidence | Known expectations permit deterministic regression checks |
| View-only | Authorized unvalidated versions with recognizable fields, incomplete branches, uncertain speakers, child prompts and partial sessions | Show recoverable facts and gaps without assigning developer credit |
| Unsupported | Unapproved inputs, unrecognized formats, corrupt archives and conflicting identity for scoring | Consent, safe decoding or stable attribution is absent |

Never open unapproved inputs. An unknown record inside a readable approved file should leave a gap while valid neighbors remain inspectable. No blanket support follows from a version string.

## Decisions and ownership

| Capability | Verdict | Basis | Owner and next check |
| --- | --- | --- | --- |
| Codex | Conditional go | [R1](https://github.com/morshoto/trace/blob/eca8f950d90e2c0f89c7810c368ce84e421925bb972d8f383d5ff04a3efa1ed6/research/v0.0.2/codex.md) positional replay | Research A must validate approved CLI, desktop and IDE samples and rewritten resumes |
| Claude Code | Conditional go | [R2](https://github.com/morshoto/trace/blob/823353dc8cbfdd319d99422e14c50837862ef64f7f1a25e9e254e953e02f3ba7/research/v0.0.2/claude.md) branch replay | Research B must confirm installed versions, missing agent IDs and spawn linkage |
| Evidence | Conditional go | [R3a](./scoring.md) one label error | Research C must expand adversarial cases and obtain independent correction review |
| Team scoring | Go | [R3a](./scoring.md) deterministic weighted arithmetic | Team A must retain coverage and missing values in D2 and suppress incompatible comparisons |
| External inference | No-go | [R3a](./scoring.md) no approved destination or provider trial | Research C must verify consent, allowed payload, token limits, endpoint and latency before activation |
| Evaluate | Conditional go | [R3b](./bridge.md) local IPC and AC3 | Team B must verify packaged transport, larger histories, persisted runs and slow cancellation |

## D1 handoff

For [#14](https://github.com/morshoto/trace/issues/14), Team A should propose a schema version separate from provider version. Include source identity, provider session and event IDs, revision, source order, parent edge, agent scope and block index. Label derived positions explicitly. Keep child instructions and tool results distinct from developer messages. Store model and usage as optional scoped observations with an unknown state. Never sum repeated cumulative snapshots.

Replay exact duplicates once. Flag conflicting IDs, unknown kinds, partial records and unresolved parents. Reject invalid references before scoring. Require positive resume and fork examples plus negative collision, missing parent and tool attribution cases. Both teams should review the fixtures before freezing the contract. Keep inferred labels, weights and user corrections in D2, separate from source events.

Run `node --test research/v0.0.2/*.test.mjs` on Node 22.24.0 after integrating the tracks. CI exercises synthetic cases only. Revisit this decision when authorized version samples and representative end-to-end measurements exist.
