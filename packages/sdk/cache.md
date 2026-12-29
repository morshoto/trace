# Disposable synthetic index

Use localIndex(cache, source) with two disjoint directories and an existing
cache parent, e.g. sibling .trace and input directories. Keep both trees
stable and use one writer. The source root must exist. No discovery on
import. The cache contains only index.json with version 2, a digest
of the canonical source directory and sorted metadata rows. Reads reject
legacy or corrupt snapshots. Explicit sync can rebuild unbound or unreadable
JSON. A different binding blocks both reads and writes. Choose a dedicated
new cache if ownership is uncertain. No automatic cache deletion.

Duplicate rows collapse by provider and ID, highest revision wins within
the current input. Publish a complete snapshot by flushing a private file
and renaming in the same directory. The optional callback runs before
rename for interruption tests. Failure preserves the previous file.
An abrupt process kill may leave an unreferenced temporary file. No guarantee
against concurrent path changes, disk loss or power failure.
