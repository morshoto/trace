import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "./client.mjs";
import { sdkProbe } from "../../packages/sdk/examples/client.mjs";
import { dashboardProbe } from "../../apps/dashboard/examples/client.mjs";
const a = { provider: "codex", id: "codex-normal", revision: 1 };
const b = { provider: "claude", id: "claude-normal", revision: 1 };
test("independent SDK and dashboard envelopes", async () => {
  const left = await sdkProbe(createClient());
  const right = await dashboardProbe(createClient());
  assert.deepEqual(left, right);
  assert.deepEqual(
    left.map((r) => (r.ok ? true : r.error)),
    [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      "conflict",
      "missing",
      "invalid",
      "denied",
      "stale",
    ],
  );
  assert.doesNotMatch(JSON.stringify(left), /FAKE_|We could|source|output/);
});
test("cancel, late completion and replacement stay scoped", async () => {
  const waits = [];
  const client = createClient(
    () => new Promise((resolve) => waits.push(resolve)),
  );
  const start = (id) => client({ op: "evaluate", key: a, job: id });
  const detail = (key) => client({ op: "detail", key });
  const before = await detail(b);
  const late = start("one");
  assert.equal((await detail(a)).value.progress, "running");
  assert.equal(
    (await client({ op: "cancel", key: b, job: "one" })).error,
    "stale",
  );
  assert.equal((await client({ op: "cancel", key: a, job: "one" })).ok, true);
  assert.equal((await detail(a)).value.lastSuccess, "r1");
  const next = start("two");
  waits[1]();
  assert.equal((await next).ok, true);
  waits[0]();
  assert.equal((await late).error, "stale");
  assert.equal((await detail(a)).value.lastSuccess, "two");
  assert.deepEqual(await detail(b), before);
  assert.equal((await start("two")).error, "conflict");
});
test("only current generation can authorize or export", async () => {
  const client = createClient();
  const request = (op, generation) => client({ op, key: a, generation });
  assert.equal((await request("export", 0)).error, "denied");
  await request("preview", 0);
  assert.equal((await request("approve", 0)).error, "conflict");
  assert.ok((await request("approve", 1)).ok);
  assert.ok((await request("export", 1)).ok);
  await request("revoke", 1);
  assert.equal((await request("export", 1)).error, "conflict");
  assert.equal((await request("export", 2)).error, "denied");
});
test("failure response is sanitized", async () => {
  const client = createClient(() => {
    throw Error("FAKE_PATH");
  });
  assert.deepEqual(await client({ op: "evaluate", key: a, job: "error1" }), {
    ok: false,
    error: "failed",
  });
  assert.equal(
    (await client({ op: "detail", key: a })).value.lastSuccess,
    "r1",
  );
});
