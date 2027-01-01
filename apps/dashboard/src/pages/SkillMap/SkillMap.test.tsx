// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { skillsExample } from "../../../qa/skill-example.js";
import { SkillMap } from "./index.js";

afterEach(cleanup);
const report = skillsExample();
const base = { sessionKey: report.key, back: vi.fn(), onEvidence: vi.fn() };
test.each([
  "partial",
  "zero",
  "missing",
  "long",
] as const)("chart and table agree for %s", async (mode) => {
  const data = skillsExample(mode);
  const user = userEvent.setup(),
    onEvidence = vi.fn();
  render(
    <SkillMap
      {...base}
      onEvidence={onEvidence}
      load={async () => ({ ok: true, value: data })}
    />,
  );
  const table = await screen.findByRole("table", {
    name: "Scores and evidence",
  });
  const chart = screen.getByRole("figure", { name: "Skill scores" });
  const rows = within(table).getAllByRole("rowgroup");
  expect(rows).toHaveLength(3);
  expect(rows[1].textContent).toContain(data.metrics[0].label);
  expect(rows[1].textContent).toContain("60%");
  expect(rows[2].textContent).toContain("Insufficient evidence");
  expect(
    screen.getByText(mode === "missing" ? "0%" : "60%", { selector: "dd" }),
  ).toBeTruthy();
  expect(
    screen.getByText(
      data.total === null ? "Insufficient evidence" : String(data.total),
      { selector: "dd" },
    ),
  ).toBeTruthy();
  if (data.total === null) {
    expect(within(chart).queryByRole("meter")).toBeNull();
    expect(within(table).queryByRole("button")).toBeNull();
  } else {
    const meter = within(chart).getByRole("meter", {
      name: data.metrics[0].label,
    });
    expect(meter.getAttribute("aria-valuenow")).toBe(String(data.total));
    const action = within(rows[1]).getByRole("button");
    action.focus();
    await user.keyboard("{Enter}");
    expect(onEvidence).toHaveBeenCalledExactlyOnceWith(
      data.metrics[0].evidence[0],
    );
  }
});
test("foreign revisions never reveal another map or evidence", async () => {
  const stale = skillsExample();
  stale.metrics[0].evidence[0].evidence.revision = 1;
  render(
    <SkillMap {...base} load={async () => ({ ok: true, value: stale })} />,
  );
  await screen.findByRole("alert");
  expect(screen.queryByText(stale.profileLabel)).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
});
test("late loaders cannot replace a new session", async () => {
  let release!: () => void;
  const slow = async () => {
    await new Promise<void>((r) => {
      release = r;
    });
    return { ok: true as const, value: report };
  };
  const app = render(<SkillMap {...base} load={slow} />);
  expect(screen.getByRole("status")).toBeTruthy();
  app.rerender(
    <SkillMap {...base} sessionKey={{ ...report.key, revision: 3 }} />,
  );
  release();
  expect(await screen.findByText("Trace default")).toBeTruthy();
  expect(screen.queryByText(report.profileLabel)).toBeNull();
});
test("a scored axis opens its first citation from the keyboard", async () => {
  const onEvidence = vi.fn();
  render(
    <SkillMap
      {...base}
      onEvidence={onEvidence}
      load={async () => ({ ok: true, value: report })}
    />,
  );
  const chart = await screen.findByRole("figure");
  const axis = within(chart).getByRole("button", { name: /日程の明示/ });
  axis.focus();
  await userEvent.keyboard("{Enter}");
  expect(onEvidence).toHaveBeenCalledExactlyOnceWith(
    report.metrics[0].evidence[0],
  );
});
test("long rubric labels span the table rather than a narrow score column", async () => {
  const value = skillsExample("long");
  render(<SkillMap {...base} load={async () => ({ ok: true, value })} />);
  const table = await screen.findByRole("table");
  const header = within(table).getByRole("rowheader", {
    name: value.metrics[0].label,
  });
  expect(header.getAttribute("colspan")).toBe("3");
});

import { historyExample } from "../../../qa/skill-example.js";
import { EvaluationHistory } from "./EvaluationHistory.js";

test("history compares consecutive comparable successes and selects by keyboard without evaluating", async () => {
  const user = userEvent.setup(),
    select = vi.fn(),
    applied = historyExample(3),
    earlier = historyExample(1, 0);
  const cancelled = {
    ...historyExample(2),
    status: "cancelled" as const,
    error: "cancelled" as const,
    scores: null,
    report: null,
  };
  render(
    <SkillMap
      {...base}
      history={
        <EvaluationHistory
          sessionKey={base.sessionKey}
          reports={[applied, cancelled, earlier]}
          applied={applied}
          select={select}
        />
      }
    />,
  );
  const history = within(
    screen.getByRole("region", { name: "Evaluation history" }),
  );
  expect(history.getByText(/\+80/)).toBeTruthy();
  expect(history.getByText("Cancelled")).toBeTruthy();
  expect(history.getAllByText(/Evaluator.*example-local/)).toHaveLength(3);
  expect(select).not.toHaveBeenCalled();
  const buttons = history.getAllByRole("button");
  expect(buttons).toHaveLength(2);
  buttons[1].focus();
  await user.keyboard("{Enter}");
  expect(select).toHaveBeenCalledExactlyOnceWith(earlier);
});
test.each([
  "model",
  "destination",
  "configHash",
  "promptHash",
  "source",
  "correctionRevision",
  "coverage",
  "axes",
  "stale",
])("history suppresses deltas for different %s", (field) => {
  const earlier = historyExample(1, 20),
    applied = historyExample(2);
  if (!earlier.scores) throw Error();
  if (field === "coverage") earlier.scores.coverage = 0.5;
  else if (field === "destination")
    earlier.destination = "https://api.openai.com/v1/responses";
  else if (field === "axes") earlier.scores.metrics.reverse();
  else if (field === "stale") earlier.evidenceAvailable = false;
  else
    Object.assign(earlier, {
      [field]: field === "correctionRevision" ? 1 : "different",
    });
  render(
    <EvaluationHistory
      sessionKey={base.sessionKey}
      reports={[applied, earlier]}
      applied={applied}
      select={vi.fn()}
    />,
  );
  expect(screen.queryByText(/\+60/)).toBeNull();
  expect(screen.getByText(/Not comparable/)).toBeTruthy();
  if (field === "stale")
    expect(screen.getByText(/Evidence unavailable/)).toBeTruthy();
});
test("history hides foreign sessions and never redirects stale evidence", () => {
  const current = historyExample(),
    foreign = historyExample(2),
    stale = historyExample(3);
  foreign.key = { ...foreign.key, id: "other" };
  foreign.model = "unrelated-model";
  stale.key = { ...stale.key, revision: 1 };
  render(
    <EvaluationHistory
      sessionKey={base.sessionKey}
      reports={[current, foreign, stale]}
      select={vi.fn()}
    />,
  );
  expect(screen.queryByText(/unrelated-model/)).toBeNull();
  expect(screen.getByText(/Evidence unavailable/)).toBeTruthy();
});
test("old revisions cannot present a comparable change or a live evidence link", async () => {
  const select = vi.fn(),
    older = historyExample(1, 20),
    latest = historyExample(2);
  const user = userEvent.setup();
  render(
    <EvaluationHistory
      reports={[latest, older]}
      sessionKey={{ ...base.sessionKey, revision: 3 }}
      select={select}
    />,
  );
  expect(screen.queryByText(/\+60/)).toBeNull();
  await user.click(screen.getAllByRole("button")[1]);
  expect(select).toHaveBeenCalledExactlyOnceWith({
    ...older,
    report: null,
    evidenceAvailable: false,
  });
});
// jsdom does not implement modal dialog methods. Native focus and Escape are checked in Chromium.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}

import { evaluationFixture } from "../../../qa/evaluation-example.js";

test("selecting or opening the dialog never invokes an evaluator and failure preserves the applied profile", async () => {
  const fixture = evaluationFixture("failed");
  const user = userEvent.setup();
  render(<SkillMap {...base} evaluation={fixture.client} />);
  await user.selectOptions(await screen.findByLabelText("Profile"), "team");
  await user.click(screen.getByRole("button", { name: "Evaluate" }));
  const dialog = await screen.findByRole("dialog");
  for (const text of ["harbor", "2.1", "local-rubric-v1"])
    expect(dialog.textContent).toContain(text);
  expect(fixture.calls).toEqual(["open", "preview"]);
  await user.click(
    within(dialog).getByRole("button", { name: "Run evaluation" }),
  );
  expect((await screen.findByRole("alert")).textContent).toContain("previous");
  expect(fixture.calls).toEqual(["open", "preview", "run"]);
  expect(screen.getByRole("meter").getAttribute("value")).toBe("80");
});
test("redrawing weight is local and leaves the original report untouched", async () => {
  const fixture = evaluationFixture("ready");
  const user = userEvent.setup();
  render(<SkillMap {...base} evaluation={fixture.client} />);
  const weight = await screen.findByLabelText("Weight · 日程の明示");
  await user.clear(weight);
  await user.type(weight, "10");
  await user.click(screen.getByRole("button", { name: "Apply weights" }));
  expect(await screen.findByText("20%", { selector: "dd" })).toBeTruthy();
  expect(fixture.calls).toEqual(["open", "weights"]);
  expect(fixture.view.reports[0].report?.coverage).toBe(0.6);
});
test("a pending evaluation cancels and cannot publish into a different session", async () => {
  const fixture = evaluationFixture("pending");
  const user = userEvent.setup();
  const app = render(<SkillMap {...base} evaluation={fixture.client} />);
  await user.click(await screen.findByRole("button", { name: "Evaluate" }));
  await user.click(screen.getByRole("button", { name: "Run evaluation" }));
  await user.click(
    await screen.findByRole("button", { name: "Cancel active evaluation" }),
  );
  expect(fixture.calls).toContain("cancel");
  app.rerender(
    <SkillMap {...base} sessionKey={{ ...report.key, revision: 5 }} />,
  );
  fixture.finish();
  expect(await screen.findByText("Trace default")).toBeTruthy();
  expect(screen.queryByRole("meter")).toBeNull();
});

import { historyView } from "../../../qa/skill-example.js";

test("reopening restores runs and historical selection with no new evaluation", async () => {
  const view = historyView("history");
  const client = vi.fn(async () => ({ ok: true as const, value: view }));
  const user = userEvent.setup();
  const app = render(<SkillMap {...base} evaluation={client} />);
  const history = await screen.findByRole("region", {
    name: "Evaluation history",
  });
  const prior = within(history).getAllByRole("button")[1];
  await user.click(prior);
  expect(prior.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Planning · 計画" }),
  );
  expect(screen.getByRole("meter").getAttribute("value")).toBe("50");
  app.rerender(<SkillMap {...base} evaluation={client} />);
  expect(screen.getByRole("meter").getAttribute("value")).toBe("50");
  expect(client).toHaveBeenCalledExactlyOnceWith(base.sessionKey, {
    type: "open",
  });
});
test("stale view-only history shows saved scores without evaluation controls or links", async () => {
  const view = historyView("stale-history");
  view.choices = [];
  view.reports = view.reports.slice(-1);
  view.key = { ...view.key, revision: 3 };
  render(
    <SkillMap
      {...base}
      sessionKey={view.key}
      evaluation={async () => ({ ok: true, value: view })}
    />,
  );
  expect((await screen.findByRole("meter")).getAttribute("value")).toBe("50");
  expect(screen.getByText(/Evidence unavailable/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Evaluate" })).toBeNull();
  expect(
    within(screen.getByRole("table")).queryAllByText(/Evidence excerpts/),
  ).toHaveLength(0);
  expect(within(screen.getByRole("figure")).queryByRole("button")).toBeNull();
});
test("a different job completing first never becomes the confirmed result", async () => {
  const f = evaluationFixture("ready");
  const conflicting = {
    ...f.view.reports[0],
    id: "6a246cd2-ca75-4566-8660-000000000004",
    profile: { ...f.view.reports[0].profile, label: "Foreign winner" },
  };
  const client: typeof f.client = (key, action) =>
    action.type === "run"
      ? Promise.resolve({
          ok: true,
          value: {
            ...f.view,
            reports: [conflicting, ...f.view.reports],
            resultId: f.view.reports[0].id,
          },
        })
      : f.client(key, action);
  render(<SkillMap {...base} evaluation={client} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Evaluate" }));
  await user.click(screen.getByRole("button", { name: "Run evaluation" }));
  await screen.findByText("Evaluation complete.");
  const applied = screen.getByText(/^Applied ·/);
  expect(applied.getAttribute("data-applied")).toBe(f.view.reports[0].id);
  expect(applied.textContent).not.toContain("Foreign winner");
  expect(
    screen
      .getByRole("button", { name: /Foreign winner/ })
      .getAttribute("aria-pressed"),
  ).toBe("false");
});
test("the result precedes the weight editor so the chart stays easy to reach", async () => {
  render(<SkillMap {...base} evaluation={evaluationFixture("ready").client} />);
  const chart = await screen.findByRole("figure");
  const editor = screen.getByRole("group", { name: "Adjust weights locally" });
  expect(
    chart.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("a stale Codex capability cannot change the local-only preview or confirmation", async () => {
  const f = evaluationFixture("ready");
  const client = vi.fn(f.client);
  const user = userEvent.setup();
  render(<SkillMap {...base} evaluation={client} />);
  await screen.findByLabelText("Profile");
  expect(screen.queryByLabelText("Evaluator")).toBeNull();
  expect(screen.queryByRole("option", { name: "Codex" })).toBeNull();
  expect(screen.getByText(/Local rubric only/)).toBeTruthy();
  expect(screen.getByText(/1 of 2 events/)).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Profile"), "team");
  expect(f.calls).toEqual(["open"]);
  const start = screen.getByRole("button", { name: "Evaluate" });
  await user.click(start);
  const modal = await screen.findByRole("dialog");
  expect(modal.textContent).not.toContain("synthetic.invalid");
  expect(modal.textContent).toContain("確認します");
  expect(modal.textContent).toContain("Nothing is sent remotely");
  await user.click(within(modal).getByText("Cancel"));
  expect(f.calls).toEqual(["open", "preview", "dismiss"]);
  expect(screen.queryByText(/確認します/)).toBeNull();
  await user.click(start);
  await user.click(
    await screen.findByRole("button", { name: "Run evaluation" }),
  );
  const actions = client.mock.calls.map(([, action]) => action);
  expect(actions[4]).toMatchObject({
    type: "run",
    slot: "team",
    evaluator: "local",
    job: actions[3].type === "preview" && actions[3].job,
  });
  expect(actions[4]).not.toHaveProperty("payload");
  expect(actions[4]).not.toHaveProperty("destination");
  expect(actions[3]).not.toEqual(actions[1]);
});

test("blocked evidence explains the reason and retains prior scores", async () => {
  const f = evaluationFixture("ready");
  f.view.choices = [];
  f.view.eligibility = {
    version: 1,
    key: base.sessionKey,
    tier: "view_only",
    reason: "ambiguous",
    eligible: 0,
    total: 2,
    excluded: { ambiguous: 2 },
  };
  render(<SkillMap {...base} evaluation={f.client} />);
  expect(await screen.findByText(/View only/)).toBeTruthy();
  expect(
    screen.getByText(/0 of 2 events · Attribution is ambiguous/),
  ).toBeTruthy();
  expect(
    screen.getByText(/Excluded · Attribution is ambiguous \(2\)/),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Evaluate" })).toBeNull();
  expect(screen.getByRole("meter").getAttribute("value")).toBe("80");
});

test("selecting history during a slow refresh leaves evaluation available", async () => {
  const fixture = evaluationFixture("ready");
  const user = userEvent.setup();
  let release = () => {};
  let opens = 0;
  const client: typeof fixture.client = async (key, action) => {
    if (action.type === "open" && ++opens === 2)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return fixture.client(key, action);
  };
  render(<SkillMap {...base} evaluation={client} />);
  await user.click(await screen.findByText("Refresh profiles"));
  await user.click(
    within(
      screen.getByRole("region", { name: "Evaluation history" }),
    ).getByRole("button"),
  );
  release();
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Evaluate" })
      .disabled,
  ).toBe(false);
  expect(screen.queryByText(/Preparing private preview/)).toBeNull();
});

test.each([
  "destination",
  "model",
  "evaluator",
])("dismiss a stale %s before showing a local preview", async (field) => {
  const f = evaluationFixture("ready");
  const client: typeof f.client = async (key, action) => {
    const result = await f.client(key, action);
    if (result.ok && result.value.preview) {
      const { preview } = result.value;
      if (field === "destination") preview.destination = "synthetic.invalid";
      if (field === "model") preview.expected.model = "synthetic-model";
      if (field === "evaluator") preview.evaluator = "codex";
    }
    return result;
  };
  render(<SkillMap {...base} evaluation={client} />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Evaluate" }),
  );
  await screen.findByRole("alert");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(f.calls).toEqual(["open", "preview", "dismiss"]);
});

import { LocaleProvider } from "../../locale.js";

test.each([
  "en",
  "ja",
] as const)("explain experimental compatibility for view-only sessions in %s", async (locale) => {
  const f = evaluationFixture("ready");
  f.view.key = { ...base.sessionKey, provider: "claude" };
  f.view.eligibility = {
    version: 1,
    key: f.view.key,
    tier: "view_only",
    reason: "version",
    eligible: 0,
    total: 2,
    excluded: { version: 2 },
  };
  f.view.choices = [];
  f.view.reports = [];
  render(
    <LocaleProvider initial={locale}>
      <SkillMap {...base} sessionKey={f.view.key} evaluation={f.client} />
    </LocaleProvider>,
  );
  expect(
    await screen.findByText(
      locale === "ja"
        ? /Claude Code は試験対応/
        : /Claude Code support is experimental/,
    ),
  ).toBeTruthy();
  expect(
    screen.getByText(
      locale === "ja"
        ? /全 2 件中 0 件 · 未確認のバージョン/
        : /0 of 2 events · Unknown version/,
    ),
  ).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
});

import { normalEvaluation } from "../../../qa/evaluation-example.js";
import { exchange, harbor } from "../../../qa/exchange-example.js";
import { en } from "../../en.js";

test("embedded empty state offers only the eligible explicit action with no placeholder scores", async () => {
  const fixture = evaluationFixture("ready");
  fixture.view.reports = [];
  const back = vi.fn();
  const props = { ...base, back, embedded: true, evaluation: fixture.client };
  const app = render(<SkillMap {...props} suspended />);
  await screen.findByText(en.skillNoScore);
  expect(screen.getByText(en.skillUnscored)).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("meter")).toBeNull();
  expect(screen.queryByText(new RegExp(base.sessionKey.id))).toBeNull();
  expect(screen.queryByRole("button", { name: /Back to session/ })).toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(back).not.toHaveBeenCalled();
  app.rerender(<SkillMap {...props} />);
  expect(screen.getByRole("button", { name: "Evaluate" })).toBeTruthy();
  expect(fixture.calls).toEqual(["open"]);
  await userEvent.keyboard("{Escape}");
  expect(back).toHaveBeenCalledTimes(1);
});

test("a genuine zero retains its explanation, excerpt count and exact source turn", async () => {
  const result = await exchange().detail(harbor);
  if (!result.ok || !result.value.log) throw Error();
  const data = skillsExample("zero");
  const source = vi.fn();
  render(
    <SkillMap
      {...base}
      embedded
      onEvidence={source}
      log={result.value.log}
      load={async () => ({ ok: true, value: data })}
    />,
  );
  const table = await screen.findByRole("table");
  const [scored, missing] = within(table).getAllByRole("rowgroup").slice(1);
  expect(screen.getByText(en.skillScale)).toBeTruthy();
  expect(scored.textContent).toContain(data.metrics[0].explanation);
  expect(scored.textContent).toContain(en.skillEvidenceCount + " · 1");
  expect(scored.textContent).toContain("Event 6");
  expect(scored.textContent).not.toContain("line9");
  expect(missing.textContent).toContain(en.skillMissing);
  expect(missing.textContent).toContain(en.skillEvidenceCount + " · 0");
  expect(missing.textContent).not.toContain(en.skillUnscored);
  expect(within(scored).getByRole("button").textContent).toContain("午後");
  expect(within(missing).queryByRole("button")).toBeNull();
  expect(within(table).queryByText(en.skillMeaning.risk)).toBeNull();
  await userEvent.click(within(scored).getByRole("button"));
  expect(source).toHaveBeenCalledExactlyOnceWith(data.metrics[0].evidence[0]);
});

test("the bundled profile defines each of its six axes independently of the recorded result", async () => {
  const { key, client } = normalEvaluation("complete");
  render(<SkillMap {...base} embedded sessionKey={key} evaluation={client} />);
  const table = await screen.findByRole("table");
  for (const meaning of Object.values(en.skillMeaning))
    expect(within(table).getByText(meaning)).toBeTruthy();
});

test("a mismatched excerpt cannot label a turn or enable a jump", async () => {
  const result = await exchange().detail(harbor);
  if (!result.ok || !result.value.log) throw Error();
  const data = skillsExample();
  data.metrics[0].evidence[0].text = "夕方";
  render(
    <SkillMap
      {...base}
      embedded
      log={result.value.log}
      load={async () => ({ ok: true, value: data })}
    />,
  );
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("夕方")).toBeNull();
  expect(screen.queryByRole("meter")).toBeNull();
});

test("returning from an evidence hop keeps the same local evaluation mounted", async () => {
  const fixture = evaluationFixture("ready");
  const props = { ...base, embedded: true, evaluation: fixture.client };
  const view = render(<SkillMap {...props} />);
  await userEvent.selectOptions(
    await screen.findByLabelText("Profile"),
    "team",
  );
  view.rerender(
    <SkillMap {...props} suspended sessionKey={{ ...base.sessionKey }} />,
  );
  view.rerender(<SkillMap {...props} sessionKey={{ ...base.sessionKey }} />);
  expect(fixture.calls).toEqual(["open"]);
  expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe("team");
});
test("a historical entry flagged unavailable cannot reveal leftover evidence", async () => {
  const fixture = evaluationFixture("ready");
  fixture.view.reports[0].evidenceAvailable = false;
  render(<SkillMap {...base} embedded evaluation={fixture.client} />);
  await screen.findByText(en.evalStale);
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.queryByText(/午後/)).toBeNull();
});
