// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { replayExample } from "../../../qa/replay-example.js";
import { demoDetail, demoSearch } from "../../demo-search.js";
import { SessionExplorer } from "./index.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("keyboard opens and closes a selected session at the same row", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer search={demoSearch} detail={demoDetail} />);
  const result = await screen.findByRole("button", { name: /Sample demo-0/ });
  result.focus();
  await user.keyboard("{Enter}");
  expect(
    await screen.findByRole("list", { name: "Event timeline" }),
  ).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(
    await screen.findByRole("button", { name: /Sample demo-0/ }),
  );
});

test("no matches recover without changing providers behind the user's back", async () => {
  const user = userEvent.setup();
  render(<SessionExplorer search={demoSearch} />);
  await user.type(screen.getByLabelText("Keyword"), "absent");
  expect(await screen.findByText("No matching sessions.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("14 sessions on this page")).toBeTruthy();
});

test("chart drill-down preserves activity days until filters are cleared", async () => {
  const user = userEvent.setup();
  const search = vi.fn().mockResolvedValue({
    ok: true,
    value: { items: [], partial: false, cursor: null },
  });
  const initialFilters = {
    provider: "codex",
    from: "1970-01-02",
    to: "1970-01-02",
    dateMode: "activity",
  } as const;
  render(<SessionExplorer search={search} initialFilters={initialFilters} />);
  await screen.findByText("No matching sessions.");
  expect(search).toHaveBeenCalledWith({ ...initialFilters, limit: 25 });
  expect(
    screen.getByText("Dates match any event in the session."),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(search).toHaveBeenLastCalledWith({ limit: 25 });
  expect(
    screen.queryByText("Dates match any event in the session."),
  ).toBeNull();
});

test("round trips a tool pair without crediting adjacent blocks", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer {...replayExample} />);
  await user.click(await screen.findByRole("button", { name: /shared/ }));
  const button = (name: RegExp) => screen.getByRole("button", { name });
  const selected = () => screen.getByRole("article").textContent;
  await user.click(
    await screen.findByRole("button", { name: /Show activity.*Tool call/ }),
  );
  await user.click(
    await screen.findByRole("button", { name: /2 · Tool call/ }),
  );
  await user.click(screen.getByRole("button", { name: "Technical details" }));
  expect(selected()).toContain("Call ID pair");
  await user.click(button(/Go to result/));
  expect(document.activeElement).toBe(button(/3 · Tool result/));
  expect(selected()).toContain("Line 4 · Block 0 · Call ID pair");
  await user.click(button(/Go to call/));
  expect(document.activeElement).toBe(button(/2 · Tool call/));
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(selected()).toContain("4 · Gap");
  expect(selected()).toContain("Line 4 · Block 1");
  expect(selected()).not.toContain("Call ID");
  await user.keyboard("{ArrowDown}");
  expect(selected()).toContain("5 · unknown");
});

import { LanguagePicker, LocaleProvider } from "../../locale.js";

test("language change keeps a mixed-language query, focus, revision and jump draft", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const search = vi.fn(async () => demoSearch({ limit: 25 }));
  const mixed = "結果へ / Go to result <span>日本語</span>";
  const detailSource: typeof demoDetail = async (key) => {
    const result = await demoDetail(key);
    if (result.ok) {
      const row = result.value.session.events[1];
      if (row.kind === "message") row.text = mixed;
    }
    return result;
  };
  render(
    <LocaleProvider initial="en">
      <LanguagePicker />
      <SessionExplorer search={search} detail={detailSource} />
    </LocaleProvider>,
  );
  const query = screen.getByLabelText("Keyword");
  await user.type(query, "mixed 日本語");
  await user.selectOptions(screen.getByLabelText("Language"), "ja");
  expect(screen.getByDisplayValue("mixed 日本語")).toBe(query);
  await user.click(
    await screen.findByRole("button", { name: /Sample demo-0/ }),
  );
  const jump = await screen.findByLabelText("イベント番号");
  await user.type(jump, "2");
  await user.click(screen.getByRole("button", { name: "移動" }));
  const detail = await screen.findByRole("article", {
    name: "選択したイベント",
  });
  await user.click(screen.getByRole("button", { name: "技術情報" }));
  const evidence = detail.querySelector(".event-content")?.textContent;
  expect(evidence).toBe(mixed);
  expect(detail.querySelector(".event-content span")).toBeNull();
  const picker = screen.getByLabelText("言語");
  await user.selectOptions(picker, "en");
  expect(document.activeElement).toBe(picker);
  expect(screen.getByDisplayValue("2")).toBe(jump);
  expect(screen.getByRole("article", { name: "Selected event" })).toBe(detail);
  expect(detail.querySelector(".event-content")?.textContent).toBe(evidence);
  expect(detail.textContent).toContain("event-2");
});

import { act, fireEvent, within } from "@testing-library/react";
import type { Key, SessionPage } from "@trace-internal/sdk";
import { legacyReplay } from "@trace-internal/sdk";

const directories = [
  { key: "dir_" + "a".repeat(64), label: "study · aaaaaaaa" },
  { key: "dir_" + "b".repeat(64), label: "study · bbbbbbbb" },
  { key: "unknown", label: "Unknown" },
];
async function richPage() {
  const result = await demoSearch({ limit: 2 });
  if (!result.ok) throw Error();
  const items = result.value.items.map((r, i) => ({
    ...r,
    directory: directories[i],
    label: i ? "見直し" : "Study plan",
    labelSource: i ? ("derived" as const) : ("recorded" as const),
    executionCount: i ? null : 0,
  }));
  return {
    ok: true as const,
    value: {
      items,
      directories,
      cursor: null,
      partial: false,
    } satisfies SessionPage,
  };
}
async function evidence(key: Key) {
  const data = await demoDetail(key);
  if (!data.ok) throw Error();
  const log = legacyReplay(data.value.session, data.value.activity);
  log.events[0].kind = "prompt";
  log.events[0].text = key.id + " <img> 参考";
  return { ok: true as const, value: { ...data.value, log } };
}
test("compose once and clear the midnight facet independently", async () => {
  const user = userEvent.setup(),
    search = vi.fn(richPage);
  const base = {
    provider: "codex" as const,
    dateMode: "activity" as const,
    from: "1970-01-01",
    to: "1970-01-02",
    directory: directories[0].key,
  };
  render(
    <SessionExplorer
      facets
      search={search}
      initialFilters={{ ...base, hour: 0 }}
    />,
  );
  await screen.findByText("Study plan");
  expect(search).toHaveBeenCalledWith({
    ...base,
    limit: 25,
    facets: true,
    hour: 0,
  });
  const field = screen.getByLabelText("Keyword");
  fireEvent.compositionStart(field);
  fireEvent.change(field, { target: { value: "わ" } });
  fireEvent.change(field, { target: { value: "和" } });
  expect(search).toHaveBeenCalledTimes(1);
  fireEvent.compositionEnd(field);
  await screen.findByText("Study plan");
  expect(search).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole("button", { name: /Remove.*00:00 UTC/ }));
  expect(search).toHaveBeenLastCalledWith({
    ...base,
    keyword: "和",
    facets: true,
    limit: 25,
  });
  const dir = screen.getByLabelText("Directory");
  await user.selectOptions(dir, "study · bbbbbbbb");
  expect(search).toHaveBeenLastCalledWith(
    expect.objectContaining({ directory: directories[1].key }),
  );
  await user.selectOptions(dir, "Unknown");
  expect(search).toHaveBeenLastCalledWith(
    expect.objectContaining({ directory: "unknown" }),
  );
});
test("focused preview uses exact keys, rejects a late response and returns after jumping", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const detail = vi.fn(async (key: Key) => {
    if (key.id === "demo-0") await pending;
    return evidence(key);
  });
  render(<SessionExplorer facets search={richPage} detail={detail} />);
  await user.hover(await screen.findByText("Study plan"));
  expect(detail).toHaveBeenCalledWith({
    provider: "codex",
    id: "demo-0",
    revision: 1,
  });
  const preview = screen.getByRole("complementary", {
    name: "Session preview",
  });
  const button = screen.getByRole("button", { name: /見直し/ });
  act(() => button.focus());
  await user.keyboard("{ArrowRight}");
  const open = within(preview).getByRole("button", { name: "Open session" });
  expect(document.activeElement).toBe(open);
  await act(async () => release());
  expect(preview.textContent).toContain("demo-1 <img> 参考");
  expect(preview.textContent).not.toContain("demo-0");
  expect(preview.querySelector("img")).toBeNull();
  expect(preview.textContent).toContain("Derived");
  await user.keyboard("{Enter}");
  await user.type(await screen.findByLabelText("Event number"), "3");
  await user.click(screen.getByRole("button", { name: "Jump" }));
  await user.click(screen.getByRole("button", { name: "Technical details" }));
  expect(screen.getByRole("article").textContent).toContain("event-3");
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Open session" }),
  );
  expect(
    screen.getByRole("button", { name: /見直し/ }).getAttribute("aria-pressed"),
  ).toBe("true");
});
test("discard a foreign revision and clear its preview on filter changes", async () => {
  const user = userEvent.setup();
  const detail = async (key: Key) => {
    const data = await evidence(key);
    data.value.log.key.revision++;
    return data;
  };
  render(<SessionExplorer facets search={richPage} detail={detail} />);
  await user.hover(await screen.findByText("Study plan"));
  expect(await screen.findByText("Preview unavailable.")).toBeTruthy();
  expect(screen.queryByText(/<img>/)).toBeNull();
  await user.type(screen.getByLabelText("Keyword"), "z");
  expect(screen.queryByText("Preview unavailable.")).toBeNull();
});
test("an unrelated message cannot substitute for a missing prompt", async () => {
  const user = userEvent.setup();
  const detail = async (key: Key) => {
    const data = await evidence(key);
    data.value.log.events[0].kind = "message";
    return data;
  };
  render(<SessionExplorer facets search={richPage} detail={detail} />);
  await user.hover(await screen.findByText("Study plan"));
  expect(await screen.findByText("No recorded prompt")).toBeTruthy();
  expect(screen.queryByText(/<img>/)).toBeNull();
});
test("preview focus can return directly to the same row across pages", async () => {
  const user = userEvent.setup();
  const search = vi.fn(async ({ cursor }: { cursor?: string }) => {
    const { value } = await richPage();
    return {
      ok: true as const,
      value: {
        ...value,
        items: [value.items[cursor ? 1 : 0]],
        cursor: cursor ? null : "next",
      },
    };
  });
  render(<SessionExplorer facets search={search} detail={evidence} />);
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  const row = await screen.findByRole("button", { name: /見直し/ });
  expect(document.activeElement).toBe(row);
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Open session" }),
  );
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(row);
  await user.click(screen.getByRole("button", { name: "Previous page" }));
  expect(await screen.findByRole("button", { name: /Study plan/ })).toBe(
    document.activeElement,
  );
});

import { summaryExample } from "../../../qa/summary-example.js";

test("ranked commands open a scoped ledger and Escape restores the trigger", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const client = summaryExample("mixed");
  render(<SessionExplorer facets {...client} />);
  await user.click(await screen.findByText("調査"));
  const trigger = await screen.findByRole("button", { name: /^rg 1/ });
  expect(trigger.querySelector("meter")?.value).toBe(1);
  expect(trigger.querySelector("meter")?.max).toBe(2);
  const top = screen.getByRole("button", { name: /^git 2/ });
  expect(top.querySelector("meter")?.value).toBe(2);
  expect(
    screen.getByText(/execution can include several commands/i),
  ).toBeTruthy();
  trigger.focus();
  await user.keyboard("{Enter}");
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("121 ms");
  expect(dialog.textContent).toContain("Exit 1");
  expect(dialog.textContent).not.toContain("120 ms");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  await user.click(screen.getByRole("button", { name: "Usage details" }));
  expect(screen.getByRole("dialog").textContent).toContain("110");
  await user.click(screen.getByRole("button", { name: "Close" }));
  await user.click(screen.getByRole("button", { name: /example-b/ }));
  expect(screen.getByRole("dialog").textContent).toContain("example-a");
  expect(screen.getByRole("dialog").textContent).toContain("Wildcard");
});
test("missing usage and unknown executions never display a fabricated zero", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer facets {...summaryExample("missing")} />);
  await user.click(await screen.findByText("調査"));
  expect(await screen.findByText("Execution data unavailable.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Usage details" })).toBeNull();
});
test("a new workspace cannot reuse a cursor or preview from its predecessor", async () => {
  const user = userEvent.setup();
  const source = async ({ cursor }: { cursor?: string }) => {
    const { value } = await richPage();
    return {
      ok: true as const,
      value: { ...value, cursor: cursor ? null : "old-workspace" },
    };
  };
  const app = render(
    <SessionExplorer facets search={source} detail={evidence} />,
  );
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  await screen.findByRole("button", { name: "Previous page" });
  await screen.findByText(/demo-0 <img>/);
  const next = vi.fn(richPage);
  app.rerender(<SessionExplorer facets search={next} detail={evidence} />);
  await screen.findByText("Study plan");
  expect(next).toHaveBeenCalledExactlyOnceWith({ limit: 25, facets: true });
  expect(screen.queryByText(/demo-0 <img>/)).toBeNull();
});

import { type Detail, SessionDetail } from "../../timeline.js";

test("replacing the active client drops a dialog even with the same revision key", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const key = { id: "project", provider: "codex", revision: 1 } as const;
  const close = vi.fn(),
    user = userEvent.setup();
  const first = summaryExample("mixed");
  const app = render(
    <SessionDetail sessionKey={key} detail={first.detail} close={close} />,
  );
  await user.click(await screen.findByRole("button", { name: /example-b/ }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  app.rerender(
    <SessionDetail
      sessionKey={key}
      detail={() => new Promise(() => {})}
      close={close}
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/example-b/)).toBeNull();
});

test("review entry only opens the active revision after detail resolves", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const key = { provider: "codex", id: "project", revision: 1 } as const;
  const open = vi.fn(),
    user = userEvent.setup();
  const detail = summaryExample("project").detail;
  const view = render(
    <SessionDetail sessionKey={key} detail={detail} close={vi.fn()} />,
  );
  await screen.findByRole("heading", { name: "Common commands" });
  expect(screen.queryByRole("button", { name: "Decision Review" })).toBeNull();
  view.rerender(
    <SessionDetail
      sessionKey={key}
      detail={detail}
      close={vi.fn()}
      onReview={open}
    />,
  );
  const action = await screen.findByRole("button", { name: "Decision Review" });
  action.focus();
  await user.keyboard("{Enter}");
  expect(open).toHaveBeenCalledWith(key);
  view.rerender(
    <SessionDetail
      sessionKey={{ ...key, revision: 2 }}
      detail={() => new Promise(() => {})}
      close={vi.fn()}
      onReview={open}
    />,
  );
  expect(screen.queryByRole("button", { name: "Decision Review" })).toBeNull();
});

import { exchange, harbor } from "../../../qa/exchange-example.js";

test("a partial gap behind leading tool activity still marks an incomplete opening", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const detail: Detail = async (key) => {
    const result = await exchange("missing").detail(key);
    if (result.ok && result.value.log) {
      const { session, log, activity } = result.value;
      const source = { segment: 1, line: 1 };
      for (const row of session.events) row.order++;
      for (const entry of log.events) entry.order++;
      log.events[0].text = "partial";
      session.events[0] = {
        ...session.events[0],
        kind: "gap",
        reason: "partial",
      };
      session.events.unshift({
        id: "setup",
        source,
        order: 0,
        kind: "tool",
        speaker: "tool",
        callId: "setup",
        output: "work",
      });
      activity.events.unshift({ id: "setup", time: 0 });
      log.events.unshift({
        ...log.events[0],
        event: "setup",
        source: { ...source, block: null },
        order: 0,
        time: 0,
        kind: "tool",
        role: "tool",
        text: "",
        confidence: "observed",
      });
    }
    return result;
  };
  render(<SessionDetail sessionKey={harbor} close={vi.fn()} detail={detail} />);
  const list = await screen.findByRole("list", { name: "Event timeline" });
  expect(screen.getAllByText("Start unavailable")).toHaveLength(1);
  expect(
    list.querySelector('[aria-pressed="true"]')?.getAttribute("data-event"),
  ).toBe("line3");
  expect(list.textContent).toContain("Check the dates");
});

test.each([
  "assistant",
  "unknown",
  "developer",
] as const)("a legacy %s opening retains the original speaker", async (speaker) => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const detail: Detail = async (key) => {
    const result = await replayExample.detail(key);
    if (result.ok) {
      delete result.value.log;
      const first = result.value.session.events[0];
      if (first.kind === "message") first.speaker = speaker;
    }
    return result;
  };
  render(<SessionExplorer search={replayExample.search} detail={detail} />);
  await user.click(await screen.findByRole("button", { name: /shared/ }));
  const list = await screen.findByRole("list", { name: "Event timeline" });
  expect(screen.queryAllByText("Start unavailable")).toHaveLength(
    speaker === "developer" ? 0 : 1,
  );
  expect(list.querySelector('[aria-pressed="true"]')?.textContent).toContain(
    speaker,
  );
  expect(list.textContent).not.toContain("Prompt");
});

test("leading gaps share one disclosure before the first available turn", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const client = exchange("missing");
  const detail: typeof client.detail = async (key) => {
    const r = await client.detail(key);
    if (r.ok && r.value.log) {
      const entries = r.value.log.events;
      entries[1] = {
        ...entries[1],
        kind: "gap",
        role: "unknown",
        confidence: "uncertain",
        text: "partial",
      };
      r.value.session.events[1] = {
        ...r.value.session.events[1],
        kind: "gap",
        reason: "partial",
      };
    }
    return r;
  };
  render(<SessionDetail sessionKey={harbor} close={vi.fn()} detail={detail} />);
  const list = await screen.findByRole("list", { name: "Event timeline" });
  expect(screen.getAllByText("Start unavailable")).toHaveLength(1);
  const summary = within(list).getByRole("button", {
    name: /Show activity.*Gap.*2.*Partial/,
    expanded: false,
  });
  expect(list.querySelector('[data-event="line3"]')).toBeNull();
  expect(
    list.querySelector('[aria-pressed="true"]')?.getAttribute("data-event"),
  ).toBe("line5");
  expect(list.textContent).toContain("When?");
  expect(list.textContent).toContain("Ready");
  expect(list.textContent).not.toContain("Checking");
  summary.focus();
  await user.keyboard("{Enter}");
  expect(document.activeElement?.getAttribute("data-event")).toBe("line2");
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement?.getAttribute("data-event")).toBe("line3");
  expect(document.activeElement?.textContent).toContain("Partial");
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement?.textContent).toContain("When?");
});

test("the jump toolbar offers a global disclosure only for multiple activity runs", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const client = exchange("normal");
  const { rerender } = render(
    <SessionDetail
      sessionKey={harbor}
      close={vi.fn()}
      detail={client.detail}
    />,
  );
  await screen.findByRole("list", { name: "Event timeline" });
  expect(
    screen.queryByRole("button", { name: "Show all activity" }),
  ).toBeNull();
  await user.click(
    screen.getByRole("button", { name: /Show activity.*Progress/ }),
  );
  expect(screen.getByText("Checking")).toBeTruthy();
  rerender(
    <SessionDetail
      sessionKey={harbor}
      close={vi.fn()}
      detail={exchange("missing").detail}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: "Show all activity" }),
  );
  expect(screen.getByText("Checking")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Hide all activity" }));
  expect(screen.queryByText("Checking")).toBeNull();
  expect(screen.getByText("When?")).toBeTruthy();
});

test("a session without a v3 log keeps technical output out of the reading column", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const detail: Detail = async (key) => {
    const result = await replayExample.detail(key);
    if (result.ok) delete result.value.log;
    return result;
  };
  render(<SessionExplorer search={replayExample.search} detail={detail} />);
  await user.click(await screen.findByRole("button", { name: /shared/ }));
  const list = await screen.findByRole("list", { name: "Event timeline" });
  const summary = within(list).getByRole("button", {
    name: /Show activity.*Tool call.*Tool result.*Gap/,
  });
  await user.click(summary);
  expect(list.textContent).not.toContain("done");
  await user.click(
    within(list).getByRole("button", { name: /3 · Tool result/ }),
  );
  await user.click(screen.getByRole("button", { name: "Technical details" }));
  expect(screen.getByRole("article").textContent).toContain("done");
});

test("tool JSON is nested behind activity, while conversational JSON stays visible and inert", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const raw = JSON.stringify({ checks: [{ output: "<img>".repeat(300) }] });
  const code = '{"intent":"show <img> as code"}';
  const detail: Detail = async (key) => {
    const result = await replayExample.detail(key);
    if (result.ok && result.value.log) {
      const { session, log } = result.value;
      const resultEvent = session.events[2];
      if (resultEvent.kind === "tool") resultEvent.output = raw;
      log.events[0].text = code;
      log.events[4].text = code;
    }
    return result;
  };
  render(<SessionExplorer search={replayExample.search} detail={detail} />);
  await user.click(await screen.findByRole("button", { name: /shared/ }));
  const list = await screen.findByRole("list", { name: "Event timeline" });
  expect(within(list).getAllByText(code)).toHaveLength(2);
  expect(list.querySelector('[data-event="result"]')).toBeNull();
  await user.click(
    within(list).getByRole("button", {
      name: /Show activity.*Tool call.*Tool result.*Gap/,
    }),
  );
  expect(list.textContent).not.toContain("checks");
  const output = within(list).getByRole("button", { name: /3 · Tool result/ });
  await user.click(output);
  await user.click(screen.getByRole("button", { name: "Technical details" }));
  expect(screen.getByRole("article").textContent).toContain(raw);
  expect(document.querySelector(".timeline img")).toBeNull();
});

test("distinguish goals and choices, preserving delayed replies and repeated options", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer facets {...exchange()} />);
  await user.click(await screen.findByText("Plan a harbor visit"));
  expect(
    await screen.findByRole("heading", {
      name: "Plan a harbor visit",
      level: 2,
    }),
  ).toBeTruthy();
  const list = await screen.findByRole("list", { name: "Event timeline" });
  expect(list.textContent).toContain("context · Goal Prompt");
  expect(list.textContent).toContain("Plan a visit");
  expect(list.textContent).toContain("Ambiguous");
  expect(list.textContent).toContain("Awaiting reply");
  expect(list.textContent).toContain("Free text");
  expect(list.querySelectorAll("[data-chosen=true]")).toHaveLength(1);
  expect(list.querySelector("[data-chosen=true]")?.textContent).toContain(
    "Later",
  );
  expect(list.textContent).not.toContain("Checking");
  await user.click(
    within(list).getByRole("button", {
      name: /(?:Progress ×|Show progress ·) 1$/,
    }),
  );
  expect(list.textContent).toContain("Checking");
  expect(list.textContent?.indexOf("Checking")).toBeLessThan(
    list.textContent?.indexOf("午後") ?? 0,
  );
  await user.click(
    within(list).getAllByRole("button", { name: "Original question" })[0],
  );
  expect(document.activeElement?.getAttribute("data-event")).toBe("line5");
  expect(document.activeElement?.getAttribute("data-item")).toBe("2");
  await user.click(screen.getByRole("button", { name: "Technical details" }));
  const inspector = screen.getByRole("article", { name: "Selected event" });
  expect(within(inspector).getByRole("heading").textContent).toMatch(
    /3 · assistant · Question/i,
  );
  expect(inspector.textContent).toContain("Notes?");
  expect(inspector.textContent).toContain("ask_9");
  await user.click(
    within(inspector).getByRole("button", { name: "Go to result" }),
  );
  expect(document.activeElement?.getAttribute("data-event")).toBe("line6");
  expect(within(inspector).getByRole("heading").textContent).toMatch(
    /Tool result/i,
  );
});
test("keyboard skips a folded run, then restores its disclosure and precise event target", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(
    <SessionDetail
      sessionKey={harbor}
      close={vi.fn()}
      detail={exchange("long").detail}
    />,
  );
  const list = await screen.findByRole("list", { name: "Event timeline" });
  const summary = within(list).getByRole("button", {
    name: /Show (?:activity.*Progress ×|progress ·) 1,001/,
  });
  summary.focus();
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement?.getAttribute("data-event")).toBe("line1009");
  expect(list.querySelector('[data-event="line508"]')).toBeNull();
  await user.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(summary);
  await user.keyboard("{Enter}");
  expect(document.activeElement?.getAttribute("data-event")).toBe("line6");
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement?.textContent).toContain("Checking");
  const hide = within(list).getByRole("button", {
    name: /Hide (?:activity.*Progress ×|progress ·) 1,001/,
  });
  hide.focus();
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(summary);
  await user.type(screen.getByLabelText("Event number"), "505");
  await user.click(screen.getByRole("button", { name: "Jump" }));
  expect(document.activeElement?.getAttribute("data-event")).toBe("line508");
  expect(document.querySelectorAll("[data-event]").length).toBeLessThan(16);
});

test("a scoped jump expands progress and reveals the exact long item inertly", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const onTarget = vi.fn();
  const client = exchange("long");
  const stamps = vi.spyOn(Date.prototype, "toISOString");
  const target = {
    ...harbor,
    version: 3 as const,
    event: "line508",
    item: 0,
    agent: null,
    start: 0,
    end: 4,
    option: null,
  };
  const app = render(
    <SessionDetail
      sessionKey={harbor}
      close={() => {}}
      detail={client.detail}
      target={target}
      onTarget={onTarget}
    />,
  );
  await screen.findByRole("list", { name: "Event timeline" });
  expect(onTarget).toHaveBeenCalledWith(true);
  expect(document.activeElement?.getAttribute("data-event")).toBe("line508");
  expect(document.activeElement?.textContent).toContain("確認".repeat(1));
  expect(document.activeElement?.querySelector("time")?.textContent).toBe(
    new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(5),
  );
  expect(stamps.mock.calls.length).toBeLessThan(100);
  expect(document.querySelector("main img, .timeline img")).toBeNull();
  expect(document.querySelectorAll("[data-event]").length).toBeLessThan(16);
  app.rerender(
    <SessionDetail
      sessionKey={harbor}
      close={() => {}}
      detail={client.detail}
      target={{ ...target, revision: 3 }}
      onTarget={onTarget}
    />,
  );
  expect(onTarget).toHaveBeenLastCalledWith(false);
});

import { replyVisit } from "../../../qa/exchange-example.js";
import { EvidenceContext } from "../../evidence.js";

test.each([
  false,
  true,
])("return from a delayed reply with missing evidence %s", async (missing) => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const back = vi.fn();
    const user = userEvent.setup();
    render(
      <EvidenceContext.Provider value={replyVisit(missing, back)}>
        <SessionExplorer facets {...exchange()} />
      </EvidenceContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: /harbor/ }));
    await screen.findByRole("list", { name: "Event timeline" });
    const origin = screen.getByRole("button", { name: "Back to decision" });
    if (missing) {
      expect(screen.getByRole("alert").textContent).toContain(
        "Original evidence is unavailable",
      );
      expect(document.activeElement).toBe(origin);
    } else {
      expect(document.activeElement?.getAttribute("data-event")).toBe("line9");
      expect(document.activeElement?.getAttribute("data-item")).toBe("0");
      expect(document.activeElement?.textContent).toContain("午後");
      const reply = document.activeElement;
      const toggle = screen.getByRole("button", {
        name: "Technical details",
        expanded: false,
      });
      expect(screen.queryByText(/Segment 2 · Line 9/)).toBeNull();
      toggle.focus();
      await user.keyboard("{Enter}");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(toggle);
      expect(screen.getByText(/Segment 2 · Line 9/)).toBeTruthy();
      expect(
        screen.getByRole("heading", { name: /6 · developer · Reply/i }),
      ).toBeTruthy();
      await user.keyboard(" ");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(toggle);
      expect(reply?.getAttribute("aria-pressed")).toBe("true");
      expect(screen.queryByText(/Segment 2 · Line 9/)).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    }
    origin.focus();
    await user.keyboard("{Enter}");
    expect(back).toHaveBeenCalledTimes(1);
  } finally {
    scroll.mockRestore();
  }
});

test("a partial objective remains a gap and has no jump target", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer facets {...exchange("partialGoal")} />);
  await user.click(await screen.findByText("Plan a harbor visit"));
  expect(
    await screen.findByRole("heading", {
      name: "Plan a harbor visit",
      level: 2,
    }),
  ).toBeTruthy();
  const menu = await screen.findByRole("combobox", {
    name: "Jump to exchange",
  });
  expect(menu.querySelectorAll("option")).toHaveLength(2);
  expect(menu.textContent).toContain("Goal Prompt · Plan a visit");
  const list = await screen.findByRole("list", { name: "Event timeline" });
  expect(list.textContent).toContain("Partial");
  expect(list.textContent).not.toContain("developer");
});

test("route restoration forgets an outdated preview revision", async () => {
  const memory = {
    current: {
      request: { filters: { keyword: "確認" }, pages: [undefined] },
      key: { provider: "codex" as const, id: "project", revision: 99 },
    },
  };
  render(<SessionExplorer facets memory={memory} {...summaryExample()} />);
  await screen.findByText("調査");
  expect(screen.queryByRole("button", { name: "Open session" })).toBeNull();
  expect(memory.current.key).toBeUndefined();
});

import { skillsExample } from "../../../qa/skill-example.js";
import { Shell } from "../../shell.js";

test("a profile survives the exact delayed-reply return and locale switch", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const skills = vi.fn(async () => ({
      ok: true as const,
      value: skillsExample(),
    }));
    const client = { ...exchange(), skills };
    render(<Shell local={client} explorer={() => client} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /harbor/ }));
    await screen.findByRole("list", { name: "Event timeline" });
    expect(skills).not.toHaveBeenCalled();
    const trigger = screen.getByRole("button", { name: "Skill Map" });
    await user.click(trigger);
    const jump = await screen.findByRole("button", {
      name: /Original evidence.*日程の明示/,
    });
    jump.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("button", { name: "Back to Skill Map" });
    expect(document.activeElement?.getAttribute("data-event")).toBe("line9");
    expect(document.activeElement?.getAttribute("data-item")).toBe("0");
    await user.selectOptions(screen.getByLabelText("Language"), "ja");
    await user.click(
      screen.getByRole("button", { name: "スキルマップに戻る" }),
    );
    expect(document.activeElement).toBe(jump);
    expect(screen.getByText("Planning · 計画")).toBeTruthy();
    expect(skills).toHaveBeenCalledExactlyOnceWith(harbor);
    expect(location.hash).toBe("#explorer");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(trigger);
  } finally {
    location.hash = previous;
    localStorage.clear();
  }
});

import { ExportContext } from "../../export-context.js";

test("the single Export action passes only the current session key", async () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const open = vi.fn(),
      user = userEvent.setup();
    render(
      <ExportContext.Provider value={open}>
        <SessionExplorer {...replayExample} />
      </ExportContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: /shared/ }));
    const trigger = await screen.findByRole("button", { name: "Export" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalledWith({
      provider: "claude",
      id: "shared",
      revision: 5,
    });
  } finally {
    scroll.mockRestore();
  }
});

test("partial paging separates indexed, readable, matched and displayed counts", async () => {
  const search = async () => ({
    ok: true as const,
    value: {
      partial: true,
      coverage: {
        version: 1 as const,
        indexed: 53,
        available: 52,
        unavailable: 1,
        matched: 27,
        partial: 0,
      },
      items: [
        {
          id: "demo",
          revision: 1,
          provider: "codex" as const,
          count: 1,
          startedAt: 0,
          lastActivity: 0,
        },
      ],
      cursor: null,
    },
  });
  render(<SessionExplorer search={search} facets />);
  await screen.findByText(/Untitled session/);
  expect(screen.queryByText("demo")).toBeNull();
  expect(
    screen.getByText("Indexed 53 · Readable 52 · Matches 27 · On this page 1"),
  ).toBeTruthy();
});

test("Detail owns the localized heading and counts shell runs once", async () => {
  const previous = location.hash;
  location.hash = "#explorer";
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const client = summaryExample("mixed");
    render(<Shell local={client} explorer={() => client} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /調査/ }));
    await screen.findByRole("button", { name: /^git 2/ });
    const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
    expect(heading()).toBe("Session Detail");
    expect(screen.getByText("Shell executions · 2")).toBeTruthy();
    expect(screen.queryByText(/Revision 1/)).toBeNull();
    await user.click(screen.getByRole("button", { name: /example-b/ }));
    expect(screen.getByRole("dialog").textContent).toContain("Revision 1");
    await user.keyboard("{Escape}");
    await user.selectOptions(screen.getByLabelText("Language"), "ja");
    expect(heading()).toBe("セッション詳細");
    await user.keyboard("{Escape}");
    expect(heading()).toBe("セッション一覧");
    expect(document.activeElement?.textContent).toContain("調査");
  } finally {
    location.hash = previous;
    localStorage.clear();
  }
});

test("opening a pending preview shares one read and returning revalidates", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  const detail = vi.fn(async (key: Key) => {
    await pending;
    return evidence(key);
  });
  render(<SessionExplorer facets search={richPage} detail={detail} />);
  const row = await screen.findByText("Study plan");
  await user.hover(row);
  await user.click(row);
  expect(detail).toHaveBeenCalledTimes(1);
  release();
  await screen.findByRole("list", { name: "Event timeline" });
  await user.keyboard("{Escape}");
  await screen.findByText(/demo-0 <img> 参考/);
  expect(detail).toHaveBeenCalledTimes(2);
});

test("token intervals reveal folded off-window events and dismiss without closing Detail", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup(),
    close = vi.fn();
  const client = exchange("long");
  const detail: typeof client.detail = async (key) => {
    const r = await client.detail(key);
    if (r.ok && r.value.log)
      r.value.log.usage = {
        coverage: "partial",
        input: null,
        cachedInput: null,
        output: 19,
        total: null,
        models: [],
        samples: [
          { event: "line3", time: null, output: 0 },
          { event: "line509", target: "line508", time: 5, output: 19 },
        ],
        bins: [
          { start: 0, end: 1, output: 0 },
          { start: 1, end: 2, output: 19 },
        ],
      };
    return r;
  };
  const app = render(
    <SessionDetail sessionKey={harbor} detail={detail} close={close} />,
  );
  const first = await screen.findByRole("button", {
    name: /Measurements 1 · Output tokens 0/,
  });
  await user.hover(first);
  expect(screen.getByRole("tooltip").textContent).toContain("Partial coverage");
  await user.keyboard("{Escape}");
  expect(close).not.toHaveBeenCalled();
  expect(screen.queryByRole("tooltip")).toBeNull();
  await user.unhover(first);
  first.focus();
  const second = screen.getByRole("button", {
    name: /Measurements 2 · Output tokens 19/,
  });
  await user.hover(second);
  await user.unhover(second);
  expect(screen.getByRole("tooltip").textContent).toContain("Output tokens 0");
  await user.keyboard("{Escape}");
  await user.hover(second);
  await user.unhover(second);
  expect(screen.queryByRole("tooltip")).toBeNull();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tooltip").textContent).toContain("Output tokens 19");
  expect(document.querySelector('[data-event="line508"]')).toBeNull();
  await user.keyboard("{Escape}");
  expect(close).not.toHaveBeenCalled();
  expect(screen.queryByRole("tooltip")).toBeNull();
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledTimes(1);
  await user.keyboard("{Enter}");
  expect(document.activeElement?.getAttribute("data-event")).toBe("line508");
  expect(document.activeElement?.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelectorAll("[data-event]").length).toBeLessThan(16);
  app.rerender(
    <SessionDetail
      sessionKey={{ ...harbor, revision: 3 }}
      detail={detail}
      close={close}
    />,
  );
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(screen.queryByRole("button", { name: /Measurements 2/ })).toBeNull();
});

test("touch previews before jumping and an unmapped interval stays inspectable", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const client = exchange();
  const detail: typeof client.detail = async (key) => {
    const result = await client.detail(key);
    if (result.ok && result.value.log)
      result.value.log.usage = {
        coverage: "partial",
        input: null,
        cachedInput: null,
        output: 15,
        total: null,
        models: [],
        samples: [
          { event: "line6", time: 4, output: 4 },
          { event: "line9", target: "line8", time: 5, output: 11 },
        ],
        bins: [
          { start: 0, end: 1, output: 4 },
          { start: 1, end: 2, output: 11 },
        ],
      };
    return result;
  };
  render(
    <SessionDetail sessionKey={harbor} close={() => {}} detail={detail} />,
  );
  const unavailable = await screen.findByRole("button", {
    name: /Measurements 1 .*No matching event/,
  });
  expect(unavailable.getAttribute("aria-disabled")).toBe("true");
  await user.click(unavailable);
  expect(screen.getByRole("tooltip").textContent).toContain("Output tokens 4");
  const next = screen.getByRole("button", {
    name: /Measurements 2 · Output tokens 11/,
  });
  await user.pointer([{ keys: "[TouchA]", target: next }]);
  expect(screen.getByRole("tooltip").textContent).toContain("Output tokens 11");
  expect(next.getAttribute("aria-pressed")).toBe("false");
  await user.pointer([{ keys: "[TouchA]", target: next }]);
  expect(next.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement?.getAttribute("data-event")).toBeTruthy();
});

test("mixed and conflicting intervals retain counts without picking the first match", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const client = exchange("long");
  const detail: typeof client.detail = async (key) => {
    const result = await client.detail(key);
    if (result.ok && result.value.log)
      result.value.log.usage = {
        coverage: "partial",
        input: null,
        cachedInput: null,
        total: null,
        output: 10,
        models: [],
        samples: [
          { event: "line9", target: "line8", time: null, output: 1 },
          { event: "line11", time: null, output: 2 },
          { event: "line13", target: "line12", time: null, output: 3 },
          { event: "line15", target: "line14", time: null, output: 4 },
        ],
        bins: [
          { start: 0, end: 2, output: 3 },
          { start: 2, end: 4, output: 7 },
        ],
      };
    return result;
  };
  render(
    <SessionDetail sessionKey={harbor} close={() => {}} detail={detail} />,
  );
  for (const count of [3, 7]) {
    const button = await screen.findByRole("button", {
      name: new RegExp("Output tokens " + count),
    });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button);
    expect(screen.getByRole("tooltip").textContent).toContain(
      "No matching event",
    );
  }
});

test.each([
  0, 3, 4, 5, 6, 15,
])("shows three ranked rows and preserves history for %i commands", async (size) => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const names = "git awk cat cd cp curl deno echo find grep head jq ls node sed"
    .split(" ")
    .slice(0, size);
  render(<SessionExplorer facets {...summaryExample("mixed", names)} />);
  await user.click(await screen.findByText("調査"));
  await screen.findByRole("heading", { name: "Common commands" });
  const ranks = () => screen.queryAllByRole("meter", { hidden: true });
  expect(ranks()).toHaveLength(Math.min(3, size));
  const toggle = screen.queryByRole("button", { name: "Show all" });
  if (size <= 3) {
    expect(toggle).toBeNull();
    if (!size)
      expect(screen.getByText("No completed executions.")).toBeTruthy();
    return;
  }
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  toggle?.focus();
  await user.keyboard("{Enter}");
  expect(ranks()).toHaveLength(size);
  const less = screen.getByRole("button", { name: "Show less" });
  expect(document.activeElement).toBe(less);
  expect(less.getAttribute("aria-expanded")).toBe("true");
  const last = screen.getByRole("button", { name: names[size - 1] + " 1" });
  await user.click(last);
  expect(
    (
      screen.getByRole("combobox", {
        name: "Common commands",
      }) as HTMLSelectElement
    ).value,
  ).toBe(names[size - 1]);
  expect(screen.getByRole("dialog").textContent).not.toContain("121 ms");
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(last);
  await user.click(less);
  expect(ranks()).toHaveLength(3);
  expect(document.activeElement).toBe(toggle);
  await user.click(less);
  await user.click(screen.getByRole("button", { name: "Back to sessions" }));
  await user.click(await screen.findByRole("button", { name: /調査/ }));
  await screen.findByRole("button", { name: "Show all" });
  expect(ranks()).toHaveLength(3);
});

test("Quick look prioritizes the prompt and labels missing choice evidence", async () => {
  const user = userEvent.setup();
  render(<SessionExplorer facets search={richPage} detail={evidence} />);
  await user.hover(await screen.findByText("Study plan"));
  const pane = screen.getByRole("complementary");
  const prompt = await within(pane).findByText("demo-0 <img> 参考");
  expect(within(pane).getByText("No verified choice")).toBeTruthy();
  expect(
    prompt.compareDocumentPosition(pane.querySelector("dl")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test("Quick look pairs only the observed matching answer with its own question", async () => {
  const user = userEvent.setup();
  render(<SessionExplorer facets {...exchange()} />);
  await user.hover(await screen.findByRole("button", { name: /harbor/ }));
  const pane = within(screen.getByRole("complementary"));
  expect(await pane.findByText("Later")).toBeTruthy();
  expect(pane.getByText("When?")).toBeTruthy();
  expect(pane.getByText("Soon")).toBeTruthy();
  expect(pane.getByText("Later").closest("li")?.textContent).toContain("✓");
  expect(pane.queryByText("Desk")).toBeNull();
});

test("Quick look labels a goal without treating it as a user prompt", async () => {
  const user = userEvent.setup();
  render(<SessionExplorer facets {...exchange("goal")} />);
  await user.hover(await screen.findByRole("button", { name: /harbor/ }));
  const pane = within(screen.getByRole("complementary"));
  expect(await pane.findByText("Plan a visit")).toBeTruthy();
  expect(pane.getByRole("heading", { name: "Goal Prompt" })).toBeTruthy();
  expect(pane.queryByRole("heading", { name: "Prompt" })).toBeNull();
});

test.each([
  "PIN1234",
  "project",
])("opening a protected directory keeps its key but hides its name %s", async (label) => {
  const previous = location.hash;
  location.hash = "#explorer";
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const fixture = summaryExample("project");
  const calls: string[] = [];
  const client: import("../../bridge.js").LocalClient = {
    ...fixture,
    search: async (q) => {
      if (q.directory) calls.push(q.directory);
      const result = await fixture.search(q);
      if (!result.ok) return result;
      return {
        ok: true,
        value: {
          ...result.value,
          directories: result.value.directories?.map((d) => ({ ...d, label })),
          items: result.value.items.map((r) => ({
            ...r,
            directory: r.directory && { ...r.directory, label },
          })),
        },
      };
    },
    detail: async (key) => {
      const r = await fixture.detail(key);
      if (!r.ok || !r.value.log?.directory) return r;
      return {
        ok: true,
        value: {
          ...r.value,
          log: {
            ...r.value.log,
            directory: { ...r.value.log.directory, label },
          },
        },
      };
    },
  };
  const user = userEvent.setup();
  try {
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByText("調査"));
    const navigation = await screen.findByRole("button", {
      name: /No directory information/,
    });
    expect(document.body.textContent).not.toContain(label);
    await user.click(navigation);
    await screen.findByRole("button", {
      name: /Remove.*No directory information/,
    });
    expect(document.body.textContent).not.toContain(label);
    expect(calls[0]).toMatch(/^dir_[a-f0-9]{64}$/);
    cleanup();
    const source = { provider: "codex", id: "project", revision: 1 } as const;
    render(
      <SessionDetail
        sessionKey={source}
        detail={client.detail}
        close={vi.fn()}
      />,
    );
    await screen.findByRole("heading", { name: "Common commands" });
    expect(document.body.textContent).not.toContain(label);
  } finally {
    location.hash = previous;
  }
});
