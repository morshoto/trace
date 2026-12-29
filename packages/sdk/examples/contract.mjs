import { pathToFileURL } from "node:url";
import { consume, fixtureDir } from "../../../contracts/v1/golden.mjs";
import { summary } from "../../../contracts/v1/evaluation.mjs";

// SDK rehearsal starts with the synthetic provider stream.
export function sdkExample(provider) {
  const { dashboard, share } = consume(fixtureDir, provider, "normal");
  const { session, runs } = dashboard.review;
  const { total, coverage } = summary(runs[0]);
  return {
    id: session.id,
    events: session.events.length,
    total,
    coverage,
    topics: share.items.map((item) => item.topic),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(sdkExample(process.argv[2])));
