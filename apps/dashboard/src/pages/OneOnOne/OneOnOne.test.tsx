// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { decisionsExample } from "../../../qa/decision-example.js";
import { OneOnOne } from "./index.js";
afterEach(cleanup);
const { key, items } = decisionsExample();
const draft = {
  version: 1 as const,
  key,
  scope: "a".repeat(64),
  correctionRevision: 0,
  memo: "PRIVATE_MEMO",
  items: [2, 0].map((i) => ({
    decisionId: items[i].id,
    suggestion: items[i].state,
    source: items[i].proposal.evidence,
    topic: "Topic " + i,
    question: "Question " + i,
  })),
};
test("shows only ordered suggestions and returns to the selected decision with a keyboard", async () => {
  const back = vi.fn(),
    user = userEvent.setup();
  render(<OneOnOne draft={draft} back={back} />);
  expect(screen.getByText(/harbor/)).toBeTruthy();
  expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
    "Topic 2",
    "Topic 0",
  ]);
  expect(screen.queryByText("PRIVATE_MEMO")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  screen.getByRole("button", { name: /Back to decision/ }).focus();
  await user.keyboard("{Enter}");
  expect(back).toHaveBeenCalledOnce();
});

import type { Key, BriefingState } from "@trace-internal/sdk";
import { LocaleProvider, LanguagePicker } from "../../locale.js";
const other = { ...key, id: "inlet" };
const empty = (key: Key): BriefingState => ({
  draft: { ...draft, key, memo: "", items: [] },
  saved: false,
  generation: 0,
  needsReview: false,
  blocked: [],
  approvalKey: null,
});
const ok = <T,>(value: T) => ({ ok: true as const, value });
const search = async () =>
  ok({
    items: [key, other].map((k) => ({
      ...k,
      count: 1,
      startedAt: null,
      lastActivity: null,
    })),
    cursor: null,
    partial: false,
  });
function client() {
  const readBriefing = vi.fn(async (k: Key) => ok(empty(k)));
  const editBriefing = vi.fn();
  return { search, readBriefing, editBriefing };
}
test("notes-only save is explicit and scoped, language changes preserve text, switching cannot silently discard", async () => {
  const local = client(),
    user = userEvent.setup();
  const memo = "  確認のメモ  ";
  local.editBriefing.mockResolvedValueOnce(
    ok({
      ...empty(key),
      generation: 1,
      saved: true,
      draft: { ...empty(key).draft, memo },
    }),
  );
  render(
    <LocaleProvider initial="en">
      <OneOnOne client={local} />
      <LanguagePicker />
    </LocaleProvider>,
  );
  const select = await screen.findByRole("combobox", { name: "Session" });
  const first = await screen.findByRole("option", { name: /harbor/ });
  expect(local.readBriefing).not.toHaveBeenCalled();
  await user.selectOptions(select, first);
  const field = await screen.findByRole("textbox", { name: "Private memo" });
  await user.type(field, memo);
  expect(local.editBriefing).not.toHaveBeenCalled();
  const picker = screen.getByRole("combobox", { name: "Language" });
  await user.selectOptions(picker, "ja");
  expect((field as HTMLTextAreaElement).value).toBe(memo);
  await user.selectOptions(picker, "en");
  const second = screen.getByRole("option", { name: /inlet/ });
  await user.selectOptions(select, second);
  expect((field as HTMLTextAreaElement).value).toBe(memo);
  expect(local.readBriefing).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Save private memo" }));
  expect(local.editBriefing).toHaveBeenCalledWith(key, {
    op: "save",
    scope: draft.scope,
    correctionRevision: 0,
    generation: 0,
    memo,
    items: [],
  });
  await screen.findByText("Saved locally");
  await user.selectOptions(select, second);
  const next = await screen.findByRole("textbox", { name: "Private memo" });
  expect((next as HTMLTextAreaElement).value).toBe("");
  expect(local.readBriefing).toHaveBeenLastCalledWith(other);
  expect(screen.queryByRole("button", { name: /Share/ })).toBeNull();
});
test("reorders and rewrites only explicit topics, handles conflict without losing edits", async () => {
  const local = client(),
    user = userEvent.setup();
  local.editBriefing.mockResolvedValueOnce({ ok: false, error: "conflict" });
  render(
    <OneOnOne client={local} draft={{ ...draft, memo: "" }} back={vi.fn()} />,
  );
  const field = await screen.findByRole("textbox", { name: "Question 2" });
  await user.clear(field);
  await user.type(field, "Why this route?");
  await user.click(screen.getByRole("button", { name: "Move topic 2 up" }));
  await user.click(screen.getByRole("button", { name: "Save private agenda" }));
  expect(local.editBriefing).toHaveBeenCalledWith(
    key,
    expect.objectContaining({
      items: [
        {
          decisionId: items[0].id,
          topic: "Topic 0",
          question: "Why this route?",
        },
        { decisionId: items[2].id, topic: "Topic 2", question: "Question 2" },
      ],
    }),
  );
  expect((await screen.findByRole("alert")).textContent).toMatch(/changed/);
  expect(screen.getByDisplayValue("Why this route?")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Discard edits" }));
  expect(screen.queryByDisplayValue("Why this route?")).toBeNull();
  expect(local.editBriefing).toHaveBeenCalledTimes(1);
});
test("rejects stale handoffs and foreign saved memos before displaying any text", async () => {
  for (const current of [
    { ...empty(key), draft: { ...empty(key).draft, correctionRevision: 1 } },
    { ...empty(other), draft: { ...draft, key: other } },
  ]) {
    const local = client();
    local.readBriefing.mockResolvedValueOnce(ok(current));
    const view = render(
      <OneOnOne client={local} draft={{ ...draft, memo: "" }} back={vi.fn()} />,
    );
    await screen.findByRole("alert");
    expect(screen.queryByDisplayValue("Topic 2")).toBeNull();
    expect(screen.queryByDisplayValue("PRIVATE_MEMO")).toBeNull();
    expect(local.editBriefing).not.toHaveBeenCalled();
    view.unmount();
  }
});
test("blocked sources require removal and explicit review, saved text survives until discarded", async () => {
  const local = client(),
    user = userEvent.setup();
  local.readBriefing.mockResolvedValueOnce(
    ok({
      ...empty(key),
      draft,
      saved: true,
      generation: 3,
      needsReview: true,
      blocked: [items[2].id],
    }),
  );
  render(<OneOnOne client={local} />);
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Session" }),
    await screen.findByRole("option", { name: /harbor/ }),
  );
  await screen.findByDisplayValue("PRIVATE_MEMO");
  expect(
    (
      screen.getByRole("button", {
        name: "Save private agenda",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await user.click(screen.getByRole("button", { name: "Remove topic 1" }));
  await user.click(screen.getByRole("button", { name: "Remove topic 1" }));
  expect(screen.queryByDisplayValue("Topic 0")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Save private memo" }),
  ).toBeTruthy();
  expect(local.editBriefing).not.toHaveBeenCalled();
});

import { Shell, route } from "../../shell.js";
import { exchange } from "../../../qa/exchange-example.js";
test("dedicated local destination guards a memo before navigating away", async () => {
  const prior = location.hash;
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    location.hash = "#oneOnOne";
    const user = userEvent.setup();
    const local = { ...exchange(), ...client() };
    render(<Shell local={local} explorer={() => local} />);
    expect(route(location.hash)).toBe("oneOnOne");
    expect(
      screen.getByRole("link", { name: "1on1" }).getAttribute("aria-current"),
    ).toBe("page");
    await user.selectOptions(
      await screen.findByRole("combobox", { name: "Session" }),
      await screen.findByRole("option", { name: /harbor/ }),
    );
    await user.type(await screen.findByLabelText("Private memo"), "unsaved");
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByDisplayValue("unsaved")).toBeTruthy();
    expect(location.hash).toBe("#oneOnOne");
  } finally {
    confirm.mockRestore();
    location.hash = prior;
  }
});

test("reloading a newer generation cannot inherit deletion confirmation", async () => {
  const local = client(),
    user = userEvent.setup();
  const saved = (generation: number, memo: string) =>
    ok({
      ...empty(key),
      generation,
      saved: true,
      draft: { ...empty(key).draft, memo },
    });
  local.readBriefing
    .mockResolvedValueOnce(saved(1, "First"))
    .mockResolvedValueOnce(saved(2, "Changed elsewhere"));
  render(<OneOnOne client={local} />);
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Session" }),
    await screen.findByRole("option", { name: /harbor/ }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Delete saved draft" }),
  );
  await user.type(screen.getByLabelText("Private memo"), " edit");
  await user.click(screen.getByRole("button", { name: "Discard edits" }));
  await screen.findByDisplayValue("Changed elsewhere");
  expect(screen.queryByRole("button", { name: "Confirm deletion" })).toBeNull();
  expect(local.editBriefing).not.toHaveBeenCalled();
});
