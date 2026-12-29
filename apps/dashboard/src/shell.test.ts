import { expect, test } from "vitest";
import { route } from "./shell.js";

test("empty and overview hashes open the overview", () => {
  for (const hash of ["", "#", "#overview"])
    expect(route(hash)).toBe("overview");
});
test("only the sample route can mount private content", () => {
  expect(route("#session")).toBe("session");
  for (const hash of ["#session/old", "#export", "#session?provider=bad"])
    expect(route(hash)).toBe("missing");
});
