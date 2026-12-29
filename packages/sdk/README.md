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
