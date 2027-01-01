import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  readBriefing,
  readGrowth,
  readEvaluations,
  createSessionBrowser,
  syncSessions,
} from "../../../packages/sdk/dist/index.js";
import { openDashboard } from "../dist/launcher.js";
import { audit } from "./meeting-audit.mjs";

export { formats } from "./meeting-samples.mjs";
const fixture = (name) =>
  readFileSync(
    new URL(`../../../fixtures/synthetic/${name}.jsonl`, import.meta.url),
    "utf8",
  );
const sources = {
  codex: fixture("v3/codex-log"),
  claude: fixture("v1/claude-normal")
    .split("\n")
    .slice(1)
    .join("\n")
    .replaceAll("synthetic-1", "2.1.231")
    .replaceAll("claude-normal", "coral")
    // Distinguish two assistant-first Claude sessions by their local start.
    .replace('"uuid":"u0"', '"uuid":"u0","timestamp":"2026-05-05T12:00:00Z"')
    .replace("We could test the boundary.", "I propose a length check."),
};
const cli = fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url));

async function command({ root, cache, key, topic, question }, format, file) {
  const start = performance.now();
  const child = spawn(
    process.execPath,
    [
      cli,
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
      String(key.revision),
      "--format",
      format,
      "--output",
      file,
      "--json",
    ],
    { timeout: 20000 },
  );
  const exit = once(child, "close");
  let diagnostics = false;
  child.stderr.on("data", () => {
    diagnostics = true;
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  async function next() {
    const line = await lines.next();
    assert.ok(!line.done);
    audit(line.value);
    return JSON.parse(line.value);
  }
  try {
    const { choices } = await next();
    assert.equal(choices[0].topic, topic);
    assert.equal(choices[0].question, question);
    child.stdin.write(
      `${JSON.stringify({ items: [{ token: choices[0].token }] })}\n`,
    );
    const preview = await next();
    assert.equal(preview.format, format);
    assert.deepEqual(preview.projection, {
      version: 1,
      items: [format === "mermaid" ? { topic } : { topic, question }],
    });
    const approve = performance.now();
    child.stdin.end(`${JSON.stringify({ approve: preview.id })}\n`);
    const status = await next();
    const end = performance.now();
    assert.deepEqual(status, { status: "saved" });
    assert.equal((await exit)[0], 0);
    assert.ok(!diagnostics && (await lines.next()).done);
    return { cli: end - start, confirm: end - approve };
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

export async function meeting(provider) {
  const dir = mkdtempSync(join(tmpdir(), "trace-meeting-"));
  const root = join(dir, "inputs"),
    cache = join(dir, "cache"),
    dest = join(dir, "outputs");
  const key =
    provider === "codex"
      ? { provider, id: "harbor", revision: 2 }
      : { provider, id: "coral", revision: 3 };
  const topic = provider === "codex" ? "比較した選択肢" : "検証の境界";
  const question =
    provider === "codex"
      ? "Which check comes next?"
      : "What should we test first?";
  const control = fixture(`v1/${provider}-normal`).replace(
    "Recorded step 2",
    "SENTINEL_B",
  );
  const controlKey = { provider, id: `${provider}-normal`, revision: 1 };
  const controlPath = join(root, `${provider}-normal.jsonl`);
  let view,
    output = null,
    sequence = 0;
  const unexpected = new Set();
  async function close() {
    try {
      await view?.close();
      assert.deepEqual([...unexpected], []);
      assert.equal(readdirSync(root).length, 3);
      assert.ok(readFileSync(controlPath).equals(Buffer.from(control)));
      for (const [p, text] of Object.entries(sources))
        assert.ok(
          readFileSync(join(root, `${p}-a.jsonl`)).equals(Buffer.from(text)),
        );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  try {
    mkdirSync(root);
    mkdirSync(dest);
    for (const [p, text] of Object.entries(sources))
      writeFileSync(join(root, `${p}-a.jsonl`), text);
    writeFileSync(controlPath, control);
    syncSessions(cache, root, () => {});
    const read = await createSessionBrowser(cache, root).inspect(key);
    assert.ok(read.ok);
    const input = {
      bytes: Buffer.byteLength(sources[provider]),
      indexedBytes: Object.values(sources).reduce(
        (n, text) => n + Buffer.byteLength(text),
        Buffer.byteLength(control),
      ),
      events: read.value.session.events.length,
    };
    const profile = join(dir, "team.yaml");
    const example =
      provider === "codex"
        ? "Check the dates"
        : "I chose to test the boundary.";
    writeFileSync(join(dir, "review.md"), "Identify the recorded next step.");
    writeFileSync(
      profile,
      `schemaVersion: 1
id: next-step
version: "1.0"
label: Next step
aggregation: observed-weight
missing: exclude
promptFile: review.md
metrics:
  - id: action
    label: Stated step
    weight: 100
    scale: { min: 0, max: 100 }
    anchors:
      - { score: 0, criterion: No step, example: I chose to skip the check. }
      - { score: 100, criterion: Named a step, example: ${example} }
    insufficient: Only a suggestion.
`,
    );
    view = await openDashboard(cache, root, true, profile, async () => output);
    const { page } = view;
    page.setDefaultTimeout(10000);
    for (const event of [
      "console",
      "pageerror",
      "request",
      "websocket",
      "download",
    ])
      page.on(event, () => unexpected.add(event));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const field = (name) => page.getByRole("textbox", { name, exact: true });
    const studio = page.getByRole("region", { name: "Export preview" });
    const foreignAttempts = () =>
      readEvaluations(cache, root, controlKey).length;
    const sessionName =
      provider === "codex"
        ? /^Untitled session · .*1970.*Codex/
        : /^Untitled session · .*2026.*Claude Code/;
    await page.getByRole("button", { name: sessionName }).click();
    await page.locator(".timeline article").first().waitFor();
    await button("Skill Map").click();
    await page
      .getByRole("combobox", { name: "Profile", exact: true })
      .selectOption("team");
    async function review() {
      await button("Evaluate").click();
      const dialog = page.getByRole("dialog");
      const payload = await dialog.getByRole("textbox").inputValue();
      assert.ok(payload.includes(example));
      assert.doesNotMatch(payload, /SENTINEL_B/);
    }
    await review();
    await page.keyboard.press("Escape");
    assert.deepEqual(readEvaluations(cache, root, key), []);
    await review();
    await button("Run evaluation").click();
    await page.locator("[data-applied]").waitFor();
    const [evaluated] = readEvaluations(cache, root, key);
    await review();
    await button("Run evaluation").click();
    await page.getByText("Matching result reused.", { exact: true }).waitFor();
    const [rerun] = readEvaluations(cache, root, key);
    const growth = readGrowth(cache, root, { period: "week" });
    assert.equal(growth.excluded.rerun, 1);
    const growthKeys = growth.series.flatMap((group) =>
      [
        ...group.undated,
        ...group.periods.flatMap((period) => period.points),
      ].map((point) => point.key),
    );
    await page.keyboard.press("Escape");
    await button("Decision Review").click();
    await page.getByRole("checkbox").check();
    await button("Open 1on1").click();
    await field("Topic 1").fill(topic);
    await field("Question 1").fill("Initial private wording");
    await field("Private memo").fill("OmitMemo");
    await button("Save private agenda").click();
    await page.getByText("Saved locally", { exact: true }).waitFor();
    await field("Question 1").fill(question);
    await button("Save private agenda").click();
    await page.getByText("Saved locally", { exact: true }).waitFor();
    const saved = await readBriefing(cache, root, key);
    await page.keyboard.press("Escape");
    await button("Open 1on1").waitFor();
    await page.keyboard.press("Escape");
    await button("Export").click();
    await page.getByRole("checkbox").first().check();
    async function preview(format) {
      await page
        .getByRole("combobox", { name: "Format", exact: true })
        .selectOption(format);
      await button("Review preview").click();
      const li = studio.locator("li");
      await li.waitFor();
      assert.equal(
        await li.textContent(),
        topic + (format === "mermaid" ? "" : question),
      );
      audit(await studio.innerHTML());
    }
    async function revoke() {
      await button("Revoke approval").click();
      await button("Review preview").waitFor();
      assert.equal(await button("Save file").count(), 0);
    }
    async function capture(window, name) {
      if (process.env.TRACE_MEETING_REVIEW !== "1") return;
      const folder = fileURLToPath(
        new URL("../.trace/meeting-review/", import.meta.url),
      );
      mkdirSync(folder, { recursive: true });
      await window.evaluate(() => document.fonts.ready);
      await window.screenshot({
        path: join(folder, `${provider}-${name}.png`),
        fullPage: true,
      });
    }
    async function present() {
      await preview("presentation");
      await button("Approve preview").click();
      await button("Open presentation").click();
      const browser = page.context().browser();
      await page
        .getByText("Checking selection…", { exact: true })
        .waitFor({ state: "hidden" });
      const other = browser.contexts().find((c) => c !== page.context());
      const shared = other.pages()[0];
      await shared
        .getByText(question, { exact: true })
        .waitFor({ timeout: 10000 });
      assert.deepEqual(await shared.locator("article").allTextContents(), [
        topic + question,
      ]);
      audit(await shared.content());
      assert.equal(await shared.opener(), null);
      await capture(shared, "presentation");
      const closed = shared.waitForEvent("close", { timeout: 10000 });
      await revoke();
      await closed;
    }
    async function cancel() {
      output = null;
      await preview("markdown");
      await button("Approve preview").click();
      await button("Save file").click();
      await page
        .getByText("Save cancelled. You can try again.", { exact: true })
        .waitFor();
      await revoke();
    }
    async function run(format) {
      const n = sequence++;
      const file = join(dest, `cli-${n}`);
      const times = await command(
        { root, cache, key, topic, question },
        format,
        file,
      );
      output = join(dest, `gui-${n}`);
      await preview(format);
      const approve = button("Approve preview");
      await approve.evaluate((el) =>
        el.addEventListener(
          "click",
          () => {
            window.meetingStart = performance.now();
          },
          { once: true },
        ),
      );
      await approve.click();
      const save = button("Save file");
      await save.evaluate((el) =>
        el.addEventListener(
          "click",
          () => {
            const start = performance.now();
            window.meetingSaved = undefined;
            const observer = new MutationObserver(() => {
              if (
                !Array.from(document.querySelectorAll("output")).some(
                  (node) =>
                    node.checkVisibility() && node.textContent === "File saved",
                )
              )
                return;
              observer.disconnect();
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  const end = performance.now();
                  window.meetingSaved = {
                    gui: end - window.meetingStart,
                    saveMs: end - start,
                  };
                }),
              );
            });
            observer.observe(document.body, {
              childList: true,
              characterData: true,
              subtree: true,
            });
          },
          { once: true },
        ),
      );
      await save.click();
      await page.getByText("File saved", { exact: true }).waitFor();
      await page.waitForFunction(() => window.meetingSaved !== undefined);
      const { gui, saveMs } = await page.evaluate(() => window.meetingSaved);
      await revoke();
      const bytes = readFileSync(file);
      assert.ok(bytes.length && bytes.equals(readFileSync(output)));
      audit(bytes);
      return { file, bytes: bytes.length, ...times, gui, saveMs };
    }
    return {
      input,
      topic,
      question,
      page,
      dest,
      run,
      cancel,
      present,
      close,
      evaluated,
      rerun,
      growthKeys,
      foreignAttempts,
      saved,
      capture,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
