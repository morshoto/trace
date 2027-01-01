// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { LocaleProvider } from "../../locale.js";
import { decisionsExample } from "../../../qa/decision-example.js";
import { DecisionReview } from "./index.js";
afterEach(cleanup);
const data = decisionsExample();
const props = {
  sessionKey: data.key,
  load: async () => ({ ok: true as const, value: data }),
  back: vi.fn(),
};
test("keyboard selects exact alternatives, ambiguous, free text and pending replies", async () => {
  const user = userEvent.setup();
  render(<DecisionReview {...props} />);
  const detail = await screen.findByRole("article", { name: "When?" });
  expect(within(detail).getByText("Soon")).toBeTruthy();
  expect(within(detail).getAllByText("Later")).toHaveLength(2);
  expect(within(detail).getByText("Selected")).toBeTruthy();
  expect(within(detail).getByText("Unknown rationale")).toBeTruthy();
  expect(within(detail).getByText("No observed result")).toBeTruthy();
  const list = screen.getByRole("list", { name: "Decisions" });
  const buttons = within(list).getAllByRole("button");
  expect(buttons).toHaveLength(4);
  buttons[0].focus();
  await user.keyboard("{Tab}{Enter}");
  expect(document.activeElement).toBe(buttons[1]);
  expect(
    within(screen.getByRole("article")).getByText("Ambiguous reply"),
  ).toBeTruthy();
  expect(screen.queryByText("Selected")).toBeNull();
  await user.keyboard("{Tab}{Enter}");
  expect(screen.getByText("午後")).toBeTruthy();
  await user.keyboard("{Tab}{Enter}");
  expect(screen.getByText("No recorded reply")).toBeTruthy();
  expect(screen.queryByText("Confirmed")).toBeNull();
  await user.keyboard("{Escape}");
  expect(props.back).toHaveBeenCalledOnce();
});
test("localizes labels while preserving recorded language", async () => {
  render(
    <LocaleProvider initial="ja">
      <DecisionReview {...props} />
    </LocaleProvider>,
  );
  const card = await screen.findByRole("article", { name: "When?" });
  expect(within(card).getByText("選択済み")).toBeTruthy();
  expect(within(card).getAllByText("Later")).toHaveLength(2);
});
test("never render a response from another revision", async () => {
  render(
    <DecisionReview {...props} sessionKey={{ ...data.key, revision: 7 }} />,
  );
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Later")).toBeNull();
});
test("empty analysis is distinct from unavailable evidence", async () => {
  render(
    <DecisionReview
      {...props}
      load={async () => ({ ok: true, value: { ...data, items: [] } })}
    />,
  );
  expect(await screen.findByText("No decisions found.")).toBeTruthy();
});
test("separate inferred action, conflict and failure from the recorded reply", async () => {
  const value = decisionsExample("outcomes");
  render(
    <DecisionReview {...props} load={async () => ({ ok: true, value })} />,
  );
  const card = await screen.findByRole("article");
  for (const label of [
    "Revised",
    "Conflicting evidence",
    "Failed",
    "Reported pass",
    "Unresolved risk",
  ])
    expect(within(card).getByText(label)).toBeTruthy();
});

const scope = "a".repeat(64);
const decisionId = data.items[0].id;
const overlay = { scope, key: data.key, revision: 0, entries: [] };
const editable = {
  ...props,
  load: async () => ({ ok: true as const, value: { ...data, overlay } }),
};
test("corrects rationale, retains original evidence and undoes exclusion by revision", async () => {
  const user = userEvent.setup();
  const text = "<img src=x> 夕方";
  const entry = { decisionId, text };
  const save = vi.fn();
  for (const [i, entries] of [
    [entry],
    [{ ...entry, excluded: true }],
    [entry],
    [],
  ].entries()) {
    save.mockResolvedValueOnce({
      ok: true,
      value: { ...overlay, revision: i + 1, entries },
    });
  }
  render(<DecisionReview {...editable} save={save} />);
  const click = async (name: string) =>
    user.click(await screen.findByRole("button", { name }));
  await click("Edit rationale");
  await user.type(screen.getByLabelText("Corrected rationale"), text);
  await click("Save correction");
  expect(save).toHaveBeenCalledWith(data.key, {
    decisionId,
    scope,
    expectedRevision: 0,
    op: "replace",
    text,
  });
  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByText("Original rationale")).toBeTruthy();
  expect(screen.queryByRole("img")).toBeNull();
  await click("Exclude from selection");
  expect(screen.getByText("Excluded from future selection")).toBeTruthy();
  await click("Undo last change");
  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText("Excluded from future selection")).toBeNull();
  await click("Undo last change");
  expect(screen.queryByText(text)).toBeNull();
  expect(save).toHaveBeenLastCalledWith(data.key, {
    decisionId,
    scope,
    expectedRevision: 3,
    op: "undo",
  });
});
test("escape cancels the editor and a stale edit cannot replace evidence", async () => {
  const user = userEvent.setup(),
    back = vi.fn();
  const save = vi.fn().mockResolvedValue({
    ok: true,
    value: {
      ...overlay,
      scope: "b".repeat(64),
      revision: 1,
      entries: [{ decisionId, text: "foreign" }],
    },
  });
  render(<DecisionReview {...editable} save={save} back={back} />);
  const edit = await screen.findByRole("button", { name: "Edit rationale" });
  await user.click(edit);
  await user.keyboard("{Escape}");
  expect(back).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(edit);
  await user.click(
    screen.getByRole("button", { name: "Exclude from selection" }),
  );
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("foreign")).toBeNull();
  expect(screen.getByRole("article", { name: "When?" })).toBeTruthy();
});
test("switching clients clears an old decision before loading a new scope", async () => {
  const view = render(<DecisionReview {...props} />);
  await screen.findByRole("article");
  view.rerender(
    <DecisionReview {...props} load={() => new Promise(() => {})} />,
  );
  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.getByText("Loading decisions…")).toBeTruthy();
});
test("a cross-revision response cannot appear beneath a valid key", async () => {
  const value = decisionsExample();
  value.items[0].responses[0].evidence.revision++;
  render(
    <DecisionReview {...props} load={async () => ({ ok: true, value })} />,
  );
  await screen.findByRole("alert");
  expect(screen.queryByRole("article")).toBeNull();
});
test("each lifecycle label remains readable with keyboard alone", async () => {
  const value = decisionsExample("lifecycle");
  render(
    <DecisionReview {...props} load={async () => ({ ok: true, value })} />,
  );
  const user = userEvent.setup();
  const buttons = within(
    await screen.findByRole("list", { name: "Decisions" }),
  ).getAllByRole("button");
  for (const [i, label] of [
    "Adopted",
    "Revised",
    "Deferred",
    "Verification reported",
    "Proposal",
  ].entries()) {
    buttons[i].focus();
    await user.keyboard("{Enter}");
    const detail = within(screen.getByRole("article"));
    expect(detail.getByText(label)).toBeTruthy();
    expect(detail.getByText("No observed result")).toBeTruthy();
  }
});

test("duplicate questions have distinct accessible positions", async () => {
  const value = decisionsExample();
  value.items[1].proposal.text = "When?";
  render(
    <DecisionReview {...props} load={async () => ({ ok: true, value })} />,
  );
  const list = await screen.findByRole("list", { name: "Decisions" });
  expect(within(list).getByRole("button", { name: /1.*When\?/ })).toBeTruthy();
  expect(within(list).getByRole("button", { name: /2.*When\?/ })).toBeTruthy();
});

import { Shell } from "../../shell.js";
import { summaryExample } from "../../../qa/summary-example.js";
test("a new workspace never receives the prior review key", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const first = summaryExample("project");
    const next = summaryExample("mixed");
    const review = vi.fn().mockResolvedValue({ ok: false, error: "missing" });
    first.review = async (key) => ({ ok: true, value: { key, items: [] } });
    next.review = review;
    const user = userEvent.setup();
    const view = render(<Shell local={first} explorer={() => first} />);
    await user.click(
      await screen.findByRole("button", { name: /調査|project/ }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Decision Review" }),
    );
    await screen.findByText("No decisions found.");
    view.rerender(<Shell local={next} explorer={() => next} />);
    expect(review).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("heading", { name: "Decision Review" }),
    ).toBeNull();
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

import { exchange } from "../../../qa/exchange-example.js";
import type { LocalClient } from "../../bridge.js";
test("links distinguish the question, each option and the delayed answer", async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<DecisionReview {...props} onEvidence={open} />);
  const detail = within(await screen.findByRole("article"));
  for (const [name, expected] of [
    ["Original proposal", data.items[0].proposal],
    ["Original option 2", data.items[0].options[1]],
    ["Original response 1", data.items[0].responses[0]],
  ] as const) {
    await user.click(detail.getByRole("button", { name }));
    expect(open).toHaveBeenLastCalledWith(expected);
  }
});

test("return to the selected decision and triggering chip from a scoped reply", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const client: LocalClient = { ...exchange(), review: props.load };
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByText("Plan a harbor visit"));
    await user.click(
      await screen.findByRole("button", { name: "Decision Review" }),
    );
    await user.click(
      await within(
        await screen.findByRole("region", { name: "Decision Review" }),
      ).findByRole("button", { name: /Notes\?/ }),
    );
    const chip = screen.getByRole("button", { name: "Original response 1" });
    await user.click(chip);
    await screen.findByRole("button", { name: "Back to decision" });
    expect(document.activeElement?.getAttribute("data-event")).toBe("line9");
    expect(
      screen.queryByRole("button", { name: /Decision Review ·/ }),
    ).toBeNull();
    expect(document.activeElement?.getAttribute("data-item")).toBe("0");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(chip);
    expect(screen.getByRole("article", { name: "Notes?" })).toBeTruthy();
    expect(location.hash).toBe("#explorer");
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});
test("stale evidence explains the failure and restores the originating control", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const value = decisionsExample();
    value.items[0].proposal.evidence.event = "gone";
    const client: LocalClient = {
      ...exchange(),
      review: async () => ({ ok: true, value }),
    };
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByText("Plan a harbor visit"));
    await user.click(
      await screen.findByRole("button", { name: "Decision Review" }),
    );
    const chip = await screen.findByRole("button", {
      name: "Original proposal",
    });
    await user.click(chip);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Original evidence is unavailable",
    );
    await user.click(screen.getByRole("button", { name: "Back to decision" }));
    expect(document.activeElement).toBe(chip);
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

test("selecting another decision cancels an outstanding citation", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const base = exchange();
    let resume = () => {};
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    let checked = false;
    const client: LocalClient = {
      ...base,
      review: props.load,
      detail: async (key) => {
        if (checked) await pending;

        return base.detail(key);
      },
    };
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByText("Plan a harbor visit"));
    await user.click(
      await screen.findByRole("button", { name: "Decision Review" }),
    );
    checked = true;
    await user.click(
      await screen.findByRole("button", { name: "Original proposal" }),
    );
    await user.click(
      await within(
        await screen.findByRole("region", { name: "Decision Review" }),
      ).findByRole("button", { name: /Notes\?/ }),
    );
    await act(async () => resume());
    expect(
      screen.queryByRole("button", { name: "Back to decision" }),
    ).toBeNull();
    expect(screen.getByRole("article", { name: "Notes?" })).toBeTruthy();
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

const suggest = async (
  key: import("@trace-internal/sdk").Key,
  selection?: { decisionIds: string[] },
) => ({
  ok: true as const,
  value: {
    version: 1 as const,
    key,
    scope,
    correctionRevision: 0,
    memo: "",
    items: (selection?.decisionIds ?? []).map((decisionId) => {
      const proposal = data.items.find((d) => d.id === decisionId)?.proposal;
      if (!proposal) throw Error("Unknown topic");
      return {
        decisionId,
        suggestion: "proposal" as const,
        topic: proposal.text,
        question: "Discuss " + proposal.text,
        source: proposal.evidence,
      };
    }),
  },
});
test("keyboard builds an ordered private agenda, visits a source and removes one topic", async () => {
  const user = userEvent.setup(),
    briefing = vi.fn(suggest),
    onEvidence = vi.fn(),
    onAgenda = vi.fn();
  render(
    <DecisionReview {...editable} {...{ briefing, onEvidence, onAgenda }} />,
  );
  const toggle = await screen.findByRole("checkbox", {
    name: "Discuss in 1on1",
  });
  expect((toggle as HTMLInputElement).checked).toBe(false);
  expect(briefing).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /Notes\?/ }));
  const current = screen.getByRole("checkbox");
  current.focus();
  await user.keyboard("[Space]");
  await screen.findByText("Discuss Notes?");
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Go to agenda 1" }),
  );
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(
    screen.getByRole("region", { name: "Private agenda" }),
  );
  await user.click(screen.getByRole("button", { name: /When\?/ }));
  await user.click(screen.getByRole("checkbox"));
  const ids = [data.items[2].id, decisionId];
  await screen.findByText("Discuss When?");
  expect(briefing).toHaveBeenLastCalledWith(data.key, {
    scope,
    correctionRevision: 0,
    decisionIds: ids,
  });
  await user.click(screen.getByRole("button", { name: "Topic source 1" }));
  expect(onEvidence).toHaveBeenCalledWith(data.items[2].proposal);
  await user.click(screen.getByRole("button", { name: "Remove topic 2" }));
  await user.click(await screen.findByRole("button", { name: "Open 1on1" }));
  expect(onAgenda).toHaveBeenCalledWith(
    expect.objectContaining({
      key: data.key,
      items: [expect.objectContaining({ decisionId: ids[0] })],
    }),
  );
  expect(screen.queryByText("Discuss When?")).toBeNull();
});
test("exclusion removes the topic and undo cannot silently reselect it", async () => {
  const user = userEvent.setup();
  const save = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      value: {
        ...overlay,
        revision: 1,
        entries: [{ decisionId, excluded: true }],
      },
    })
    .mockResolvedValueOnce({ ok: true, value: { ...overlay, revision: 2 } });
  render(<DecisionReview {...editable} briefing={suggest} save={save} />);
  await user.click(await screen.findByRole("checkbox"));
  await screen.findByText("Discuss When?");
  await user.click(
    screen.getByRole("button", { name: "Exclude from selection" }),
  );
  expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(
    true,
  );
  expect(screen.queryByText("Discuss When?")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Undo last change" }));
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
    false,
  );
});
test("rejects foreign previews and drops pending topics on session switch", async () => {
  const user = userEvent.setup();
  const key = { ...data.key, id: "second" };
  let release!: () => void;
  const pending = new Promise<void>((r) => {
    release = r;
  });
  const briefing = vi
    .fn(suggest)
    .mockImplementationOnce(async (_, s) => suggest(key, s))
    .mockImplementationOnce(async (k, s) => {
      await pending;
      return suggest(k, s);
    });
  const view = render(<DecisionReview {...editable} briefing={briefing} />);
  await user.click(await screen.findByRole("checkbox"));
  await screen.findByRole("alert");
  expect(screen.queryByText("Discuss When?")).toBeNull();
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("checkbox"));
  view.rerender(
    <DecisionReview
      {...editable}
      sessionKey={key}
      load={async () => ({
        ok: true,
        value: { key, overlay: { ...overlay, key }, items: [] },
      })}
      briefing={briefing}
    />,
  );
  await act(async () => release());
  await screen.findByText("No decisions found.");
  expect(screen.queryByText("Discuss When?")).toBeNull();
});
test("the private 1on1 handoff restores the same selection and trigger on Escape", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const base = exchange();
    const client: LocalClient = {
      ...base,
      review: editable.load,
      briefing: suggest,
    };
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByText("Plan a harbor visit"));
    await user.click(
      await screen.findByRole("button", { name: "Decision Review" }),
    );
    await user.click(await screen.findByRole("checkbox"));
    const trigger = await screen.findByRole("button", { name: "Open 1on1" });
    await user.click(trigger);
    await screen.findByRole("heading", { name: "1on1", level: 1 });
    expect(location.hash).toBe("#explorer");
    await user.keyboard("{Escape}");
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
      true,
    );
    expect(document.activeElement).toBe(trigger);
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

test("only the visible owner can handle Escape during agenda editing", async () => {
  const user = userEvent.setup(),
    back = vi.fn();
  const view = render(<DecisionReview {...editable} suspended back={back} />);
  await screen.findByRole("article");
  await user.keyboard("{Escape}");
  expect(back).not.toHaveBeenCalled();
  view.rerender(<DecisionReview {...editable} back={back} />);
  await user.keyboard("{Escape}");
  expect(back).toHaveBeenCalledOnce();
});

test("open a specific recorded decision inside Detail and restore the turn", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const client: LocalClient = { ...exchange(), review: props.load };
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByText("Plan a harbor visit"));
    const log = await screen.findByRole("list", { name: "Event timeline" });
    const trigger = await within(log).findByRole("button", {
      name: "Decision Review · Notes?",
    });
    await user.click(trigger);
    const panel = await screen.findByRole("article", { name: "Notes?" });
    expect(log.closest("section.session-reading")?.contains(panel)).toBe(true);
    expect(log.closest("[hidden]")).toBeNull();
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Skill Map" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
      "Session Detail",
    );
    expect(within(panel).queryByText("harbor")).toBeNull();
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("article", { name: "Notes?" })).toBeNull();
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

test("closing Detail discards its embedded review before another revision opens", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const original = exchange();
    const load = vi.fn(props.load);
    const local: LocalClient = {
      ...original,
      review: load,
      search: async (query) => {
        const response = await original.search(query);
        if (!response.ok) return response;
        const row = response.value.items[0];
        return {
          ok: true,
          value: {
            ...response.value,
            items: [
              row,
              { ...row, revision: row.revision + 1, label: "Next revision" },
            ],
          },
        };
      },
    };
    const user = userEvent.setup();
    render(<Shell local={local} explorer={() => local} />);
    await user.click(await screen.findByText("Plan a harbor visit"));
    await user.click(
      await screen.findByRole("button", { name: "Decision Review" }),
    );
    await screen.findByRole("article", { name: "When?" });
    await user.click(screen.getByRole("button", { name: "Back to sessions" }));
    await user.click(await screen.findByText("Next revision"));
    await screen.findByRole("alert");
    expect(
      screen.queryByRole("region", { name: "Decision Review" }),
    ).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(await screen.findByRole("button", { name: /Next revision/ })).toBe(
      document.activeElement,
    );
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});
