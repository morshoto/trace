# Private Session Log v3

The [SDK types and validators](../../packages/sdk/src/replay-v3.ts) define the wire shapes. Run `pnpm contracts` to check the [invented goldens](../../fixtures/synthetic/v3/) in both producer and dashboard tests. This projection has no public sharing semantics. Never pass it to a renderer or export.

## Scope and migration

An inspection may add a `log` without changing Session v1 or Activity v2. Validate it with `readReplay(requestedKey, log)` at the private boundary. On missing data, `legacyReplay(session, activity)` checks the aligned versions, keys, event IDs and order. It keeps ordinary messages without inferring a phase, hides context behind an omission, strips tool output and demotes child developer labels to unknown. Absent telemetry stays null. No consent, inferred adoption or score migrates. A malformed projection must fail closed, never fall back to a different session.

The reader epoch invalidates old source and prefix fingerprints. Run sync again to rebuild. Existing cache files carry no new transcript. Same-revision projections enter conflict detection. Each subsequent change to the projection of existing source bytes must update the epoch in sync.ts. Readers should assemble projections in a stable field order before hashing.

## Identity and attribution

The key consists of provider, session ID and revision. A physical event has one ID and source order within this scope. The source segment and line start at one, block starts at zero or is null. Reuse the legacy event ID when available so branch, parent and tool links still resolve through Session and ReplayDetail. Multiple displayed items from one physical event share coordinates, agent and UTC millisecond time, including null. Increasing item numbers within the event identify separate entries without changing daily counts. Omitted rows may leave gaps in order. An explicit gap records missing evidence.

EvidenceSpan v3 adds event, agent (null for main), item, option (null for event text, otherwise a zero-based option index) and half-open UTF-16 start and end. Do not normalize, translate or split surrogate pairs. Resolve against the requested revision. Never search by label or time. Only observed, main-actor developer evidence can support an authored action. A goal is context, a question is offered by the assistant, and a gap is uncertain. Unknown and child events remain individually navigable.

## Questions and replies

Scope each call ID and zero-based question index by key and agent. Retain source option order, repeated labels and optional aligned descriptions. Only the adapter decodes serialized tool arguments. Discard hidden material, use a gap for malformed records and never turn a transport acknowledgement into a reply. Compare exact question text, order and observed attribution before matching the reply text. A unique exact option yields a choice. A different nonempty answer yields free text. Missing, blank or uncertain evidence stays pending. Repeated options or conflicting replies are ambiguous. Selection never establishes consent to an action outside this recording.

`matchReplies` preserves the question and references the actual reply event and its time. `unmatchedReplies` retains unlinked replies, including conflicts, for neutral display at their own positions. Never reorder the source timeline. The golden answers file records the expected four outcomes in source order.

## Summaries

- Usage distinguishes missing counters (null), measured zero and partial or complete coverage. Cached input is part of input. Total is input plus output when all three are comparable. Output bins cover consecutive half-open ranges of measured samples from zero in source order, never more than 20. Each bin must sum its exact sample slice. Each sample carries its own nullable UTC measurement time for range filtering. Use one source anchor per measurement, including neutral omitted events for telemetry-only records. An empty sample list means unknown output. A measured zero retains a zero sample. Each model turn points to a source event, with null for unknown.
- A sample keeps its original measurement `event`. Optional `target` identifies the observed assistant message to which the Codex reader attached the cumulative counter. Require an adjacent source line in the same segment and validated replay key. Reject foreign, hidden, child and future destinations. Without a target, only a directly visible message at the measurement event itself is eligible. Keep unmatched samples inspectable with navigation disabled. Resync older indexes for reader epoch v3.8.
- An execution has a revision-local ID, an event anchor, kind, non-repeating names, match quality, nullable exit, duration and time. One execution can count toward several names. Skill references use safe identifiers or a pattern flag and inherit the execution anchor. Neither file access nor a pattern demonstrates skill execution. The adapter must allowlist recognized names and omit arguments, output, sensitive values and paths.
- Use a stable opaque key and disambiguated basename for directories. Map absent directory metadata to a filterable unknown facet in aggregate queries. Never expose ancestors. The workspace reports inclusive UTC date limits (null means unbounded), hour of day 0–23 and scoped session keys. Pass an independently obtained active snapshot to `readWorkspace(scope, value)`. Reject foreign or stale session keys, duplicate membership and drill-down buckets outside their directory. Multiple executions can share a session. Missing output is null, never an invented zero.

Version 3 defines the shared surface. Provider decoding, aggregation, CLI output and the interactive pages ship in their respective issues.
