import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import {
  editBriefing,
  listShareChoices,
  previewShare,
  readBriefing,
  shareProjectionSchema,
  syncSessions,
  writeCorrection,
  type ShareSelection,
  type Key,
} from "./index.js";

const a = { provider: "codex", id: "harbor", revision: 2 } as const;
const b = { ...a, id: "lagoon" };
const redacted = "[redacted]";
const error = "Share preview unavailable";
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-share-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const cache = join(dir, "cache"),
    root = join(dir, "input");
  mkdirSync(root);
  const src = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  const file = join(root, "codex-a.jsonl");
  writeFileSync(file, src);
  writeFileSync(
    join(root, "codex-b.jsonl"),
    src.replaceAll("harbor", "lagoon").replace("When?", "OTHER_SESSION"),
  );
  syncSessions(cache, root, () => {});
  const choices = (key: Key = a) => listShareChoices(cache, root, key);
  const preview = (input: unknown, key: Key = a) =>
    previewShare(cache, root, key, input as ShareSelection);
  const read = () => readBriefing(cache, root, a);
  async function save(topic: string, question: string) {
    const { draft, generation } = await read();
    return editBriefing(cache, root, a, {
      op: "save",
      scope: draft.scope,
      generation,
      correctionRevision: draft.correctionRevision,
      memo: "OMIT_MEMO 私の記録",
      items: [{ decisionId: "d_line5_0", topic, question }],
    });
  }
  return { choices, preview, read, save, root, cache, file, src };
}

test("only selected, ordered prose crosses the five Share v1 preview boundaries", async () => {
  const { choices, preview, save, file, src } = setup();
  await save("  境界の確認。  ", "What changed?");
  const all = await choices();
  expect(all).toHaveLength(4);
  expect(all[0]).toEqual({
    topic: "境界の確認。",
    question: "What changed?",
    token: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
  expect(JSON.stringify(all)).not.toMatch(
    /OMIT|私の記録|OTHER_SESSION|harbor|lagoon|When|Later|午後|line5|Check the dates|accepted|Ready|Checking/,
  );
  const items = [
    {
      token: all[2].token,
      topic: "Revisit assumptions",
      question: "Which constraints matter?",
    },
    { token: all[0].token },
  ];
  const expected = [
    { topic: "Revisit assumptions", question: "Which constraints matter?" },
    { topic: "境界の確認。", question: "What changed?" },
  ];
  for (const format of ["html", "markdown", "png", "presentation"] as const) {
    const result = await preview({ format, items });
    expect(result).toEqual({ version: 1, items: expected });
    expect(shareProjectionSchema(format).parse(result)).toEqual(result);
  }
  const diagram = await preview({
    format: "mermaid",
    items: items.map(({ token, topic }) =>
      topic ? { token, topic } : { token },
    ),
  });
  expect(diagram).toEqual({
    version: 1,
    items: expected.map(({ topic }) => ({ topic })),
  });
  expect(
    shareProjectionSchema("mermaid").safeParse({ version: 1, items: expected })
      .success,
  ).toBe(false);
  expect(readFileSync(file, "utf8")).toBe(src);
});

test("recorded replies, private metadata and unsupported edits never authorize a selection", async () => {
  const { choices, preview } = setup();
  const [{ token }] = await choices();
  const item = { token };
  const valid = { format: "html", items: [item] };
  for (const input of [
    undefined,
    {},
    { ...valid, items: [] },
    { ...valid, items: [item, item] },
    { ...valid, format: "pdf" },
    { ...valid, approved: true },
    { ...valid, memo: "OMIT_MEMO" },
    { format: "mermaid", items: [{ token, question: "Private?" }] },
    ...[
      { source: { raw: "OTHER_SESSION" } },
      { score: 1 },
      { decisionId: "d_line5_0" },
      { topic: "   " },
      { topic: "a".repeat(241) },
      { topic: "<script>hidden</script>" },
      { question: "const x = 1;" },
      { topic: undefined },
      { topic: { value: "Nested" } },
    ].map((extra) => ({ ...valid, items: [{ token, ...extra }] })),
  ]) {
    await expect(preview(input)).rejects.toThrow(error);
  }
  await expect(preview(valid, { ...a, memo: "secret" } as Key)).rejects.toThrow(
    error,
  );
});

test("mask before listing or previewing and allow a deliberate manual rewrite", async () => {
  const { choices, preview, save } = setup();
  await save("Review ./private/record.txt", "Bearer synthetic-value");
  const [first] = await choices();
  expect(first).toEqual({
    token: expect.any(String),
    topic: redacted,
    question: redacted,
  });
  for (const text of [
    "secret = SYNTHETIC",
    "api_key: synthetic",
    "sk-example0001",
    "~/demo",
    "C:\\Private\\note.txt",
    "/var/example",
    "../other",
    "ghp_abcdefghijklmnopqrstuvxyz01234567890",
    "https://example.invalid/private",
    "認証 token: 敏感",
  ]) {
    const result = await preview({
      format: "markdown",
      items: [
        { token: first.token, topic: text, question: "What was learned?" },
      ],
    });
    expect(result.items).toEqual([
      { topic: redacted, question: "What was learned?" },
    ]);
  }
  const rewritten = { topic: "Consider alternatives", question: "Any risks?" };
  expect(
    await preview({
      format: "png",
      items: [{ ...rewritten, token: first.token }],
    }),
  ).toEqual({ version: 1, items: [rewritten] });
  expect(
    shareProjectionSchema("html").safeParse({
      version: 1,
      items: [{ ...rewritten, topic: "Bearer abc" }],
    }).success,
  ).toBe(false);
});

test("bind colliding decision IDs to one session, generation, correction revision and source", async () => {
  const { choices, preview, save, cache, root, file, src } = setup();
  const [first] = await choices();
  const request = (token: string) => ({
    format: "presentation",
    items: [{ token }],
  });
  await expect(preview(request(first.token), b)).rejects.toThrow(error);
  await expect(
    preview({ format: "html", items: [first, (await choices(b))[1]] }),
  ).rejects.toThrow(error);
  const saved = await save("Specific edit", "What should we try?");
  await expect(preview(request(first.token))).rejects.toThrow(error);
  const [fresh, second] = await choices();
  expect(fresh.topic).toBe("Specific edit");
  await writeCorrection(cache, root, a, {
    scope: saved.draft.scope,
    expectedRevision: 0,
    op: "exclude",
    decisionId: "d_line5_0",
  });
  for (const old of [fresh, second])
    await expect(preview(request(old.token))).rejects.toThrow(error);
  const remaining = await choices();
  expect(remaining).toHaveLength(3);
  expect(JSON.stringify(remaining)).not.toContain("Specific edit");
  writeFileSync(file, src.replace("Ready", "OTHER_SOURCE"));
  await expect(preview(request(remaining[0].token))).rejects.toThrow(error);
  await expect(choices()).rejects.toThrow(error);
});

test("mask segmented credential prefixes before private listing and direct edits", async () => {
  const { save, choices, preview } = setup();
  const demo = "a".repeat(20);
  for (const secret of [
    `sk-proj-${demo}`,
    `sk-svcacct-${demo}`,
    `sk-ant-api03-${demo}`,
    `sk-live-${demo}`,
    `sk_test_${demo}`,
    `xoxb-${demo}`,
    `Bearer ${demo}`,
    ".env.local",
    "資料／内部",
    "a".repeat(64),
  ]) {
    await save(secret, "Question?");
    const [{ topic, token }] = await choices();
    expect(topic).toBe(redacted);
    expect(
      await preview({
        format: "presentation",
        items: [{ token, question: secret }],
      }),
    ).toEqual({ version: 1, items: [{ topic: redacted, question: redacted }] });
  }
});

test("Claude requires an actual decision, even with a recorded reply and colliding session key", async () => {
  const { root, cache, choices, preview } = setup();
  const normal = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v1/claude-normal.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  const empty = {
    provider: "claude",
    id: "claude-normal",
    revision: 1,
  } as const;
  const key = { ...empty, id: "harbor" };
  writeFileSync(join(root, "claude-a.jsonl"), normal);
  writeFileSync(
    join(root, "claude-b.jsonl"),
    normal
      .replaceAll(empty.id, key.id)
      .replace("We could test the boundary.", "I propose a length check."),
  );
  syncSessions(cache, root, () => {});
  expect(await choices(empty)).toEqual([]);
  const list = await choices(key);
  expect(list).toHaveLength(1);
  const request = { format: "html", items: [{ token: list[0].token }] };
  expect(await preview(request, key)).toEqual({
    version: 1,
    items: [
      {
        topic: "Open proposal 1",
        question: "What would help us assess this proposal?",
      },
    ],
  });
  await expect(preview(request, empty)).rejects.toThrow(error);
  await expect(preview(request, a)).rejects.toThrow(error);
});

test("mask repeated and incomplete private key headers without scanning for a suffix", async () => {
  const { save, choices, preview } = setup();
  const header = "-----begin ";
  for (const value of [
    header.repeat(12) + "INCOMPLETE",
    header.repeat(10000),
    "-----BEGIN TEST PRIVATE KEY-----",
  ]) {
    await save(value, "Question?");
    const [choice] = await choices();
    expect(choice.topic).toBe(redacted);
    const result = await preview({
      format: "html",
      items: [{ token: choice.token, topic: "Topic", question: value }],
    });
    expect(result.items).toEqual([{ topic: "Topic", question: redacted }]);
  }
});
