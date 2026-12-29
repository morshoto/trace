import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  codexReader,
  claudeReader,
  discover,
  localIndex,
  type SessionRow,
  type Report,
  type SessionIndex,
} from "@trace-internal/sdk";
export { project } from "@trace-internal/sdk";

const usage =
  "Usage: trace-mentor help | version | sync | sessions\n  sync, sessions: --root DIR --cache DIR [--json]";

function sync(index: SessionIndex, root: string, json: boolean) {
  let warnings = 0;
  const report: Report = (code) => {
    warnings++;
    console.error("warning: " + code);
  };
  const rows: SessionRow[] = [];
  const seen = new Map<string, string>();
  for (const { provider, raw } of discover(root, report)) {
    const result = (provider === "codex" ? codexReader : claudeReader).read(
      raw,
    );
    if (!result.ok) {
      report(result.error);
      continue;
    }
    const { session, activity } = result;
    for (const warning of result.warnings) report(warning);
    const { id, revision } = session;
    const key = JSON.stringify([provider, id, revision]);
    const digest = createHash("sha256")
      .update(JSON.stringify([session, activity]))
      .digest("hex");
    if (seen.has(key)) {
      if (seen.get(key) !== digest) throw Error("conflict");
      continue;
    }
    seen.set(key, digest);
    rows.push({
      provider,
      id,
      revision,
      count: session.events.length,
      startedAt: activity.startedAt,
      lastActivity: activity.lastActivity,
    });
  }
  // A failed scan must not erase the last snapshot.
  if (rows.length || !warnings) index.replace(rows);
  const count = rows.length ? index.list().length : 0;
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
    const index = localIndex(cache, root);
    if (command === "sync") return sync(index, root, json);
    const rows = index.list();
    if (json) console.log(JSON.stringify(rows));
    else {
      console.log("PROVIDER\tSESSION\tREVISION\tEVENTS");
      for (const row of rows)
        console.log([row.provider, row.id, row.revision, row.count].join("\t"));
    }
    return 0;
  } catch {
    console.error(
      "Local index failed. Check directories and rebuild with sync.",
    );
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main(process.argv.slice(2));
