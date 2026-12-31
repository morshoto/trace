# Trace | Product requirements

Local-first MVP · 2026-12-30 · [Release roadmap](ROADMAP.md)

Trace helps developers revisit decisions they made with coding agents, discuss evidence with a mentor and choose a next learning goal. It runs on the developer's machine. The developer decides what to show.

## Release scope

**v0.1.0** runs entirely on the developer's machine. Importing Codex logs remains a core feature. The Trace CLI and dashboard support inspection, Decision Review, Skill Map, comparable Growth, private 1:1 notes and approved single-session sharing. English and Japanese controls preserve original evidence. Local rubric results describe observed matches and coverage. They cannot establish a person's understanding from arbitrary prose.

The installed package must reject AI evaluation and Codex CLI execution even with stale preferences or environment overrides. No provider credentials, remote inference or model subprocesses are needed or allowed. Keep unsupported sessions readable with clear reasons. Never treat missing evidence as zero.

**v0.1.1** owns opt-in team-prompt AI evaluation ([#238](https://github.com/morshoto/trace/issues/238)) and a separate installed Codex CLI integration ([#261](https://github.com/morshoto/trace/issues/261)). Require a trusted configuration, isolation, a scoped preview and explicit approval for each run. Verify actual results and latency separately per adapter. CLI use may involve network access.

## Who it serves

A code review preserves the final diff. During a 1:1, explaining discarded alternatives and verification steps often requires reconstructing a long conversation. Sharing a full transcript also exposes unrelated work.

- **Trainees** inspect and correct extracted decisions, then choose a safe excerpt.
- **Mentors** review the selected material over Meet or Zoom without signing in.
- **Teams** distribute versioned local rubrics as files. AI instructions are deferred to v0.1.1.

Centralized monitoring, employee rankings, personnel decisions and collaborative meeting notes are outside scope. Feedback and commitments stay in the team's existing Google Docs, Notion or Confluence notes.

## First successful session

1. Index authorized local Codex records using the Trace CLI. Label Claude Code compatibility experimental until independently verified. Open the dashboard and select one conversation.
2. Follow a chart to a specific developer statement. Compare it with the agent's suggestion and the observed outcome.
3. Select a local rubric profile and press **Evaluate**. Review changes to the axes, evidence and scores for this session only.
4. Edit a question, preview the approved fields and share the dedicated presentation window.
5. Export the same selection to meeting notes. Revisit the topic later using comparable sessions.

For example, an agent suggests retrying a failed write. The developer defers retries until duplicate prevention is checked. Trace highlights the developer's risk observation. Verification remains unknown until a result is recorded. A useful discussion question is “What would make this write safe to retry?”

## Functional requirements

| ID | Capability | Minimum observable behavior |
| --- | --- | --- |
| F1 | Session Explorer | Filter by date, agent and keyword. Preserve event order, separate developer, assistant and tools, and indicate gaps. |
| F2 | Skill Map | Render default or custom axes with explanations and evidence links. Distinguish zero from insufficient evidence. |
| F3 | Decision Review | Separate proposals, adoption, revision, deferral, rationale and results. Allow correction or exclusion without editing the original. |
| F4 | 1:1 Briefing | Suggest editable topics and questions from selected decisions. Block sharing with an empty selection. |
| F5 | Growth Tracking | Show period, sample size and change across comparable sessions. Explain exclusions and missing comparisons. |
| F6 | Export Studio | Start from one session, choose fields and preview standalone HTML, Markdown, PNG or a Mermaid decision diagram. |
| F7 | Evaluation Engine | Apply default criteria, load local profiles, score one session and retain earlier runs with evidence. |

**Presentation Mode** opens a separate window populated exclusively from the approved projection. Exclude navigation to the private dashboard, history, other session names, search suggestions, global growth metrics, file paths and raw-log links.

Deferred candidates include multi-session exports, PDF and SVG, visual profile editing, bulk re-evaluation and additional providers.

## Evaluation semantics

Default candidates include explanation of technical reasoning, problem decomposition, consideration of alternatives, risk management, hypothesis testing and decision-making. Attribute only observed behavior to the developer. Token volume and message counts do not measure skill.

- A team profile defines stable metric IDs, labels, scoring examples, scales, weights, aggregation rules, missing-data handling and version. Do not execute arbitrary configuration code.
- Retain source event references, rationale, attribution and status. Keep corrections separate. Exclude uncertain authorship from developer evidence.
- The proposed default divides the sum of weighted scores by the sum of observed weights. Show coverage and omit the total when usable weight is zero. An 80 with 60% weight and one missing 40% metric yields 80 with 1/2 metrics and 60% coverage. Suppress deltas across different coverage.
- Recalculate weights locally. Distinguish cached results from new local rubric runs. Free-form team prompts require v0.1.1.
- Record session revision, profile ID and version, prompt and configuration hashes, model and run time. Separate incompatible series. Re-evaluating a session does not create a new growth observation.
- Show running, complete, insufficient evidence and failure states. Continue showing progress after five seconds. Allow cancellation and clearly identify the last successful result.

## Local operation and privacy

Read approved sources without modifying them. Allow users to delete and rebuild indexes and analysis caches. Require no hosted API, persistent HTTP server, remote database, account or deployment. The v0.1.0 application must not transmit session data externally. A short-lived local browser connection must remain restricted to loopback. Preserve browsing, existing results, manual selection and export when inference is unavailable.

Start with selected summaries, decisions and questions. Exclude transcripts, code, command output and absolute paths by default. Mask likely secrets and require review. Build a separate allowlisted payload for all renderers. Check source HTML, embedded JSON, diagram text and image metadata for excluded content. Publish only synthetic examples, screenshots and CI inputs.

## Experience and performance

Use a lightweight overview with labeled activity charts and drill-downs. Preserve the selected event when navigating between timeline, decision and evaluation. Keep Evaluate, Present and Export scoped to the open session. Support light and dark themes, large histories and empty, loading and error states.

CLI operations should include sync, sessions, inspect, stats, analyze, decisions, evaluate, growth, briefing, export and dashboard, with machine-readable output where appropriate. Names remain provisional.

| Operation | Provisional target |
| --- | --- |
| Index 100 sessions, excluding inference | ≤3 s |
| Update one appended session among 1,000 | ≤1 s |
| Cached detail or weight recalculation | ≤100 ms each |
| v0.1.1 only — new AI prompt on prepared evidence, click to redraw | About 5 s |
| Basic single-session export | ≤1 s, measured per format |

Record Apple Silicon model, memory, runtime, provider, input sizes, event counts, cache conditions, sample counts, median and p95. Separate cold starts, warm evaluation and full reanalysis. Document misses and fallback behavior before deciding scope.

## Acceptance scenarios

For v0.1.0, verify one explicitly authorized real Codex session locally and read-only through import, inspection, attribution, eligible rubric execution and history. View-only replay alone is insufficient. Record only sanitized outcomes. Test both provider formats synthetically. For each provider, verify resumed input first, then keep one synthetic session revision throughout the mentoring flow with a second session present. Check native cancellation, saved bytes and a separately consented human screen-share using synthetic material. Keep private notes and raw transcripts out of shared views. Report live, simulated and manual results separately.

Both teams must verify the same publishable package digest. Missing mandatory evidence blocks sign-off. The [release decision](https://github.com/morshoto/trace/issues/152) does not authorize publication.

| ID | Test | Expected result |
| --- | --- | --- |
| AC1 | Resume and re-index each provider | Correct ordering and speakers, no duplicates, gaps reported without blocking other sessions. |
| AC2 | Agent alone proposes a test | No credit for developer verification. Each supported finding links to evidence. |
| AC3 | Run the local rubric again on A with B present, then interrupt a run | Only A gains a completed result. Earlier results remain available. |
| AC4 | Mix reruns, profile versions and missing evidence | No duplicate growth points or misleading comparisons. |
| AC5 | Place unique markers in B and excluded fields of A | No marker appears in presentation, output bytes, metadata or embedded state. HTML opens offline. |
| AC6 | Conduct a consented local rehearsal | Complete setup, inspection, evaluation, discussion, screen sharing and transfer to a meeting note. |

Ask whether both participants could explain the choice, its uncertainties and the next experiment. Compare preparation time and technical discussion time with earlier meetings using voluntary local notes. Do not collect automatic telemetry.

Before release, publish sanitized results, performance limits, supported versions and install/removal instructions. Fix and retest disclosure or attribution failures. Research will determine supported formats, offline inference feasibility, Codex latency, formula support and the local UI bridge. TypeScript, SQLite, React, Vite and Tauri are candidates. See the [roadmap](ROADMAP.md) for ownership and milestones.

## Browser dashboard

Run the connected dashboard in a regular browser using a private launch link.
Bind only to 127.0.0.1 for the lifetime of the foreground command. Ctrl+C
ends access. No account or background service is needed. Development starts
with synthetic data unless a source and cache are explicitly selected.
Lost connections must be visible. Never substitute demo data on failure.
Only approved presentation fields may reach a separate origin. Preserve
explicit approval for each export and, starting in v0.1.1, external
evaluation.
