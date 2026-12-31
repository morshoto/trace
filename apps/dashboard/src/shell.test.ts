import { expect, test } from "vitest";
import { route } from "./shell.js";

test("empty and overview hashes open the overview", () => {
  for (const hash of ["", "#", "#overview"])
    expect(route(hash)).toBe("overview");
});
test("only the sample route can mount private content", () => {
  expect(route("#session")).toBe("session");
  for (const hash of [
    "#codex",
    "#settings/credentials",
    "#skills?evaluator=codex",
    "#session/old",
    "#export",
    "#session?provider=bad",
  ])
    expect(route(hash)).toBe("missing");
});

test("route registry resolves every page barrel, including fallback", async () => {
  const { pages } = await import("./pages/index.js");
  expect(Object.keys(pages).sort()).toEqual([
    "explorer",
    "growth",
    "missing",
    "oneOnOne",
    "overview",
    "presentation",
    "review",
    "session",
    "skills",
    "studio",
  ]);
  for (const [hash, name] of [
    ["#overview", "Overview"],
    ["#explorer", "SessionExplorer"],
    ["#growth", "Growth"],
    ["#session", "SessionSample"],
    ["#other", "NotFound"],
  ]) {
    expect(pages[route(hash)].name).toBe(name);
  }
});
