import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createClient } from "../../../contracts/v2/client.mjs";
import { privateDetail } from "../../../contracts/v2/detail.mjs";
import { compileCases } from "../fixtures.mjs";
import { sampleClient } from "./sample.js";
const providers = ["codex", "claude"] as const;
const input = (provider: string) =>
  readFileSync(`fixtures/synthetic/v2/${provider}.json`, "utf8");
const rows = providers.flatMap((provider) =>
  compileCases(provider, input(provider)),
);
for (const provider of providers) {
  for (const row of JSON.parse(input(provider))) {
    test(`${provider} / ${row.name} matches scoped private detail`, async () => {
      const client = sampleClient(rows);
      const current = client.select(provider, row.name);
      const result = await client.detail(current);
      if (row.rejected) {
        expect(result).toEqual({ ok: false, error: "conflict" });
        return;
      }
      const { session, runs } = row.dashboard.review;
      const key = { provider, id: session.id, revision: session.revision };
      const expected = privateDetail(key, row.dashboard.review, row.activity);
      if (!expected.ok || !result.ok) throw Error("sample missing");
      expect(result.value).toMatchObject({
        ...expected.value,
        status: runs.at(-1)?.status ?? "unevaluated",
        sharing: row.dashboard.sharing.state,
        lastSuccess:
          runs
            .filter((run: { status: string }) => run.status === "complete")
            .at(-1)?.id ?? null,
      });
      expect(result.value.sharing === "approved").toBe(Boolean(row.share));
      expect(result.value.events.map((event) => event.time)).toEqual(
        row.activity.events.map((event: { time: number | null }) => event.time),
      );
    });
  }
}
test("reselecting the same key cannot revive an earlier approval", async () => {
  const client = sampleClient(rows);
  const saved = client.select("claude", "approved");
  const late = client.detail(saved);
  client.select("claude", "revoked");
  client.select("claude", "approved");
  expect(await late).toEqual({ ok: false, error: "stale" });
  expect(await client.detail(saved)).toEqual({ ok: false, error: "stale" });
  const current = client.select("codex", "private");
  expect(await client.detail(current)).toMatchObject({
    ok: true,
    value: { sharing: "private" },
  });
});
test("the legacy default still lists two completed undated sessions", async () => {
  const legacy = createClient();
  for (const provider of ["claude", "codex"]) {
    const result = await legacy({
      op: "list",
      ...(provider === "codex" ? { cursor: "snapshot2" as const } : {}),
    });
    if (!result.ok) throw Error("list failed");
    const [key] = result.value.items;
    expect(key.provider).toBe(provider);
    expect(await legacy({ op: "detail", key })).toMatchObject({
      ok: true,
      value: { progress: "complete", activity: { startedAt: null } },
    });
  }
});
