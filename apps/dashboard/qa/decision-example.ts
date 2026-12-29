import type { ReviewData, ReviewItem, Citation } from "../src/review.js";
const key = { provider: "codex" as const, id: "harbor", revision: 2 };
export function decisionsExample(
  mode: "lifecycle" | "default" | "outcomes" | "long" = "default",
): ReviewData {
  const q = ["When?", "Where?", "Notes?", "Continue?"];
  const options = [["Soon", "Later"], ["Desk", "Desk"], [], ["Yes", "No"]];
  const answers = ["Later", "Desk", "午後"];
  const statuses = ["choice", "ambiguous", "free-text", "pending"] as const;
  const cite = (
    text: string,
    item: number,
    event = "line5",
    option: number | null = null,
  ): Citation => ({
    text,
    evidence: {
      ...key,
      version: 3,
      event,
      item,
      agent: null,
      option,
      start: 0,
      end: text.length,
    },
  });
  const items: ReviewItem[] = q.map((text, i) => ({
    id: "d_line5_" + i,
    state: "proposal",
    status: statuses[i],
    proposal: cite(text, i),
    options: options[i].map((o, n) => cite(o, i, "line5", n)),
    responses:
      i === 3
        ? []
        : [
            {
              ...cite(answers[i], [1, 2, 0][i], "line9"),
              status: i === 0 ? "choice" : i === 1 ? "ambiguous" : "free-text",
              selected: i === 0 ? 1 : null,
            },
          ],
    rationale: null,
    risks: [],
    checks: [],
  }));
  if (mode === "lifecycle") {
    const replies = [
      "I accept this proposal.",
      "Instead, use a queue.",
      "Defer this.",
      "I ran the tests and saw them pass.",
    ];
    const states = [
      "adoption",
      "revision",
      "deferral",
      "verification",
      "proposal",
    ] as const;
    return {
      key,
      items: states.map((state, i) => {
        const event = "proposal" + i;
        return {
          id: "d_" + event + "_0",
          proposal: cite(
            "I propose " +
              [
                "a retry.",
                "a stream.",
                "a migration.",
                "a smoke test.",
                "a follow-up.",
              ][i],
            0,
            event,
          ),
          state,
          status: replies[i] ? "statement" : "pending",
          options: [],
          checks: [],
          risks: [],
          rationale: null,
          responses: replies[i]
            ? [
                {
                  ...cite(replies[i], 0, "reply" + i),
                  status: "statement",
                  selected: null,
                },
              ]
            : [],
        };
      }),
    };
  }
  if (mode === "long")
    items[0].proposal = cite(
      "Should we keep the current layout? 表示順序と読みやすさを確認してください。".repeat(
        6,
      ),
      0,
    );
  if (mode === "outcomes") {
    const d = items[0];
    d.state = "revision";
    d.responses.push({
      ...cite("Instead, use tomorrow.", 0, "line10"),
      status: "statement",
      selected: null,
    });
    d.risks = [cite("The office may be closed.", 0, "line11")];
    d.checks = [
      {
        suggestion: cite("Check opening hours.", 0, "line12"),
        conflict: true,
        reports: [
          { ...cite("I saw it pass.", 0, "line13"), outcome: "passed" },
        ],
        observations: [
          {
            event: "line14",
            execution: "exec_line14",
            exit: 1,
            status: "failed",
          },
        ],
      },
    ];
  }
  return { key, items };
}

export function agendaExample(
  decisionIds: string[] = ["d_line5_0"],
  correctionRevision = 0,
): import("@trace-internal/sdk").PrivateBriefing {
  const { key, items } = decisionsExample();
  return {
    version: 1,
    key,
    scope: "a".repeat(64),
    correctionRevision,
    memo: "",
    items: decisionIds.map((decisionId, i) => ({
      decisionId,
      suggestion: "proposal",
      topic: "Open proposal " + (i + 1),
      question: "What would help us assess this proposal?",
      source:
        items[items.findIndex((item) => item.id === decisionId)].proposal
          .evidence,
    })),
  };
}
