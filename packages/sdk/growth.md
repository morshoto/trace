# Growth by activity period

Call `readGrowth(cache, root, query)` after sync. The offline client exposes
the same result through `await client.growth(query)` inside its result
envelope. A worker whose pinned index has changed returns a stale error.
Neither path scores sessions or modifies history. The SDK verifies the
current indexed sources and loads stored attempts through the scoped history
reader. Removed sessions and revisions newer than the current index are
outside this snapshot. A damaged history fails the query.

Use `{period: "week"}` for weeks starting Monday or `{period: "month"}` for
calendar months. Optional bounds `from` and `to` are inclusive UTC dates
in YYYY-MM-DD format. They filter activity before period aggregation, so
the first and last periods may cover only part of a week or month.
An optional `profile` filters by profile ID. The unfiltered `profiles`
list includes versions with unsuccessful attempts and remains available
even if a range contains no points.

## Reading the report

The pure `growthReport(inputs, query)` expects trusted activity and validated
attempts. It implements the [frozen v2 policy](../../contracts/v2/handoff.md)
on the persisted SDK shape. Each series ID encodes the profile and version,
prompt and configuration hashes, evaluator model and metric IDs with weights
and observation flags in code-unit order. Equal coverage percentages alone
do not imply the same evidence mask. Temporary weight changes in Skill Map
do not write new attempts.

Within one series, a provider and session ID contribute at most one point.
The greatest completed time wins, with ties resolved by the greatest revision
then lexical run ID. A point carries the evaluated `key` and `run`. Resolve
its evidence only against that revision. A different `activityKey` means
the latest session revision supplied the activity time. Unknown activity on
that revision stays in `undated`, even if an older revision has a known date.

Dated points sort by activity, provider and ID. A period contains the arithmetic
mean of its per-session totals and the mean of each observed metric. The
sample count is the number of distinct contributing sessions in that series
and period. Unobserved metrics stay null. Empty periods are absent. A single
period supplies no comparison. Do not sum counts across incompatible series.

## Exclusions

Each exclusion counts attempts, once per scope. The overall report counts
profile mismatches first, then non-complete statuses. Within each comparable
series it counts older completed reruns, then undated or out-of-range winners.
Series-specific counts additionally classify every complete attempt from
another selected series as incompatible instead of counting its date or
rerun status. An undated winner is visible separately and never enters a
dated sample. The output omits prompts, source text, explanations and evidence
spans. Keep these private summaries local.
