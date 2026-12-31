# Trace MVP release roadmap

[Product requirements](PRD.md) · [Milestones](https://github.com/morshoto/trace/milestones) · [Open issues](https://github.com/morshoto/trace/issues)

The first public npm release is v0.1.0. Earlier versions are engineering checkpoints. A closed milestone does not imply a published package. The [distribution decision](distribution.md) selects trace-mentor. Dates remain open.

## Release sequence

| Version | Milestone | Exit condition |
| --- | --- | --- |
| [v0.0.1](https://github.com/morshoto/trace/milestone/1) | Project Foundation | Reproduce setup, local checks and CI from a clean clone. Document contribution and licensing decisions. |
| [v0.0.2](https://github.com/morshoto/trace/milestone/2) | Data Acquisition Research | Run Codex, Claude Code and evaluation studies in parallel. Record supported inputs, latency and a feasibility decision. |
| [v0.0.3](https://github.com/morshoto/trace/milestone/3) | Data Contract & Mock | Freeze versioned schemas, synthetic fixtures and contract tests. Hand off the technical design to both teams. |
| [v0.0.4](https://github.com/morshoto/trace/milestone/4) | SDK & Dashboard Foundation | List local sessions in the CLI and launch a lightweight dashboard using shared fixtures. |
| [v0.0.5](https://github.com/morshoto/trace/milestone/5) | Session Explorer | Search real sessions and verify speaker attribution and event order across CLI and UI. |
| [v0.0.6](https://github.com/morshoto/trace/milestone/6) | Decision Intelligence | Trace proposals, developer decisions and verification results back to evidence. |
| [v0.0.7](https://github.com/morshoto/trace/milestone/7) | Evaluation Engine | Re-evaluate one session with a team profile. Preserve previous runs and measure time to redraw. |
| [v0.0.8](https://github.com/morshoto/trace/milestone/8) | Growth & Mentoring | Compare compatible evaluations and edit discussion topics for a 1:1. |
| [v0.0.9](https://github.com/morshoto/trace/milestone/9) | Export & Presentation | Present and export only approved fields from one session as HTML, Markdown, PNG or Mermaid. |
| [v0.0.10](https://github.com/morshoto/trace/milestone/10) | Private integration | Retain the historical NO-GO and offline results. |
| [v0.0.11](https://github.com/morshoto/trace/milestone/12) | Browser dashboard | Verify loopback isolation, startup and browser parity. |
| [v0.1.0](https://github.com/morshoto/trace/milestone/11) | Local-first public MVP | Obtain two independent verdicts on the exact publishable package before separate publication. |
| [v0.1.1](https://github.com/morshoto/trace/milestone/13) | Opt-in AI evaluation | Verify team prompts and Codex CLI integration separately. |

## Foundation and feasibility

Start with #1, #5 and #7 in parallel. Complete onboarding in #8 before the three research tracks. Use the Chore template for research, Feature for shared capabilities and QA for test work. The issue body lists prerequisites and verification steps.

### v0.0.1 — Project Foundation

Establish a repeatable workspace. Check the complete contributor flow before relying on CI for research.

- [#1](https://github.com/morshoto/trace/issues/1) [Chore] Bootstrap the TypeScript and pnpm workspace
- [#2](https://github.com/morshoto/trace/issues/2) [Chore] Standardize lint, formatting, type checks and unit tests
- [#3](https://github.com/morshoto/trace/issues/3) [Chore] Run quality checks on pull requests and main
- [#4](https://github.com/morshoto/trace/issues/4) [Chore] Keep pre-commit checks fast and scoped to staged files
- [#5](https://github.com/morshoto/trace/issues/5) [Docs] Define contributor guidance and local data boundaries
- [#6](https://github.com/morshoto/trace/issues/6) [Chore] Validate Trace issue and PR templates
- [#7](https://github.com/morshoto/trace/issues/7) [Chore] Resolve license, npm package and CLI naming
- [#8](https://github.com/morshoto/trace/issues/8) [Docs] Validate the README and fresh-clone contributor workflow

### v0.0.2 — Data Acquisition Research

Run A, B and C concurrently. C begins with hand-written examples and then benchmarks the UI path. Record the go/no-go decision before freezing contracts.

- [#9](https://github.com/morshoto/trace/issues/9) [Chore] Research A — Reconstruct Codex sessions from local records
- [#10](https://github.com/morshoto/trace/issues/10) [Chore] Research B — Reconstruct Claude Code branches and subagents
- [#11](https://github.com/morshoto/trace/issues/11) [Chore] Research C — Test evidence extraction and team scoring
- [#12](https://github.com/morshoto/trace/issues/12) [Chore] Research C — Benchmark Evaluate and prototype a local UI bridge
- [#13](https://github.com/morshoto/trace/issues/13) [Chore] Decide MVP feasibility from the three research tracks

### v0.0.3 — Data Contract & Mock

Agree on event identity first. Develop raw fixtures alongside the decision model. Pair them with golden outputs, enforce contracts in CI and publish the technical handoff.

- [#14](https://github.com/morshoto/trace/issues/14) [Feature] Define versioned session and event contracts
- [#15](https://github.com/morshoto/trace/issues/15) [Feature] Model decisions, evidence and comparable evaluation runs
- [#16](https://github.com/morshoto/trace/issues/16) [Feature] Define the briefing and single-session export contract
- [#17](https://github.com/morshoto/trace/issues/17) [QA] Build synthetic Codex and Claude Code replay fixtures
- [#18](https://github.com/morshoto/trace/issues/18) [QA] Publish golden dashboard and export fixture pairs
- [#19](https://github.com/morshoto/trace/issues/19) [QA] Enforce shared contract tests in CI
- [#20](https://github.com/morshoto/trace/issues/20) [Docs] Publish the technical design and approve the two-team handoff

## Two-team delivery

Both teams work against the same versioned fixtures. Changes to the shared contract require joint review and updated expected outputs. Each row ends with a working demonstration.

| Version | Team A · SDK and CLI | Team B · Frontend and QA | Joint demonstration |
| --- | --- | --- | --- |
| v0.0.4 | Discover both providers, implement local indexing and CLI help, sync and sessions | Build navigation, themes, fixture loader and visual regression baseline | CLI lists local records and the dashboard opens offline with synthetic data |
| v0.0.5 | Parse messages and tools, filter, aggregate usage and add incremental updates | Build overview, search, detail and a virtualized timeline | Compare actual session order and speakers across both surfaces, F1 / AC1 |
| v0.0.6 | Extract evidence, decisions, risks and outcomes with caching | Add decision cards, source navigation and corrections | Distinguish agent proposals from developer choices, F3 / AC2 |
| v0.0.7 | Load versioned profiles, score, re-evaluate and retain previous runs | Render skill maps, metric explanations, profile selection and cancellation | Compare two profiles and measure redraw latency, F2 and F7 / AC2–3 |
| v0.0.8 | Group compatible evaluations and generate selected discussion topics | Show trends, missing data, period filters and editable briefings | Review a 1:1 agenda without mixing incompatible runs, F4 and F5 / AC4 |
| v0.0.9 | Build redaction, approved projections and format writers | Preview fields, render PNG and open a separate presentation window | Verify selected-only HTML, Markdown, PNG and Mermaid and rehearse a meeting, F6 / AC5–6 |

## Release engineering

### v0.0.10 — Private integration

The private 0.0.10 archive received a NO-GO. Its offline checks remain historical. Reopened release checks require fresh evidence.

### v0.0.11 — Browser dashboard

Keep #245–#252 under their current owners. Record the transport included at freeze. Reconcile browser contract changes with the local-only policy and verify the installed launcher, isolation and shutdown. Never approve a source-only workflow.

### v0.1.0 — Local-first public MVP

1. Team A prepares a publishable, local-only package (#262), fixes installed detail latency (#264) and proves eligibility on an authorized real Codex session (#147 preflight). Team B aligns the dashboard, installation and privacy guide (#263). Keep Claude Code experimental until live compatibility is verified.
2. Team A freezes trace-mentor@0.1.0 once from clean integrated main (#145). Record source SHA, lockfile, runtime, manifest and archive SHA-256. Team B independently verifies the same bytes. Exclude logs, secrets, caches and unintended files.
3. Team A measures performance and verifies compatibility and recovery (#146–#147). Team B tests clean installation, removal, privacy, selective export, native dialogs and a consented synthetic 1:1 (#148–#150). Both verify AC1–6. Any byte change requires a new freeze and fresh checks.
4. Team B consolidates both independent verdicts in [#152](https://github.com/morshoto/trace/issues/152). Missing evidence or unresolved blockers mean NO-GO. Stop at release readiness.
5. Only after separate authorization, publish the approved bytes, tag the verified commit, create the GitHub release and verify registry installation. Include support limits, privacy guidance, removal instructions and synthetic examples.

### v0.1.1 — Opt-in AI and Codex CLI

Complete real team-prompt evaluation (#238) and the separate Codex CLI adapter (#261). Require per-run consent, verifiable isolation, actual synthetic-input inference and measured latency. No automatic fallback or transfer of prior approvals.
