import { createClient } from "../contracts/v2/client.mjs";
const client = createClient();
const key = { provider: "codex", id: "codex-normal", revision: 1 } as const;
async function check() {
  const result = await client({ op: "detail", key });
  if (result.ok) result.value.lastSuccess?.toUpperCase();
  // @ts-expect-error scope requires revision
  await client({ op: "review", key: { id: "x", provider: "claude" } });
  // @ts-expect-error approval must name current generation
  await client({ op: "approve", key });
  // @ts-expect-error no caller-supplied eligibility
  await client({ op: "evaluate", key, job: "x", supported: true });
}
void check;
