import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { Dashboard } from "../../../contracts/v1/golden.mjs";
import { project } from "../../../contracts/v1/sharing.mjs";

// Headless dashboard rehearsal reads only the two golden JSON files.
export function dashboardExample(input, share) {
  const { review, briefing, approval } = Dashboard.parse(input);
  const expected = project([review], briefing, approval);
  if (!isDeepStrictEqual(expected, share))
    throw Error("projection does not match approval");
  const { metrics } = review.runs.findLast((run) => run.status === "complete");
  let used = 0,
    possible = 0,
    weighted = 0;
  for (const metric of metrics) {
    possible += metric.weight;
    if (metric.score === null) continue;
    used += metric.weight;
    weighted += metric.weight * metric.score;
  }
  return {
    id: review.session.id,
    events: review.session.events.length,
    total: used ? weighted / used : null,
    coverage: possible ? used / possible : 0,
    topics: share.items.map((item) => item.topic),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const provider = process.argv[2];
  if (!["codex", "claude"].includes(provider))
    throw Error("expected a fixture provider");
  const read = (kind) =>
    JSON.parse(
      readFileSync(
        new URL(
          "../../../fixtures/synthetic/v1/golden/" +
            provider +
            "-normal." +
            kind +
            ".json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  console.log(
    JSON.stringify(dashboardExample(read("dashboard"), read("share"))),
  );
}
