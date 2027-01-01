import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createShareGate,
  syncSessions,
} from "../../../packages/sdk/dist/index.js";
import { openDashboard } from "../dist/launcher.js";

const key = { provider: "codex", id: "harbor", revision: 2 };
const topic = "試したこと。";
const question = "What changed?";
const button = (page, name) => page.getByRole("button", { name, exact: true });
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-file-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const root = join(dir, "source"),
    cache = join(dir, "cache"),
    dest = join(dir, "output");
  mkdirSync(root);
  mkdirSync(dest);
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-log.jsonl"),
  );
  syncSessions(cache, root, () => {});
  return { root, cache, dest };
}
async function studio(t, input, pick) {
  const { page, close } = await openDashboard(
    input.cache,
    input.root,
    true,
    undefined,
    pick,
  );
  t.after(close);
  page.setDefaultTimeout(5000);
  await page
    .getByRole("button", { name: /^Untitled session · .*Codex/ })
    .first()
    .click();
  await button(page, "Export").click();
  await page.getByRole("checkbox").first().check();
  return page;
}
async function approve(page, format) {
  await page
    .getByRole("combobox", { name: "Format", exact: true })
    .selectOption(format);
  await page.getByRole("textbox", { name: "Topic 1", exact: true }).fill(topic);
  if (format !== "mermaid")
    await page
      .getByRole("textbox", { name: "Question 1", exact: true })
      .fill(question);
  await button(page, "Review preview").click();
  await button(page, "Approve preview").click();
  await button(page, "Save file").waitFor();
}
async function cli(
  t,
  { root, cache },
  format,
  output,
  answer = (id) => ({ approve: id }),
) {
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
      "export",
      "--root",
      root,
      "--cache",
      cache,
      "--provider",
      key.provider,
      "--id",
      key.id,
      "--revision",
      "2",
      "--format",
      format,
      "--output",
      output,
      "--json",
    ],
    { timeout: 20000 },
  );
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  const exit = once(child, "close");
  let diagnostic = "";
  child.stderr.on("data", (chunk) => {
    diagnostic += chunk;
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  const next = async () => JSON.parse((await lines.next()).value);
  const { choices } = await next();
  const fields = format === "mermaid" ? { topic } : { topic, question };
  child.stdin.write(
    `${JSON.stringify({ items: [{ token: choices[0].token, ...fields }] })}\n`,
  );
  const { id, projection } = await next();
  assert.deepEqual(projection, { version: 1, items: [fields] });
  child.stdin.end(`${JSON.stringify(answer(id))}\n`);
  const [code] = await exit;
  assert.ok(!diagnostic.includes(output) && !diagnostic.includes(root));
  if (code === 0) assert.deepEqual(await next(), { status: "saved" });
  return code;
}
test("CLI and the production studio write identical approved files in four formats", async (t) => {
  const input = fixture(t);
  const page = await studio(t, input, async (format) =>
    join(input.dest, `ui-${format}`),
  );
  for (const format of ["html", "markdown", "mermaid", "png"]) {
    const out = join(input.dest, `cli-${format}`);
    assert.equal(await cli(t, input, format, out), 0);
    await approve(page, format);
    await button(page, "Save file").click();
    await page.getByText("File saved", { exact: true }).waitFor();
    const bytes = readFileSync(out);
    assert.ok(bytes.equals(readFileSync(join(input.dest, `ui-${format}`))));
    if (format === "png")
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    else {
      assert.ok(bytes.toString().includes(topic));
      assert.equal(bytes.toString().includes(question), format !== "mermaid");
    }
    assert.ok(!bytes.includes("harbor"));
    await button(page, "Revoke approval").click();
  }
});
test("host cancellation, stale dialogs and browser-supplied destinations cannot create files", async (t) => {
  const input = fixture(t);
  const out = join(input.dest, "cancel.html");
  let count = 0;
  const pending = Promise.withResolvers(),
    aborted = Promise.withResolvers();
  const page = await studio(t, input, async (format, signal) => {
    assert.equal(format, "html");
    if (++count === 1) return null;
    pending.resolve();
    await new Promise((resolve) =>
      signal.addEventListener("abort", resolve, { once: true }),
    );
    aborted.resolve();
    return out;
  });
  await approve(page, "html");
  assert.equal(
    await page.evaluate(
      async ({ key, out }) =>
        (await window.traceRequest({ op: "write", key, path: out })).ok,
      { key, out },
    ),
    false,
  );
  await button(page, "Save file").click();
  await page
    .getByText("Save cancelled. You can try again.", { exact: true })
    .waitFor();
  await button(page, "Save file").click();
  await pending.promise;
  await button(page, "Revoke approval").click();
  await aborted.promise;
  assert.deepEqual(readdirSync(input.dest), []);
});
test("refuse mismatched approvals and existing files across both clients", async (t) => {
  const input = fixture(t);
  const out = join(input.dest, "existing.md");
  assert.notEqual(
    await cli(t, input, "markdown", out, () => ({ approve: "wrong" })),
    0,
  );
  assert.ok(!existsSync(out));
  writeFileSync(out, "unchanged");
  assert.notEqual(await cli(t, input, "markdown", out), 0);
  const page = await studio(t, input, async () => out);
  await approve(page, "markdown");
  await button(page, "Save file").click();
  await page.getByRole("alert").waitFor();
  assert.ok(
    await button(page, "Review preview").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  assert.equal(readFileSync(out, "utf8"), "unchanged");
  assert.deepEqual(readdirSync(input.dest), ["existing.md"]);
});
test("revocation during the writer prevents staging or publication", async (t) => {
  const { writeExport } = await import("../dist/export-file.js");
  const { root, cache, dest } = fixture(t);
  const gate = createShareGate(cache, root);
  const [{ token }] = await gate.options(key);
  const receipt = await gate.approve(
    key,
    await gate.preview(key, { format: "html", items: [{ token }] }),
  );
  let started = false;
  const revoked = {
    ...gate,
    render: (k, r, f, writer) =>
      gate.render(k, r, f, async (approved) => {
        started = true;
        const result = writer(approved);
        gate.revoke();
        return result;
      }),
  };
  await assert.rejects(
    writeExport(revoked, key, receipt, join(dest, "result.html")),
  );
  assert.ok(started);
  assert.deepEqual(readdirSync(dest), []);
});

test("a partial staging write leaves no final file or temporary debris", async (t) => {
  const { default: fs } = await import("node:fs");
  const { syncBuiltinESMExports } = await import("node:module");
  const { writeExport } = await import("../dist/export-file.js");
  const { root, cache, dest } = fixture(t);
  const gate = createShareGate(cache, root);
  const [{ token }] = await gate.options(key);
  const receipt = await gate.approve(
    key,
    await gate.preview(key, { format: "html", items: [{ token }] }),
  );
  const original = fs.writeFileSync;
  let interrupted = false;
  const mock = t.mock.method(fs, "writeFileSync", (fd, bytes) => {
    if (typeof fd !== "number") throw Error();
    original(fd, bytes.subarray(0, 10));
    interrupted = true;
    throw Error("Synthetic disk failure");
  });
  try {
    syncBuiltinESMExports();
    await assert.rejects(
      writeExport(gate, key, receipt, join(dest, "result.html")),
    );
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(interrupted);
  assert.deepEqual(readdirSync(dest), []);
});

test("plain CLI requires deliberate approval of the displayed topics", async (t) => {
  const { root, cache, dest } = fixture(t);
  for (const response of ["cancel", "approve", "fresh"]) {
    const output = join(dest, "topics.md");
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
        "export",
        "--root",
        root,
        "--cache",
        cache,
        "--provider",
        key.provider,
        "--id",
        key.id,
        "--revision",
        "2",
        "--format",
        "markdown",
        "--output",
        output,
      ],
      { timeout: 10000 },
    );
    const exit = once(child, "close");
    let shown = "";
    child.stdout.on("data", (chunk) => {
      shown += chunk;
    });
    if (response === "fresh") {
      child.stdout.on("data", () => {
        const challenge = shown.match(/Type (approve [a-f0-9-]{36}) to save/);
        if (challenge && !child.stdin.writableEnded)
          child.stdin.end(`${challenge[1]}\n`);
      });
      child.stdin.write("3,1\n");
    } else child.stdin.end(`3,1\n${response}\n`);
    const [status] = await exit;
    assert.equal(status === 0, response === "fresh");
    assert.equal(existsSync(output), response === "fresh");
    assert.match(
      shown,
      /Review markdown[\s\S]*Open proposal 3[\s\S]*Open proposal 1/,
    );
  }
});
