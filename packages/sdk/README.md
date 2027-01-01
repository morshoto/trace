# Local SDK ports

Import `Reader`, `SessionIndex`, `SessionRow`, `Key` and `Report` as types
from `@trace-internal/sdk`. The entry has no file or environment probes.
The caller owns explicit discovery and UTF-8 decoding. Readers only normalize
synthetic text into private v1 sessions and matched v2 activity. Use null for
missing times. Report missing or unreadable inputs, unsafe paths, malformed
records, identity conflicts and partial replay by code and optional provider.
Never include raw input or paths in a diagnostic.

Pass validated metadata only to replace. It replaces the complete snapshot,
including removal of absent sessions. The greatest revision per provider and
ID wins. Equal revisions must agree on metadata even if superseded. Reject
conflicting event content in the reader or caller before dropping detail.
Order by provider then ID in code unit order. A failed replacement preserves
the previous snapshot. memoryIndex is an isolated process-local double.

A local index v2 snapshot stores a SHA-256 digest of the canonical input
directory. This identifies a path, not the contents or ownership of a
directory. Use a separate cache for each root. Reads reject legacy or
damaged snapshots. Explicit replace rebuilds unbound or unreadable JSON
from validated rows. A different binding blocks replacement as well as
listing. No cache directory is automatically removed.

## Synced index v4

Run sync once before opening a v3 workspace. The first sync rebuilds from
the bound source. Keep the old cache intact until the atomic replacement
succeeds. Reopen the dashboard after a changed snapshot. To rebuild a
damaged index without losing private notes, use a fresh separate cache.
Removing the entire cache also removes notes, history and corrections.

Each source checkpoint carries a validated preview, UTC day and shell-hour
counts, covered usage, missing-time counters and a 256-byte trigram filter
over permitted search fields. This local index is sensitive. The filter can
suggest text membership and the preview may contain a recorded title and
directory basename. Keep it private. No transcript, command arguments or
absolute source paths are stored in these projections. Cache creation uses
0700 for directories and 0600 for files. The checksum catches accidental
damage. It cannot authenticate an index written by another local process.

Facet queries may use a short first user request as a private display label
when the recorded title is absent or unsafe. Sync indexes only a byte count
for an observed opening, bounded to the first 32 KiB and 32 records. Older
v4 summaries remain readable and gain this field on the next sync. Queries
check the opening against verified source bytes. Warm reads use the existing
validation descriptor and recheck its stamp. The dashboard watcher retains no
request text. Unknown authorship, unsupported shapes, structured messages,
credential indicators and missing starts can leave the label unavailable.
The text checks are conservative heuristics, not a general redaction system.

Sync reuses unchanged fingerprints and complete prefixes. It drops deleted
sources on a successful scan. Views validate sources and the pinned index, then
combine only readable latest revisions. Multi-source queries
can overlap SHA-256 verification for files of at least 256 KiB. Each scan
queues up to 24 inputs totaling at most 128 MiB and consumes results in
discovery order. This bounds queued source bytes only. Temporary copies
and concurrent queries require additional memory. Larger files use the
synchronous verifier. Both paths hash the same reader epoch, provider and
complete bytes, including unfinished tails. A negative trigram
test skips replay. Possible hits still require permitted-field verification
unless the ID itself matches. Short or common terms may require many
reads. A browser keeps up to four query digests with per-source match
bits in memory. Detail tries the saved ordinal in each sorted directory
first. It uses current directory entries, falls back to the full scan after
rotation and verifies source bytes, identity and replay digest.

The dashboard worker can reuse previously hashed projections and Detail
responses. It watches up to 1,024 sources in memory. Each reuse checks the
pinned index, current listings from the source root, canonical path and
freshly opened file identity, ownership, mode, size and nanosecond change
and modification timestamps. Watch events, errors, ambiguous links and
coarse change timestamps force fresh discovery and hashing. This relies
on the local filesystem reporting changes accurately. CLI and direct
inspection still verify source contents.

Each worker retains at most two verified private Detail replies for up to
30 seconds each, with a 48 MiB encoded limit per entry. Hits never extend
the deadline. A third cacheable selection evicts the least recently used
reply. Failed revalidation, revocation and shutdown clear both. Reuse
requires the same worker, provider, session and revision. The launcher
can request JSON for loopback delivery. Direct worker clients receive
structured clones. Detail replies are never written to the index or
used for scoring, export or authorization.

See the [evaluation profile](profile.md) for the built-in criteria, strict
schema and synthetic calibration controls.

See [scoring one session](scoring.md) for evidence eligibility, correction
handling, observed-weight totals and local weight changes.

See [evaluation attempts](attempts.md) for confirmation, cancellation,
reuse, local storage and history.

See [growth by activity period](growth.md) for comparable history and
exclusion counts.

### Private briefing templates

`createBriefing(cache, root, key, selection?)` and the dashboard's
`briefing(key, selection?)` prepare a private, unsaved version 1 template.
The dashboard wraps the same value in a Result. For a nonempty selection
use the current Decision Review overlay's `scope` and `revision` as
`{scope, correctionRevision, decisionIds}`. IDs are local to this exact
review. Use the caller's explicit order. An omitted selection or empty
list starts with a blank memo and zero topics. No decision, including a
confirmed one, is selected automatically.

Each item contains a stable local decision ID, editable topic and question,
the decision state behind the suggestion and the original
proposal span for private navigation. The questions come from offline templates.
An unanswered proposal remains open for discussion. No transcript, rationale edit, reply or tool result is copied.
The draft includes private coordinates and must never be sent to a renderer
as Share v1. Existing contracts and stored records need no migration.

### Save or discard a private agenda

Read `readBriefing(cache, root, key)` before editing. Submit the returned
`generation`, `draft.scope` and `draft.correctionRevision` unchanged in
`editBriefing(cache, root, key, edit)`. The dashboard exposes the same
methods without the two filesystem arguments and wraps results in a Result.

- For `op: "save"`, supply a private `memo` string and the complete ordered
  `items` array. Each item contains only `decisionId`, `topic` and `question`.
  Use an empty array and a nonblank memo for an intentional notes-only save.
  Preserve the user's exact text, including spaces and line breaks.
- For `op: "discard"`, omit both content fields. This clears saved text and
  advances the generation. To abandon only unsaved changes, read again.
- A stale save or discard raises `BriefingConflict` or returns a client
  conflict. Keep the unsaved text in the original session, load the latest
  state and let the user reconcile the difference. Never retry automatically.

The private version 1 record uses the exact local source and review scope.
It requires no migration of earlier caches. It persists edits and the
correction revision, then resolves private references again on read. A
correction leaves the edits readable with `needsReview`. Excluded IDs appear
in `blocked` and cannot be saved again until removed or restored in Decision
Review. After reviewing changes, explicitly save the current selection.
An absent or changed source cannot borrow the prior draft.

Only a current, nonempty topic selection receives an `approvalKey`. It
identifies a generation for a future review and confers no permission.
Recheck the current state before any future projection. A save, discard
or correction invalidates the previous binding. Private memos and links
stay out of Share v1.

Records use a private local file, exclusive writer lock, checked generation
and atomic replacement. The checksum detects accidental damage. Protect
the local cache because the saved text is unencrypted. A leftover lock or
damaged record requires inspection before further writes.

### Review a private Share v1 preview

Call `listShareChoices(cache, root, key)` with one exact provider, session ID
and revision. Start with nothing selected. Each current, nonexcluded decision
has an opaque local token and a topic and question in source order. Fresh
saved edits take precedence over general suggestions. After a correction,
review the draft again to restore its edited suggestions. Memos, transcript
text and rationale never supply a default.

Pass only the user's chosen tokens, in order, to
`previewShare(cache, root, key, selection)`. For example, after a user picks
one choice and revises its question, the selection could look like this.

```ts
const selection = {
  format: "html",
  items: [{ token: chosen.token, question: "What did we learn?" }],
} satisfies ShareSelection;
```

For `html`, `markdown`, `png` and `presentation`, the preview contains
`version: 1` and items with a topic and question. For `mermaid`, omit every
question override and expect only topics in the items. The SDK checks prose
against [Share v1](../../contracts/v1/sharing.md). It trims outer whitespace,
masks likely secrets and paths as `[redacted]`, and masks unsupported saved
text before listing choices. Unsupported manual prose or additional fields
fail closed. Review every displayed field, rewrite anything sensitive and
preview again. Detection can miss ordinary names and sensitive prose.

The token binds the local evidence scope, decision, draft generation and
correction revision. An empty selection, duplicate token or stale reference
fails the entire preview. Refresh the choices and ask the user to select again.
Keep tokens local. A recorded answer, draft, preview or schema check grants no
permission to render, publish or send content. Previewing writes no receipt
and requires no cache or contract migration.

### Authorize a renderer

Create one `createShareGate(cache, root)` per private interaction. The dashboard
worker also supplies its pinned session inspector. Call `gate.options(key)`,
then `gate.preview(key, selection)` and display the returned format and exact
projection. Only an explicit user confirmation may call
`gate.approve(key, displayedPreview)`. The receipt stays private in that
process. A copied projection, token, approval from another gate or saved
briefing cannot grant permission.

Call `gate.revoke()` immediately on edits, locale changes that affect reviewed
content, cancellation, closing or switching sessions. A new options request
or preview also supersedes pending and approved work. Source, draft and
correction changes require another preview. Repeated renders are allowed
while approval remains current. Presentation must recheck the worker and
clear the window on denial.

Use `gate.render(key, receipt, format, writer)` for every output. Writers
receive a frozen projection with only the reviewed Share v1 fields. Call
`await assertApproved(share, format)` at entry and again after asynchronous
work. Return the result in memory and wait for the gate's final check before
publishing it. A failed source check retires the receipt. The writer argument
loses authority when the callback settles. Never write a destination or open
a window inside a callback before the gate returns.

For an approved HTML receipt, use
`await gate.render(key, receipt, "html", renderHtml)`. It returns UTF-8
bytes in memory. The static document displays topic and question pairs in
selection order with a light or dark system theme. It has no script,
external resource, dashboard state or live connection to Trace. Its content
security policy allows only the bundled stylesheet by digest. Open the
saved file directly in a browser. Preserve the exact bytes when copying it.
Run `sh tests/browser-suite.sh share-html 2` after building to check offline
loading, wrapping, literal text and rejection of unauthorized projections.

This API trusts local code to display the exact preview and respect explicit
user actions. It cannot recall an already released file or authenticate a
recipient. No private approval state is persisted.

Run `pnpm exec vitest run packages/sdk/src/share-gate.test.ts` for the five
format boundaries, then `pnpm build` for the isolated worker checks.
