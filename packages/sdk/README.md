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
