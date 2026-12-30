# Trace technical design · v0.0.3

**Legacy v1 freeze.** The [research decision](../research/v0.0.2/decision.md) supports developing against synthetic examples. Provider compatibility, production ingestion and automatic credit remain open. The freeze takes effect when [the handoff](https://github.com/morshoto/trace/pull/40) merges after joint approval and green integration checks.

The SDK and UI reviewer agents independently approved the same [v1 baseline](../contracts/v1/baseline.json) at [829722a](https://github.com/morshoto/trace/pull/39). It covers the executable contracts, both synthetic providers and 24 dashboard/share pairs. The three reviewed schema changes protect child attribution and source identity, enforce proposal chronology, and separate private previews from approved projections. The fixture bytes remained unchanged. The signed-off scope is synthetic data exchange. No production compatibility is implied.

## Start the two consumers

Use Node 22.24.0 and pnpm 10.28.0 from the [contributor setup](../README.md). From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm contracts
for provider in codex claude; do
  node packages/sdk/examples/contract.mjs "$provider"
  node apps/dashboard/examples/contract.mjs "$provider"
done
```

The [SDK example](../packages/sdk/examples/contract.mjs) starts from synthetic raw records. The [headless dashboard example](../apps/dashboard/examples/contract.mjs) reads the private dashboard and approved projection separately and recomputes weighted coverage. Each normal session has three events, a score of 80, coverage of 0.6 and one topic. The two processes must agree. These scripts demonstrate data exchange. They do not launch the product or establish visual acceptance.

## Architecture decisions

### ADR 1 · Isolate input readers

Team A owns read-only discovery, provider-specific parsing, local indexing and the CLI. Emit [Session v1](../contracts/v1/session.md) with explicit gaps and attribution. Preserve source coordinates and original identities. Use the provider plus session ID for identity and the revision for invalidation. Treat unknown versions as view-only pending validation. The [R1 and R2 evidence links](../research/v0.0.2/decision.md) document the limits of positional deduplication and child attribution.

Team B owns navigation, themes, fixture loading, dashboard state and visual QA. Use the [normalized v2 matrix](../fixtures/synthetic/v2/) for v0.0.4. The [v1 pairs](../fixtures/synthetic/v1/golden/) remain regression inputs. Do not parse provider logs in the UI. Expose a local list/detail interface returning only the requested session. SDK and UI owners jointly review schema changes.

### ADR 2 · Local execution and caching

Prefer a short-lived local worker with scoped IPC. No persistent HTTP listener or account is required. The [bridge experiment](../research/v0.0.2/bridge.md) used a test binding. Packaging and crash recovery remain undecided. Pin each request to the active session revision and reject stale completions. Commit successful results atomically. Cancellation, failure and timeout leave the last successful result visible.

Use [Review v1](../contracts/v1/evaluation.md). Cache extracted evidence by session revision, extractor version and correction revision. Include model, prompt, profile version and configuration identity in scored-result keys. Reweight locally when scores suffice. Re-extract for unsupported evidence requests. Keep incompatible growth series separate. Provide local deletion and rebuild of derived data without touching originals. The [prompt experiment](../research/v0.0.2/scoring.md) found a revision labeled as adoption. Require evidence review and retain corrections separately.

### ADR 3 · Minimize disclosure

External inference defaults off. Before any future remote call, require team policy, explicit user consent, endpoint and payload preview. Never silently retry remotely. The private dashboard may contain sensitive material. Pass only [Share v1](../contracts/v1/sharing.md) to isolated presentation and export consumers. Invalidate approval after edits. Block empty selection. Render plain text safely and inspect standalone bytes, embedded state and image metadata. Renderer security and real-world redaction quality remain open.

### ADR 4 · Measure at the user boundary

Use the [PRD budgets](PRD.md). On specified hardware record event count, bytes, cache state, n, median and p95. Target 3 s for 100 sessions, 1 s for one update among 1,000, 100 ms for cached detail or weights, about 5 s for a new prompt and 1 s per basic export format. Show progress and Cancel after five seconds. The five-run local model pilot reached 1.82 s p95 with four excerpts. It does not predict hosted latency or full-history cost.

## Readiness checklist

| Scope | Available now | Gate before claiming product acceptance |
| --- | --- | --- |
| F1 · AC1 | Provider replay and gap cases | Team A and B compare real resumed timelines and tool attribution |
| F2 · AC2 | Evidence-linked scores and missing coverage | Team B verifies accessible explanations and evidence navigation |
| F3 · AC2 | Proposal and action separation, correction overlay | Team A checks uncertain speakers and corrections on authorized examples |
| F4 · AC5 | Selected briefing and empty-selection block | Team B rehearses editing and revocation in the private view |
| F5 · AC4 | One point per session and compatibility checks | Both teams verify sample sizes, date ranges and suppressed deltas |
| F6 · AC5, AC6 | Four renderer inputs and presentation allowlist | Team B checks actual offline files, metadata and consented meeting transfer |
| F7 · AC3 | Scoped results and cancellation rehearsal | Team A verifies worker recovery, persistent history and no changes to B |

- [x] Independent headless consumers agree on the two synthetic normal cases.
- [x] Negative checks cover invalid references, stale approval and unauthorized fields.
- [x] Team A and Team B reviewer agents approved the versioned schemas and expected outputs after [migration checks](../contracts/v1/validation.md).
- [x] The [merge record](https://github.com/morshoto/trace/pull/40) tracks integration checks and prerequisite merges for the v1 freeze.

## First v0.0.4 integration checkpoint

The [#47 decision](https://github.com/morshoto/trace/issues/47) controls the synthetic split. Start only from its verified main commit. Team A supplies SDK and CLI output for the same synthetic session that Team B opens offline from normalized v2 data. Compare provider, session and revision, event IDs in replay order, speaker, UTC timestamps including null, eligibility and reason. Stop on disagreement, disclosure, mutation or unexpected traffic. No live provider certification, external inference or release is authorized.

Migrate a validated v1 copy to private v2 with null dates and no inherited consent. Preserve original bytes and approvals for rollback using the original readers. Use v2 capability for all new scoring and v2 growth for activity comparisons. See the [handoff](../contracts/v2/handoff.md) for limits and reproduction.

## Local client v2

Use the [typed client](../contracts/v2/client.d.mts) and [operation semantics](../contracts/v2/handoff.md) for synthetic integration. The SDK owns source decoding. Dashboard code consumes validated projections and scoped results. The double has no persistent endpoint.

## Browser transport v1

A short-lived 127.0.0.1 listener adapts the existing validated worker IPC.
The private launch link carries a fresh random capability in its fragment,
removed before routing and retained only in tab session storage for refresh.
Treat this link like a password. Do not log request bodies or capabilities.
Require the exact Host, matching Origin and bearer capability for bounded
JSON POSTs. No CORS, ambient cookies, arbitrary files or client-selected
filesystem destinations. Deny framing and disable caching. Ctrl+C or worker
exit closes the listener. A restart requires a fresh link.

Development adds Vite HMR. Production serves only built dashboard assets.
Explicit demo and injected headless clients remain supported. The adapter
preserves request schemas, revision checks, worker-held approvals and
cancellation. A presentation uses a separate origin with only a revocable
projection capability. Never forward the dashboard credential to it.
The trust boundary assumes a trusted local machine, browser and extensions.
