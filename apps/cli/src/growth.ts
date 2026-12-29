import { parseArgs } from "node:util";
import { growthQuery, readGrowth } from "@trace-internal/sdk";

export const growthUsage =
  "growth --root DIR --cache DIR --period week|month [--profile ID] [--from DATE] [--to DATE] [--json]";
export function growthCommand(args: string[]) {
  try {
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: {
        root: { type: "string" },
        cache: { type: "string" },
        period: { type: "string" },
        profile: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        json: { type: "boolean" },
      },
    });
    const { root, cache, json, ...filters } = values;
    const query = growthQuery.safeParse(filters);
    if (
      !root ||
      !cache ||
      tokens.length !== Object.keys(values).length ||
      !query.success
    )
      throw Error();
    try {
      const report = readGrowth(cache, root, query.data);
      if (json) console.log(JSON.stringify(report));
      else {
        console.log("PERIOD UTC\tSESSIONS\tMEAN");
        for (const group of report.series) {
          console.log("Series", group.id);
          for (const period of group.periods)
            console.log([period.start, period.count, period.total].join("\t"));
          console.log("Excluded", JSON.stringify(group.excluded));
        }
        console.log("Overall exclusions", JSON.stringify(report.excluded));
      }
      return 0;
    } catch {
      console.error("Growth history unavailable.");
      return 1;
    }
  } catch {
    console.error("Usage: trace-mentor " + growthUsage);
    return 2;
  }
}
