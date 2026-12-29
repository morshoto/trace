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
