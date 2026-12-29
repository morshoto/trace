# Optional staged checks

After the frozen install, check `git config --show-origin --get core.hooksPath`.
If unset, run `git config --local core.hooksPath .githooks` in a standalone
clone. This setting affects all linked worktrees. Preserve any existing hook
manager by calling `.githooks/pre-commit` from it instead.

To uninstall, run `git config --local --unset core.hooksPath` if you set it
above, or remove the call from your hook manager.

The hook copies staged source blobs and the indexed Biome configuration
to a temporary directory. It runs lint and format without writes. Correct
failures and stage the intended hunks again. CI runs the full workspace suite.

Run `time sh tests/staged.sh` to compare both diffs before and after five
cases in a disposable repository. The two deliberate errors are expected.
