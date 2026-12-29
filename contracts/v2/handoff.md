# Synthetic exchange v2

Keep v1 readers, approvals and bytes in place for rollback. Parse a validated v1 dashboard into a new private copy with migrate. Never transfer consent. Reject unknown versions or fields. Review and Share payloads retain v1 shapes. Use the current local state as authority, never a caller-supplied snapshot. Receipts detect stale data and are not authentication.

Open any valid review privately. Append attempts in lifecycle order. No attempts means unevaluated. Pending, cancelled, error and insufficient show the latest attempt alongside the separately labeled last complete result. Editing any selection creates a new draft generation. Explicit approval of that preview alone enables projection. Revoke an approval to disable output and advance the generation. Edit again before reapproval. Changes to review data also require a fresh draft or private reset.

## Activity v2

Pair a v1 session with activity(session) on migration. Verify provider, ID, revision and ordered event IDs on every read. Use ordered synthetic source event timestamps only, as integer UTC epoch milliseconds in the JavaScript Date range or null. The first event establishes start. Last activity is the maximum observed time. Group by UTC day, keeping null separate. Never infer dates from import, file or evaluation clocks. Replay order wins over ties and clock skew. On an append with increased revision retain earlier evidence, accept previously missing observations and reject conflicting values.

## Capability v2

Both consumers call capability(session). Reject unsupported malformed, conflicting or caller-flagged records. View-only reasons are version (unknown or unverified), child, tool, ambiguous (including gaps) and unverified content. Only exact normalized matches to the two frozen normal synthetic controls are supported. This conservative allowlist is for offline fixtures only. Inspect historical results separately. Always call evaluate(session, scorer) for new runs. It checks before invoking a trusted local scorer and validates evidence after return.

## Growth v2

Use growth from v2 with {review, activity} copies. Retain v1 growth for historical reads only. Group by profile and version, prompt, configuration, model and sorted weighted coverage mask. Within each series choose the greatest complete run by time, revision then lexical run ID per provider and session. Place it at the latest session revision's last activity, then provider and ID in code unit order. Keep undated points outside ranges. Never use evaluation time as activity.

## Client v2

See client.d.mts for the transport-independent request and result types. createClient returns a deterministic async double for two fixed normal sessions. No server, file discovery or transport. sync returns snapshot size. list returns one key per page, Claude then Codex. Only the returned snapshot2 cursor is valid, repeatable for this fixed snapshot. Restart pagination on invalid input. detail returns activity, capability, progress, last success and consent state. review lists decision IDs. growth uses the v2 series policy.

Scope by provider, ID and revision. Refresh detail on conflict or missing identity. Evaluate uses a unique job per session and exposes running until completion. Poll detail for progress. Later starts supersede earlier work. Cancel by matching job. Discard stale replies. Retry failure with a fresh ID. Failure and cancellation preserve the prior success. A successful evaluation clears selection and advances generation. Preview the fixed decision with an optional edited question. Approve, revoke or export only at the current generation. Never retry disclosure automatically. Denied means no permission. Invalid means malformed request or transition. Errors contain codes alone.

## Paired matrix

Run `node contracts/v2/matrix.mjs EMPTY_DIR` twice with separate empty directories. Compare each against fixtures/synthetic/v2. Each provider file contains eleven synthetic records. Only approved has share content. The unselected decision and another session carry distinct markers. The rejected conflict has no dashboard. The rerun updates A to 90 while B stays at 80. Read the same provider with `node packages/sdk/examples/v2.mjs codex` and `node apps/dashboard/examples/v2.mjs codex`, then repeat for claude. Compare stdout byte for byte. The SDK replays v1 raw synthetic inputs. The dashboard reads normalized v2 fixtures alone. These are headless checks, with no live ingestion or renderer.

## v0.0.4 integration gate

Use the exact main SHA and reviewer records in [#47](https://github.com/morshoto/trace/issues/47). Only a GO there enables synthetic parallel development. Team A starts from the SDK replay and typed client. Team B starts from the normalized fixture reader and client double. First meet on the same synthetic session per provider. Require identical CLI and dashboard event order, speaker labels, provider and session IDs, revision, UTC dates, eligibility and reasons. A mismatch blocks integration. No authorization for personal data, production compatibility, inference, rendering acceptance or release.

Use Node 22.24.0, pnpm 10.28.0 and a frozen install. Run pnpm contracts for both versions and node --test contracts/v2/validation.test.mjs for independent processes, migration and disposable negative copies. The [v2 manifest](baseline.json) pins executable schemas, examples and fixtures. Preserve it during validation. Require new tests and joint review for changes. B's debugging score of 80 is historical v1 data. It cannot authorize a new evaluation. The approved normal case projects one topic. All other cases yield no public data. Keep old files for rollback and discard only the derived copies.
