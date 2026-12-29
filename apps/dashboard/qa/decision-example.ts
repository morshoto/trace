import type { ReviewData, ReviewItem, Citation } from "../src/review.js";
const key = { provider: "codex" as const, id: "harbor", revision: 2 };
export function decisionsExample(
  mode: "default" | "outcomes" | "long" = "default",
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
