import { expect, test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Activity, summarize } from "./activity.js";

const sample = {
  key: { id: "a", provider: "codex" as const, revision: 1 },
  events: [{ time: 0 }, { time: null }, { time: 86400000 }],
};
test("count a repeated identity once, preserving UTC and unknown dates", () => {
  expect(summarize([sample, structuredClone(sample)])).toEqual({
    sessions: 1,
    unknown: 1,
    days: [
      ["1970-01-01", 1],
      ["1970-01-02", 1],
    ],
  });
});
test("zero and undated observations stay distinct", () => {
  const empty = renderToStaticMarkup(createElement(Activity, { samples: [] }));
  expect(empty).toContain("No activity");
  const label = "試験".repeat(50) + "Long sample".repeat(20);
  const html = renderToStaticMarkup(
    createElement(Activity, {
      samples: [{ ...sample, events: [{ time: null }] }],
      label,
    }),
  );
  expect(html).toContain(label);
  expect(html).toContain("Unknown date");
  expect(html).toContain("Unknown usage");
  expect(html).not.toContain("NaN");
});
test("provide an accessible daily breakdown including zero days", () => {
  const html = renderToStaticMarkup(
    createElement(Activity, {
      samples: [{ ...sample, events: [{ time: 0 }, { time: 172800000 }] }],
    }),
  );
  expect(html).toContain("1970-01-02 UTC, 0 events");
  expect(html).toContain("<table");
  expect(html).toContain("Synthetic");
});

const older = {
  key: sample.key,
  events: Array.from({ length: 10 }, () => ({ time: 0 })),
};
const latest = {
  key: { ...sample.key, revision: 2 },
  events: Array.from({ length: 30 }, (_, i) => ({
    time: i < 12 ? 86400000 : 172800000,
  })),
};

test.each([
  [older, latest],
  [latest, older],
])("render only the greatest revision in either order", (first, second) => {
  const samples = [first, second, structuredClone(latest)];
  expect(summarize(samples)).toEqual({
    sessions: 1,
    unknown: 0,
    days: [
      ["1970-01-02", 12],
      ["1970-01-03", 18],
    ],
  });
  const html = renderToStaticMarkup(createElement(Activity, { samples }));
  expect(html).toContain("Sessions</dt><dd>1</dd>");
  expect(html).toContain("Dated events</dt><dd>30</dd>");
  expect(html).toContain("Unknown date</dt><dd>0</dd>");
  expect(html).not.toContain("1970-01-01");
  for (const [date, count] of summarize(samples).days) {
    expect(html).toContain(`${date} UTC, ${count} events`);
    expect(html).toContain(`<th scope="row">${date}</th><td>${count}</td>`);
  }
});

test("newer observations replace removed and undated events", () => {
  for (const events of [[], [{ time: null }], [{ time: 0 }]]) {
    const replacement = { key: latest.key, events };
    expect(summarize([older, replacement])).toEqual({
      sessions: 1,
      unknown: events[0]?.time === null ? 1 : 0,
      days: events[0]?.time === 0 ? [["1970-01-01", 1]] : [],
    });
  }
});

test("reject only conflicts at the winning revision", () => {
  const conflict = { ...sample, events: [...sample.events].reverse() };
  for (const pair of [
    [sample, conflict],
    [conflict, sample],
    [sample, older],
  ]) {
    expect(() => summarize(pair)).toThrow("Conflicting activity");
    expect(summarize([...pair, latest])).toEqual(summarize([latest]));
  }
});

test("providers with the same session ID are independent", () => {
  expect(
    summarize([
      older,
      { ...latest, key: { ...latest.key, provider: "claude" } },
    ]),
  ).toEqual({
    sessions: 2,
    unknown: 0,
    days: [
      ["1970-01-01", 10],
      ["1970-01-02", 12],
      ["1970-01-03", 18],
    ],
  });
});
