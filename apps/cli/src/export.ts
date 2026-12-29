import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { createShareGate, shareFormatSchema } from "@trace-internal/sdk";

export const exportUsage =
  "export --root DIR --cache DIR --provider codex|claude --id ID --revision N --format html|markdown|mermaid|png --output FILE [--json]";
function parse(args: string[]) {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      root: string,
      cache: string,
      provider: string,
      id: string,
      revision: string,
      format: string,
      output: string,
      json: { type: "boolean" },
    },
  });
  const { root, cache, provider, id, revision, output, json } = values;
  const format = shareFormatSchema
    .exclude(["presentation"])
    .parse(values.format);
  if (
    !root ||
    !cache ||
    !output ||
    !id ||
    !/^[a-zA-Z0-9_-]+$/.test(id) ||
    (provider !== "claude" && provider !== "codex") ||
    !revision ||
    !/^[1-9]\d*$/.test(revision) ||
    !Number.isSafeInteger(Number(revision)) ||
    tokens.length !== Object.keys(values).length
  )
    throw Error();
  return {
    root,
    cache,
    key: { provider, id, revision: Number(revision) },
    format,
    output,
    json,
  } as const;
}

export async function exportCommand(args: string[]) {
  let input: ReturnType<typeof parse>;
  try {
    input = parse(args);
  } catch {
    console.error(`Usage: trace-mentor ${exportUsage}`);
    return 2;
  }
  const { root, cache, key, format, output, json } = input;
  const gate = createShareGate(cache, root);
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const answers = lines[Symbol.asyncIterator]();
  let cancelled = false;
  function cancel() {
    cancelled = true;
    gate.revoke();
    lines.close();
  }
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  lines.once("SIGINT", cancel);
  async function answer() {
    const line = await answers.next();
    if (cancelled || line.done || !line.value.trim()) throw Error();
    return line.value;
  }
  try {
    const choices = await gate.options(key);
    if (!choices.length || cancelled) throw Error();
    if (json) console.log(JSON.stringify({ choices }));
    else {
      console.log("Available topics");
      for (const [i, item] of choices.entries())
        console.log(`${i + 1}. ${item.topic}`);
      console.log(
        "Enter topic numbers in order, separated by commas. Leave blank to cancel.",
      );
    }
    const line = await answer();
    const value = json
      ? JSON.parse(line)
      : {
          items: line.split(",").map((n) => {
            if (!/^[1-9]\d*$/.test(n.trim())) throw Error();
            return { token: choices[Number(n) - 1].token };
          }),
        };
    if (
      !value ||
      Object.keys(value).length !== 1 ||
      !Array.isArray(value.items)
    )
      throw Error();
    const preview = await gate.preview(key, { format, items: value.items });
    const expected =
      process.stdin.isTTY && process.stdout.isTTY
        ? "approve"
        : `approve ${preview.id}`;
    if (json) console.log(JSON.stringify(preview));
    else {
      console.log(`Review ${format}`);
      for (const { topic, ...rest } of preview.projection.items) {
        console.log(topic);
        if ("question" in rest) console.log(rest.question);
      }
      console.log(
        `Type ${expected} to save this preview. Anything else cancels.`,
      );
    }
    const reply = await answer();
    if (json) {
      const approval = JSON.parse(reply);
      if (
        !approval ||
        Object.keys(approval).length !== 1 ||
        approval.approve !== preview.id
      )
        throw Error();
    } else if (reply !== expected) throw Error();
    const receipt = await gate.approve(key, preview);
    const { writeExport } = await import(
      new URL("../../dashboard/dist/export-file.js", import.meta.url).href
    );
    if (cancelled) throw Error();
    await writeExport(gate, key, receipt, output);
    console.log(json ? JSON.stringify({ status: "saved" }) : "File saved.");
    return 0;
  } catch {
    console.error(
      "Export cancelled or unavailable. Check approval and choose an unused file name.",
    );
    return 1;
  } finally {
    cancel();
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}
