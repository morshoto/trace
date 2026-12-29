import { dashboard } from "./dashboard.js";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { localIndex, syncSessions } from "@trace-internal/sdk";
export { project } from "@trace-internal/sdk";

const usage =
  "Usage: trace-mentor help | version | sync | sessions | dashboard\n  dashboard: --root DIR --cache DIR [--headless]\n  sync, sessions: --root DIR --cache DIR [--json]";

function sync(cache: string, root: string, json: boolean) {
  const { count, warnings } = syncSessions(cache, root, (code) =>
    console.error("warning: " + code),
  );
  console.log(
    json
      ? JSON.stringify({ count, warnings })
      : `${count} sessions, ${warnings} warnings`,
  );
  return warnings ? 3 : 0;
}

function main(args: string[]): number {
  const [command = "help", ...rest] = args;
  if (!rest.length) {
    if (["help", "--help", "-h"].includes(command)) {
      console.log(usage);
      return 0;
    }
    if (["version", "--version", "-v"].includes(command)) {
      console.log("trace-mentor 0.0.4-dev");
      return 0;
    }
  }
  let root: string, cache: string, json: boolean;
  try {
    if (command !== "sync" && command !== "sessions") throw Error();
    const { values, tokens } = parseArgs({
      args: rest,
      tokens: true,
      options: {
        root: { type: "string" },
        cache: { type: "string" },
        json: { type: "boolean" },
      },
    });
    if (
      !values.root ||
      !values.cache ||
      tokens.length !== Object.keys(values).length
    )
      throw Error();
    root = values.root;
    cache = values.cache;
    json = !!values.json;
  } catch {
    console.error(usage);
    return 2;
  }
  try {
    if (command === "sync") return sync(cache, root, json);
    const rows = localIndex(cache, root).list();
    if (json) console.log(JSON.stringify(rows));
    else {
      console.log("PROVIDER\tSESSION\tREVISION\tEVENTS");
      for (const row of rows)
        console.log([row.provider, row.id, row.revision, row.count].join("\t"));
    }
    return 0;
  } catch {
    console.error("Local index failed. Check inputs or use a separate cache.");
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode =
    process.argv[2] === "dashboard"
      ? await dashboard(process.argv.slice(3))
      : main(process.argv.slice(2));
