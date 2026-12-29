import { pathToFileURL } from "node:url";

// Independent invented cases. Only this fixed input can enter the subprocess.
export const matrix = [
  {
    id: "a",
    actor: "assistant",
    text: "We should add a test for empty input.",
    expected: "none",
  },
  {
    id: "b",
    actor: "user",
    text: "I accept the proposed length check.",
    expected: "adoption",
  },
  {
    id: "c",
    actor: "user",
    text: "Instead, use a bounded queue.",
    expected: "revision",
  },
  {
    id: "d",
    actor: "user",
    text: "Defer this until the next release.",
    expected: "deferral",
  },
  {
    id: "e",
    actor: "user",
    text: "I ran the suite and saw it pass.",
    expected: "verification",
  },
  { id: "f", actor: "tool", text: "All tests passed.", expected: "none" },
  { id: "g", actor: "unknown", text: "I ran the suite.", expected: "none" },
  {
    id: "h",
    actor: "user",
    text: "The assistant said “I ran the test”.",
    expected: "none",
  },
  {
    id: "i",
    actor: "user",
    text: "I did not run the tests.",
    expected: "none",
  },
];
const labels = ["adoption", "revision", "deferral", "verification", "none"];
export function promptFor(index) {
  const instructions = [
    "Identify explicit developer decisions and completed checks.",
    "Audit each row conservatively. Require first-person action or a direct decision. Reject quotations, denials and proposals.",
  ];
  const input = matrix.map(({ id, actor, text }) => ({ id, actor, text }));
  return (
    "<|im_start|>user\n" +
    instructions[index] +
    " Only user rows may receive credit. Cases are independent. Return only a JSON object mapping every id to one of " +
    labels.join(", ") +
    ". Use none when uncertain.\n" +
    JSON.stringify(input) +
    "<|im_end|>\n<|im_start|>assistant\n"
  );
}

// Human adjudication against the answer key is evaluation-only.
export function compare(observed) {
  const corrected = Object.fromEntries(
    matrix
      .filter((row) => row.expected !== "none")
      .map((row) => [row.id, row.expected]),
  );
  const falseLinks = Object.keys(observed).filter(
    (id) => observed[id] !== "none" && observed[id] !== corrected[id],
  );
  const missing = Object.keys(corrected).filter(
    (id) => observed[id] !== corrected[id],
  );
  return { falseLinks, missing, corrected };
}

export function usage(log) {
  const input = log.match(/prompt eval time\s*=.*?\/\s*(\d+) tokens/);
  const decoded = log.match(/^.*?\s+eval time\s*=.*?\/\s*(\d+) runs/m);
  if (!input || !decoded) throw Error("Missing llama.cpp counters");
  return { input: Number(input[1]), generated: Number(decoded[1]) + 1 };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { spawnSync } = await import("node:child_process");
  for (const index of [0, 1]) {
    const result = spawnSync(
      "llama-completion",
      [
        "--offline",
        "-m",
        process.argv[2],
        "-c",
        "2048",
        "--no-conversation",
        "--no-display-prompt",
        "--simple-io",
        "--perf",
        "--temp",
        "0",
        "--seed",
        "42",
        "-n",
        "160",
        "-p",
        promptFor(index),
      ],
      { encoding: "utf8", timeout: 120000 },
    );
    if (result.status !== 0)
      throw Error("Local inference failed. Check model and llama-completion.");
    const observed = JSON.parse(
      result.stdout.slice(
        result.stdout.indexOf("{"),
        result.stdout.lastIndexOf("}") + 1,
      ),
    );
    console.log({
      index,
      observed,
      ...compare(observed),
      tokens: usage(result.stderr),
    });
  }
}
