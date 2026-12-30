import assert from "node:assert/strict";
import test from "node:test";
import { audit } from "./meeting-audit.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { meeting, formats } from "./meeting-kit.mjs";
import { verifyNote } from "./meeting-note.mjs";
import { report, schedule, summarize } from "./meeting-samples.mjs";

for (const provider of ["codex", "claude"]) {
  test(`${provider} approval, withdrawal and offline transfer from one private agenda`, async (t) => {
    const session = await meeting(provider);
    t.after(session.close);
    assert.deepEqual(
      session.evaluated.key,
      provider === "codex"
        ? { provider, id: "harbor", revision: 2 }
        : { provider, id: "coral", revision: 3 },
    );
    assert.equal(session.evaluated?.mode, "fresh");
    assert.equal(session.rerun.mode, "cache");
    assert.deepEqual(session.rerun.key, session.evaluated.key);
    assert.equal(session.rerun.scores.total, 100);
    assert.deepEqual(session.growthKeys, [session.evaluated.key]);
    assert.equal(session.foreignAttempts(), 0);
    assert.ok(["complete", "insufficient"].includes(session.evaluated.status));
    assert.equal(session.saved.generation, 2);
    assert.equal(session.saved.draft.items.length, 1);
    assert.equal(session.saved.draft.items[0].question, session.question);
    assert.equal(session.saved.draft.memo, "OmitMemo");
    await session.present();
    await session.cancel();
    assert.deepEqual(readdirSync(session.dest), []);
    const files = {};
    for (const format of formats) {
      const { file } = await session.run(format);
      files[format] = readFileSync(file);
    }
    const { topic, question } = session;
    assert.equal(files.markdown.toString(), `## ${topic}\n\n${question}\n`);
    assert.equal(files.mermaid.toString(), `flowchart TD\n  n1["${topic}"]\n`);
    assert.ok(files.html.includes(topic) && files.html.includes(question));
    await verifyNote(session, files);
    assert.equal(session.foreignAttempts(), 0);
    await assert.rejects(
      verifyNote(session, {
        ...files,
        markdown: Buffer.concat([files.markdown, Buffer.from("OmitMemo")]),
      }),
    );
    await assert.rejects(
      verifyNote(session, { ...files, png: Buffer.from("invalid") }),
    );
  });
}

test("catch private meeting labels and foreign source text even in hidden bytes", () => {
  for (const marker of [
    "coral",
    "SENTINEL_B",
    "codex-normal",
    "claude-normal",
    "OmitMemo",
    "Initial private wording",
    "I propose a length check.",
    "I chose to test the boundary.",
    "Check the dates",
    "午後",
  ]) {
    for (const value of [marker, encodeURIComponent(marker)])
      assert.throws(
        () => audit(Buffer.from(`<!--${value}-->`)),
        /Excluded content/,
      );
  }
});
test("twenty serial rounds preserve misses and reject incomplete or failed timing samples", () => {
  const plan = schedule();
  assert.equal(plan.length, 80);
  for (const format of formats) {
    for (let slot = 0; slot < 4; slot++)
      assert.equal(
        plan.filter((f, i) => f === format && i % 4 === slot).length,
        5,
      );
  }
  const all = plan.map((format, i) => ({
    format,
    cli: 10 + i,
    confirm: 5 + i,
    gui: 3 + i,
    saveMs: 1 + i,
    bytes: 100,
  }));
  const results = summarize(all);
  for (const f of formats) assert.equal(results[f].gui.n, 20);
  assert.throws(() => summarize(all.slice(1)));
  assert.throws(() =>
    summarize([{ ...all[0], format: "png" }, ...all.slice(1)]),
  );
  assert.throws(() => summarize([{ ...all[0], bytes: 0 }, ...all.slice(1)]));
  const rows = Array.from({ length: 20 }, (_, i) => i + 1);
  rows[18] = 1001;
  rows[19] = 1500;
  const r = report(rows.reverse());
  assert.equal(r.median, 10.5);
  assert.equal(r.p95, 1001);
  assert.equal(r.misses, 2);
  for (const values of [
    rows.slice(1),
    [...rows, 0],
    [...rows.slice(1), NaN],
    [...rows.slice(1), -1],
  ])
    assert.throws(() => report(values));
});
