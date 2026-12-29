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
