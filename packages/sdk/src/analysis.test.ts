import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, onTestFinished, vi } from "vitest";
import * as extractor from "./decisions.js";
import {
  analyzeSession,
  type Decision,
  createSessionBrowser,
  resolveExcerpt,
  syncSessions,
} from "./index.js";
const key = { provider: "codex" as const, id: "harbor", revision: 2 };
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-analysis-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const src = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  const file = join(root, "codex-harbor.jsonl");
  writeFileSync(file, src);
  writeFileSync(
    join(root, "codex-second.jsonl"),
    src.replaceAll("harbor", "second"),
  );
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const entry = () =>
    join(
      cache,
      readdirSync(cache).find((n) => n.startsWith("analysis-")) ?? "missing",
    );
  return { src, root, cache, file, sync, entry };
}
test("reuse extraction while resolving scoped proposal, options and reply", async () => {
  const { root, cache, src, file } = setup();
  const extract = vi.spyOn(extractor, "analyzeDecisions");
  try {
    const fresh = await analyzeSession(cache, root, key);
    const cached = await analyzeSession(cache, root, key);
    expect(cached).toEqual({ ...fresh, cache: "hit" });
    expect(fresh.cache).toBe("miss");
    expect(extract).toHaveBeenCalledTimes(1);
    const read = await createSessionBrowser(cache, root).inspect(key);
    if (!read.ok || !read.value.log) throw Error("fixture");
    const log = read.value.log;
    const [d] = cached.decisions;
    expect(
      [d.proposal, ...d.options, d.responses[0].evidence].map(
        (s) => resolveExcerpt(log, s).text,
      ),
    ).toEqual(["When?", "Soon", "Later", "Later"]);
    expect(cached.verifications[0]).toMatchObject({
      key,
      decision: { id: d.id, proposal: d.proposal },
      checks: [],
    });
    expect(JSON.stringify(cached)).not.toMatch(/OMIT|Later|Check the dates/);
    expect(readFileSync(file, "utf8")).toBe(src);
  } finally {
    extract.mockRestore();
  }
});
test("refresh only changed source, even at same key and length", async () => {
  const { cache, root, file, src, sync } = setup();
  const second = { ...key, id: "second" };
  const first = await analyzeSession(cache, root, key);
  await analyzeSession(cache, root, second);
  writeFileSync(file, src.replaceAll("Later", "Early"));
  await expect(analyzeSession(cache, root, key)).rejects.toThrow();
  sync();
  const next = await analyzeSession(cache, root, key);
  expect(next.cache).toBe("miss");
  expect(next.provenance.source).not.toBe(first.provenance.source);
  expect((await analyzeSession(cache, root, second)).cache).toBe("hit");
  await expect(
    analyzeSession(cache, root, { ...key, revision: 1 }),
  ).rejects.toThrow();
});
test("bind correction and extractor revisions, preserve prior result on abort", async () => {
  const { cache, root, entry } = setup();
  const initial = await analyzeSession(cache, root, key);
  const file = entry(),
    before = readFileSync(file, "utf8");
  const controller = new AbortController();
  const pending = analyzeSession(cache, root, key, {
    correctionRevision: 1,
    signal: controller.signal,
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(readFileSync(file, "utf8")).toBe(before);
  expect((await analyzeSession(cache, root, key)).cache).toBe("hit");
  expect(
    (await analyzeSession(cache, root, key, { correctionRevision: 1 })).cache,
  ).toBe("miss");
  expect(
    (await analyzeSession(cache, root, key, { correctionRevision: 1 })).cache,
  ).toBe("hit");
  writeFileSync(file, before.replace(initial.provenance.extractor, "obsolete"));
  expect((await analyzeSession(cache, root, key)).cache).toBe("miss");
  await expect(
    analyzeSession(cache, root, key, { correctionRevision: -1 }),
  ).rejects.toThrow();
});
test("ignore damaged evidence and refuse linked cache entries", async () => {
  const { cache, root, file, src, entry } = setup();
  const first = await analyzeSession(cache, root, key);
  const path = entry();
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace(
      '"status":"choice"',
      '"status":"pending"',
    ),
  );
  expect(await analyzeSession(cache, root, key)).toEqual(first);
  rmSync(path);
  symlinkSync(file, path);
  await expect(analyzeSession(cache, root, key)).rejects.toThrow();
  expect(readFileSync(file, "utf8")).toBe(src);
});

test("bind supplied verification links and refuse unrelated checks", async () => {
  const { root, cache, file, src, sync } = setup();
  writeFileSync(
    file,
    src +
      JSON.stringify({
        type: "event_msg",
        timestamp: 8,
        payload: {
          type: "exec_command_end",
          call_id: "shell",
          command: ["test"],
          exit_code: 0,
        },
      }) +
      "\n",
  );
  sync();
  const first = await analyzeSession(cache, root, key);
  const [d] = first.decisions;
  expect(first.verifications[0].checks).toEqual([]);
  const inspect = await createSessionBrowser(cache, root).inspect(key);
  if (!inspect.ok) throw Error("fixture");
  const e = inspect.value.log?.executions?.find((v) => v.kind === "shell");
  if (!e) throw Error("fixture");
  const check = {
    suggestion: d.proposal,
    reports: [],
    executions: [{ ...key, event: e.event, execution: e.id }],
  };
  const links = new Map([
    [d.id, { hypotheses: [], risks: [], checks: [check] }],
  ]);
  const linked = await analyzeSession(cache, root, key, { links });
  expect(linked.cache).toBe("miss");
  expect(linked.verifications[0].checks[0].status).toBe("confirmed");
  expect((await analyzeSession(cache, root, key, { links })).cache).toBe("hit");
  check.executions[0].revision++;
  await expect(analyzeSession(cache, root, key, { links })).rejects.toThrow();
  expect(
    (await analyzeSession(cache, root, key)).verifications[0].checks,
  ).toEqual([]);
});
test("reject a well-formed cache envelope referencing another revision", async () => {
  const { root, cache, entry } = setup();
  const fresh = await analyzeSession(cache, root, key);
  const saved = JSON.parse(readFileSync(entry(), "utf8"));
  saved.evidence.decisions[0].responses[0].evidence.revision++;
  saved.checksum = createHash("sha256")
    .update(JSON.stringify([saved.provenance, saved.evidence]))
    .digest("hex");
  writeFileSync(entry(), JSON.stringify(saved));
  expect(await analyzeSession(cache, root, key)).toEqual(fresh);
});

test("cached answer, action and rationale must match replay after resealing", async () => {
  const { root, cache, entry } = setup();
  const fresh = await analyzeSession(cache, root, key);
  const bytes = readFileSync(entry(), "utf8");
  for (const mutate of [
    (d: Decision[]) => {
      d[0].responses[0].selected = 0;
    },
    (d: Decision[]) => {
      d[0].responses[0].status = "ambiguous";
    },
    (d: Decision[]) => {
      d[1].responses[0].selected = 0;
    },
    (d: Decision[]) => {
      d[3].status = "choice";
    },
    (d: Decision[]) => {
      d[0].responses = [];
    },
    (d: Decision[]) => {
      d[0].responses[0] = { ...d[1].responses[0], status: "statement" };
    },
    (d: Decision[]) => {
      d[0].state = "adoption";
      d[0].action = d[1].responses[0].evidence;
    },
    (d: Decision[]) => {
      d[0].rationale = d[1].responses[0].evidence;
    },
  ]) {
    const saved = JSON.parse(bytes);
    mutate(saved.evidence.decisions);
    saved.checksum = createHash("sha256")
      .update(JSON.stringify([saved.provenance, saved.evidence]))
      .digest("hex");
    writeFileSync(entry(), JSON.stringify(saved));
    expect(await analyzeSession(cache, root, key)).toEqual(fresh);
  }
});
test("reuse ambiguous multiple replies in one source event", async () => {
  const { cache, root, src, file, sync } = setup();
  const rows = src
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  const payload = rows[8].payload;
  const [open, body, close] = payload.message.split("\n");
  const replies = JSON.parse(body);
  payload.message = [
    open,
    JSON.stringify([...replies, replies[1]]),
    close,
  ].join("\n");
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  sync();
  const fresh = await analyzeSession(cache, root, key);
  const [d] = fresh.decisions;
  expect(d.status).toBe("ambiguous");
  expect(d.responses.map((r) => r.evidence.item)).toEqual([1, 3]);
  expect(await analyzeSession(cache, root, key)).toEqual({
    ...fresh,
    cache: "hit",
  });
});
