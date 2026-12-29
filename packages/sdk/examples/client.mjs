export async function sdkProbe(call) {
  const key = { provider: "claude", id: "claude-normal", revision: 1 };
  const results = [];
  for (const request of [
    { op: "sync" },
    { op: "list" },
    { op: "list", cursor: "snapshot2" },
    { op: "detail", key },
    { op: "review", key },
    { op: "growth" },
    { op: "evaluate", key, job: "run2" },
    { op: "preview", key, generation: 1 },
    { op: "detail", key: { ...key, revision: 2 } },
    { op: "detail", key: { ...key, provider: "codex" } },
    { op: "list", cursor: "bad" },
    { op: "export", key, generation: 2 },
    { op: "cancel", key, job: "run2" },
  ])
    results.push(await call(request));
  return results;
}
