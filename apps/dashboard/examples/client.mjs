export async function dashboardProbe(call) {
  const sync = await call({ op: "sync" });
  const first = await call({ op: "list" });
  const second = await call({ op: "list", cursor: first.value.cursor });
  const [key] = first.value.items;
  const detail = await call({ op: "detail", key });
  if (detail.value.capability.tier !== "supported")
    throw Error("unexpected control");
  const job = "run2";
  return [
    sync,
    first,
    second,
    detail,
    await call({ op: "review", key }),
    await call({ op: "growth" }),
    await call({ op: "evaluate", key, job }),
    await call({ op: "preview", key, generation: detail.value.generation + 1 }),
    await call({ op: "detail", key: { ...key, revision: key.revision + 1 } }),
    await call({
      op: "detail",
      key: { ...key, provider: second.value.items[0].provider },
    }),
    await call({ op: "list", cursor: "bad" }),
    await call({ op: "export", key, generation: 2 }),
    await call({ op: "cancel", key, job }),
  ];
}
