# Local evaluation attempts

Use `previewEvaluation(cache, root, key, options)` for confirmation. It checks
eligibility and reads profile and source identities without invoking the
evaluator or populating the analysis cache. For `runEvaluation`, pass the
same four arguments and include these fields from the preview in
`options.expected` — configHash, promptHash, model, source, replay,
correctionScope and correctionRevision. If any changes, request a new
confirmation. The SDK rejects the run before reserving an attempt, looking
up a score or invoking the evaluator.

Pass an AbortSignal as `signal` and an optional `onProgress` callback.
The stages are preparing, running and saving. A cancellation before
reservation rejects the request. After reservation, a cancelled attempt
retains its ID with no scores, even if an adapter ignores abort. A newer
reservation for the same provider and session supersedes the running one.
Failed, stale and superseded attempts cannot replace a successful result.
Check the status and select a prior success explicitly when needed.

Each run records its own ID, start and finish times in Unix milliseconds,
session revision, source and replay digests, extractor version, correction
identity, evaluator model, profile identity and hashes. The stored results
include labels, explanations and evidence coordinates. Use trusted local
adapters that keep sensitive text out of explanations. Keep the cache private.
It contains no profile prompt field or source file paths.

- `cache` means a prior result matched every identity field and passed
  validation against the current evidence.
- `reuse` means analysis was warm and the evaluation path ran again.
  Setting `force` skips the score lookup and still permits analysis reuse.
- `fresh` means analysis had to be computed. The evaluator runs only when
  eligible evidence exists.

`readEvaluations(cache, root, key)` returns the exact revision, newest first.
`readSessionEvaluations` includes other revisions in the same provider and
session. Both return detached snapshots. Historical scores describe their
original inputs. Resolve a citation only against its original revision and
replay, otherwise show it as unavailable.

A private local file per session is bound to the canonical cache and input
root. Writers check the previous snapshot under an exclusive lock, flush a
temporary file and rename it atomically. Only the current reservation can
publish. An interrupted process can leave a running reservation until the
next successful reservation. A leftover lock or damaged file blocks writes
and requires inspection. The checksum detects accidental damage. It cannot
authenticate changes made by another process with write access.
