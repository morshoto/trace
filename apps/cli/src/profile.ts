import { parseArgs } from "node:util";
import { loadProfile, ProfileError } from "@trace-internal/sdk";

export function profileCommand(args: string[]) {
  try {
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: { profile: { type: "string" }, json: { type: "boolean" } },
    });
    if (tokens.length !== Object.keys(values).length) throw Error();
    const { profile, promptHash, configHash } = loadProfile(values.profile);
    const { id, version, label, metrics } = profile;
    if (values.json) {
      console.log(
        JSON.stringify({
          id,
          version,
          label,
          promptHash,
          configHash,
          metrics: metrics.map(({ id, label, weight, scale }) => ({
            id,
            label,
            weight,
            scale,
          })),
        }),
      );
    } else {
      console.log(JSON.stringify(label) + " (" + id + " " + version + ")");
      for (const metric of metrics)
        console.log(
          metric.id + " " + JSON.stringify(metric.label) + " " + metric.weight,
        );
    }
    return 0;
  } catch (error) {
    if (error instanceof ProfileError) {
      console.error(error.message);
      return 1;
    }
    console.error("Usage: trace-mentor profile [--profile FILE] [--json]");
    return 2;
  }
}
