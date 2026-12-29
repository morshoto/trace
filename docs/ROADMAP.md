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
| [v0.0.10](https://github.com/morshoto/trace/milestone/10) | Integration & Release Candidate | Validate real workflows and a clean install. Freeze the package and record an independent release decision. |
| [v0.1.0](https://github.com/morshoto/trace/milestone/11) | First Public MVP Release | Publish the verified npm package and GitHub release with setup, privacy and usage documentation. |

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

### v0.0.10 — Integration and release candidate

Freeze features. Record AC1–6 results on authorized real local sessions and synthetic adversarial cases. Run provider compatibility, recovery, speed, memory and privacy checks. Confirm cache removal, no source mutations, no unexpected external traffic and no excluded content in exports. Publish only sanitized evidence.

Inspect the npm pack manifest and tarball for logs, secrets and unintended files. Test a clean install, CLI, dashboard, uninstall and offline viewing. Freeze the commit and package digest. Independent QA records a release decision against that exact artifact. Any material change triggers a new candidate and affected tests. An optional v0.1.0-rc.1 is separate from latest.

### v0.1.0 — First public MVP

Confirm the approved package name, license, supported runtimes and installation command. Publish the approved artifact to npm and create the matching GitHub release. Verify installation from the registry. Include CLI reference, profile examples, privacy and removal instructions, synthetic demo data, screenshots, changelog and known limitations.
