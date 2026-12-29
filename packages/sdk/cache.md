# Disposable synthetic index

Use localIndex(cache, source) with two disjoint directories and an existing
cache parent, e.g. sibling .trace and input directories. Keep both trees
stable and use one writer. The source root must exist. No discovery on
import. The cache contains only index.json, bound to a digest of the canonical
source directory. Manual replacement writes v2 metadata rows. Sync reads
v2 and rebuilds as v3 on first successful publication. To roll back, point
the older CLI at a fresh cache and rebuild from the same source.

Each v3 entry records provider-scoped content and complete-prefix hashes,
the last complete byte offset, a normalized result digest, row and gap flag.
No paths, event text or tool output are stored. Treat metadata as private.
Sync reads and hashes every file to detect even same-size rewrites. Only
changed complete prefixes need provider replay. An unfinished final line
after a newline produces a partial warning and waits for completion.
Complete JSON without a final newline is accepted. Replay the changed file
from its start to reconstruct branch state without persisting transcripts.
Re-enumerating entries drops deleted files and reuses rotated copies.
Use a fresh cache after changing reader semantics. Reads reject
legacy or corrupt snapshots. Explicit sync can rebuild unbound or unreadable
JSON. A different binding blocks both reads and writes. Choose a dedicated
new cache if ownership is uncertain. No automatic cache deletion.

Duplicate rows collapse by provider and ID, highest revision wins within
the current input. Publish a complete snapshot by flushing a private file
and renaming in the same directory. The optional callback runs before
rename for interruption tests. Failure preserves the previous file.
An abrupt process kill may leave an unreferenced temporary file. No guarantee
against concurrent path changes, disk loss or power failure.
