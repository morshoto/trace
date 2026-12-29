# Feasibility decision · [#13](https://github.com/morshoto/trace/issues/13)

**R4 · Conditional go for D1 design.** Keep production ingestion and automatic developer credit gated. The evidence supports a synthetic contract exercise. A limited read-only compatibility check left source bytes unchanged. No provider release was validated end to end. Published examples and timing workloads are synthetic.

## Observations

On an M4 Pro with 64 GiB, the synthetic 100-file empty-index p95 was 2.777 ms for Codex and 4.254 ms for Claude. Refreshing one known file among 1,000 took 0.040 and 0.048 ms at p95. The costs exclude discovery, process startup and persistence. Codex positional identity survived exact copies. Claude UUIDs preserved forks. Neither method established authorship from a user envelope alone.

The Codex vscode label did not establish developer authorship. Structured tool blocks were recoverable, but some user-role transport lacked semantic attribution. Child prompts remain context even without lineage. Claude records provided message identity and usage, with unresolved parents and unverified child linkage. Preserve gaps and allow inspection without developer scoring.

The two offline prompts both excluded the assistant proposal. One mislabeled a revision. The browser's warm rules path took 36.4 ms at p95 over 20 trials. A separate four-finding local model pilot took 1,815.7 ms at p95 over five trials. These workloads differ. Neither establishes hosted Codex latency. Cancellation preserved the displayed result.

## Proposed input policy

| Tier | Inputs | Reason |
| --- | --- | --- |
| Supported | Synthetic envelopes and explicit IDs exercised by the replay tests, plus reviewed synthetic evidence | Known expectations permit deterministic regression checks |
| View-only | Authorized Codex 0.169.1 and Claude Code 2.1.231 records with recognizable fields, incomplete branches, uncertain speakers, child prompts and partial sessions | Show recoverable facts and gaps without assigning developer credit |
| Unsupported | Unapproved inputs, unrecognized formats, corrupt archives and conflicting identity for scoring | Consent, safe decoding or stable attribution is absent |

Never open unapproved inputs. An unknown record inside a readable approved file should leave a gap while valid neighbors remain inspectable. No blanket support follows from a version string.

## Decisions and ownership

| Capability | Verdict | Basis | Owner and next check |
| --- | --- | --- | --- |
| Codex | Conditional go | [R1](https://github.com/morshoto/trace/blob/a9eb7c0b82ad628b8ed75e3251c80b4a04ad4110a939ea41bebb404b781e2cd7/research/v0.0.2/codex.md) positional replay | Research A must verify transport authorship, CLI and desktop records and rewritten resumes |
| Claude Code | Conditional go | [R2](https://github.com/morshoto/trace/blob/ebe7db3f54b6cb1311556fe9d58c3b73fb9004127fac4ef67243aeec9af2f779/research/v0.0.2/claude.md) branch replay | Research B must confirm unresolved ancestors, missing agent IDs and spawn linkage |
| Evidence | Conditional go | [R3a](./scoring.md) one label error | Research C must expand adversarial cases and obtain independent correction review |
| Team scoring | Go | [R3a](./scoring.md) deterministic weighted arithmetic | Team A must retain coverage and missing values in D2 and suppress incompatible comparisons |
| External inference | No-go | [R3a](./scoring.md) no approved destination or provider trial | Research C must verify consent, allowed payload, token limits, endpoint and latency before activation |
| Evaluate | Conditional go | [R3b](./bridge.md) local IPC and AC3 | Team B must verify packaged transport, larger histories, persisted runs and slow cancellation |

## D1 handoff

For [#14](https://github.com/morshoto/trace/issues/14), Team A should propose a schema version separate from provider version. Include source identity, provider session and event IDs, revision, source order, parent edge, agent scope and block index. Label derived positions explicitly. Keep child instructions and tool results distinct from developer messages. Store model and usage as optional scoped observations with an unknown state. Never sum repeated cumulative snapshots.

Replay exact duplicates once. Flag conflicting IDs, unknown kinds, partial records and unresolved parents. Reject invalid references before scoring. Require positive resume and fork examples plus negative collision, missing parent and tool attribution cases. Both teams should review the fixtures before freezing the contract. Keep inferred labels, weights and user corrections in D2, separate from source events.

Run `node --test research/v0.0.2/*.test.mjs` on Node 22.24.0 after integrating the tracks. CI exercises synthetic cases only. Revisit this decision when authorized version samples and representative end-to-end measurements exist.
