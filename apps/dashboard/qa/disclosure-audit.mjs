import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createShareGate,
  editBriefing,
  readBriefing,
  syncSessions,
} from "../../../packages/sdk/dist/index.js";
import { writeExport } from "../dist/export-file.js";
import { openDashboard } from "../dist/launcher.js";

const key = { provider: "codex", id: "harbor", revision: 2 };
const source = new URL(
  "../../../fixtures/synthetic/v3/codex-log.jsonl",
  import.meta.url,
);
const markers = [
  "OmitFolded",
  "OmitForeign",
  "OmitMemo",
  "OmitPrompt",
  "OmitGoal",
  "OmitOption",
  "OmitReply",
  "omit-skill",
  "OmitFolder",
  "OmitTopic",
  "OmitQuestion",
  "秘密の画面",
  "harbor",
  "lagoon",
  "ask_9",
  "d_line5_0",
  "/invented/",
  "OMIT_INSTRUCTION",
];
export function audit(bytes) {
  const text = Buffer.isBuffer(bytes) ? bytes.toString() : String(bytes);
  assert.ok(
    !markers.some(
      (marker) =>
        text.includes(marker) || text.includes(encodeURIComponent(marker)),
    ),
    "Excluded content",
  );
}
function pair(root) {
  const rows = readFileSync(source, "utf8").trim().split("\n").map(JSON.parse);
  rows[0].payload.cwd = "/invented/garden";
  rows[1].payload.message = rows[1].payload.message.replace(
    "Plan a visit",
    "OmitGoal",
  );
  rows[2].payload.message = rows[3].payload.content[0].text = "OmitPrompt";
  rows[4].payload.arguments = rows[4].payload.arguments.replace(
    "Soon",
    "OmitOption",
  );
  rows[8].payload.message = rows[8].payload.message.replace(
    "午後",
    "OmitReply",
  );
  rows.splice(8, 0, {
    ...rows[7],
    payload: { ...rows[7].payload, message: "OmitFolded" },
  });
  rows.push({
    type: "response_item",
    timestamp: 8,
    payload: {
      type: "function_call",
      name: "exec_command",
      call_id: "check",
      arguments: JSON.stringify({
        cmd: "cat /invented/skills/omit-skill/SKILL.md",
      }),
    },
  });
  rows.push({
    type: "response_item",
    timestamp: 9,
    payload: { type: "function_call_output", call_id: "check", output: "OK" },
  });
  const data = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
  const files = {
    "codex-a.jsonl": data,
    "codex-b.jsonl": data
      .replaceAll("harbor", "lagoon")
      .replace("garden", "OmitFolder")
      .replaceAll("OmitPrompt", "OmitForeign"),
  };
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(root, name), content);
  return files;
}

export async function prepare(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-disclosure-"));
  const root = join(dir, "input"),
    cache = join(dir, ".trace"),
    dest = join(dir, "output");
  for (const folder of [root, dest]) mkdirSync(folder);
  const files = pair(root);
  const unexpected = new Set();
  let view;
  t.after(async () => {
    try {
      await view?.close();
      assert.deepEqual([...unexpected], []);
      assert.deepEqual(readdirSync(root).sort(), Object.keys(files));
      for (const [name, bytes] of Object.entries(files))
        assert.ok(
          readFileSync(join(root, name)).equals(Buffer.from(bytes)),
          "Source changed",
        );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  syncSessions(cache, root, () => {});
  const { draft, generation } = await readBriefing(cache, root, key);
  await editBriefing(cache, root, key, {
    op: "save",
    generation,
    scope: draft.scope,
    correctionRevision: draft.correctionRevision,
    memo: "OmitMemo",
    items: [
      { decisionId: "d_line5_1", topic: "OmitTopic", question: "OmitQuestion" },
    ],
  });
  const picked = [];
  view = await openDashboard(cache, root, true, undefined, async (format) => {
    picked.push(format);
    return join(dest, format);
  });
  const { page } = view;
  page.setDefaultTimeout(6500);
  for (const name of [
    "request",
    "console",
    "pageerror",
    "websocket",
    "download",
  ])
    page.on(name, () => unexpected.add(name));
  const inspected = await page.evaluate(async (key) => {
    localStorage.setItem("synthetic", "秘密の画面");
    const client = window.traceLocal;
    const share = client.share;
    client.share = async (k, a) => {
      const result = await share(k, a);
      if (result.ok && result.value.type === "approve") {
        const { receipt } = result.value;
        if (receipt.format === "presentation")
          window.retryPresentation = async () =>
            (await client.present(k, receipt)).ok;
        else
          window.retrySavedGrant = async () =>
            (await client.writeShare(k, receipt)).ok;
      }
      return result;
    };
    return JSON.stringify([
      localStorage.getItem("synthetic"),
      await client.detail(key),
      await client.detail({ ...key, id: "lagoon" }),
      await client.readBriefing(key),
      await client.review(key),
    ]);
  }, key);
  for (const marker of markers) {
    // The reader strips raw envelopes and paths before returning private detail.
    const control = ["OMIT_INSTRUCTION", "/invented/"].includes(marker)
      ? files["codex-a.jsonl"]
      : inspected;
    assert.ok(control.includes(marker), "Missing private control: " + marker);
  }
  await page
    .getByRole("button", { name: /^garden · .*Codex/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Show all activity", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("checkbox").first().check();
  return { page, dest, picked, control: join(dir, "control") };
}
export async function checkFiles(page, dest, control, topic, question) {
  const cache = join(control, ".trace"),
    root = join(control, "input");
  mkdirSync(root, { recursive: true });
  copyFileSync(source, join(root, "codex-clean.jsonl"));
  syncSessions(cache, root, () => {});
  const gate = createShareGate(cache, root);
  const [{ token }] = await gate.options(key);
  for (const format of ["html", "markdown", "mermaid", "png"]) {
    const bytes = readFileSync(join(dest, format));
    audit(bytes);
    // Identical prose from a pristine independent index must produce identical bytes, including pixels.
    const item =
      format === "mermaid" ? { token, topic } : { token, topic, question };
    const preview = await gate.preview(key, { format, items: [item] });
    const receipt = await gate.approve(key, preview);
    const fresh = join(control, format);
    await writeExport(gate, key, receipt, fresh);
    assert.ok(
      bytes.equals(readFileSync(fresh)),
      format + " differs from clean control",
    );
    if (format === "png") {
      const chunks = [];
      let offset = 8;
      while (offset < bytes.length) {
        chunks.push(bytes.toString("ascii", offset + 4, offset + 8));
        offset += 12 + bytes.readUInt32BE(offset);
      }
      assert.equal(offset, bytes.length);
      assert.match(chunks.join(""), /^IHDR(?:IDAT)+IEND$/);
    } else if (format === "mermaid")
      assert.equal(bytes.toString(), 'flowchart TD\n  n1["' + topic + '"]\n');
    else if (format === "markdown")
      assert.equal(bytes.toString(), "## " + topic + "\n\n" + question + "\n");
  }
  const offline = await page
    .context()
    .browser()
    .newContext({ offline: true, serviceWorkers: "block" });
  try {
    const html = await offline.newPage(),
      requests = [];
    copyFileSync(join(dest, "html"), join(control, "meeting.html"));
    const file = pathToFileURL(join(control, "meeting.html")).href;
    offline.on("request", (r) => requests.push(r.url()));
    await html.goto(file);
    assert.ok(requests.length === 1 && requests[0] === file);
    assert.equal(await html.locator("script,iframe,a,form,img").count(), 0);
    assert.deepEqual(await html.locator("h2,p").allTextContents(), [
      topic,
      question,
    ]);
    audit(await html.content());
  } finally {
    await offline.close();
  }
}

// Install observers before the launcher creates its first page. No marker values are sent to the isolated window.
export async function observe(page) {
  const browser = page.context().browser(),
    create = browser.newContext.bind(browser);
  let current;
  browser.newContext = async (options) => {
    const context = await create(options);
    const trace = { requests: [], responses: [], unexpected: [] };
    current = { context, trace };
    context.on("request", (r) =>
      trace.requests.push([r.method(), r.url(), r.postData(), r.headers()]),
    );
    context.on("response", (r) =>
      trace.responses.push(r.body().catch(() => null)),
    );
    context.on("page", (p) => {
      for (const name of ["pageerror", "websocket", "download", "console"])
        p.on(name, () => trace.unexpected.push(name));
    });
    await context.addInitScript(() => {
      window.observed = [];
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of r.addedNodes)
            window.observed.push(n.outerHTML ?? n.textContent);
          if (r.oldValue) window.observed.push(r.oldValue);
        }
      }).observe(document, {
        subtree: true,
        childList: true,
        attributeOldValue: true,
        characterDataOldValue: true,
      });
      window.addEventListener(
        "presentation",
        (e) => {
          window.initial = document.body.innerHTML;
          window.payload = e.detail;
        },
        { once: true },
      );
    });
    return context;
  };
  return async (topic, question) => {
    await page
      .getByRole("button", { name: "プレゼンテーションを開く" })
      .waitFor({ state: "visible" });
    await page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent === "プレゼンテーションを開く" && !b.disabled,
      ),
    );
    const { context, trace } = current;
    const [windowPage] = context.pages();
    windowPage.setDefaultTimeout(6500);
    await windowPage.locator("article").waitFor();
    const state = await windowPage.evaluate(() => ({
      observed: window.observed,
      initial: window.initial,
      payload: window.payload,
      html: document.documentElement.outerHTML,
      history: [history.length, history.state, document.referrer],
      storage: [localStorage.length, sessionStorage.length],
      bridge: typeof window.traceRequest,
    }));
    audit(JSON.stringify(state));
    assert.ok(!state.initial.includes(topic));
    assert.deepEqual(state.payload, {
      locale: "ja",
      projection: { version: 1, items: [{ topic, question }] },
    });
    assert.deepEqual(state.history, [1, null, ""]);
    assert.deepEqual(state.storage, [0, 0]);
    assert.equal(state.bridge, "undefined");
    assert.deepEqual(
      await windowPage.locator("article h2,article p").allTextContents(),
      [topic, question],
    );
    assert.equal(await windowPage.goBack(), null);
    assert.deepEqual(trace.unexpected, []);
    assert.ok(trace.requests.length > 1);
    for (const [method, url, body, headers] of trace.requests) {
      assert.equal(method, "GET");
      assert.equal(body, null);
      assert.match(
        url,
        /^https:\/\/presentation\.invalid\/(?:assets\/[\w.-]+\.(js|css|woff2))?$/,
      );
      audit(url);
      audit(JSON.stringify(headers));
    }
    assert.equal(trace.responses.length, trace.requests.length);
    for (const bytes of await Promise.all(trace.responses)) {
      assert.ok(bytes?.length);
      audit(bytes);
    }
    return windowPage;
  };
}
