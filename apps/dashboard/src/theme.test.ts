import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { preference } from "./theme.js";

test("system follows the OS until a valid preference is stored", () => {
  expect(preference(null)).toBe("system");
  expect(preference("auto")).toBe("system");
  expect(preference("light")).toBe("light");
  expect(preference("dark")).toBe("dark");
});

function luminance(hex: string) {
  const [r, g, b] = (hex.match(/../g) ?? []).map((pair) => {
    const v = Number.parseInt(pair, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
test.each(["light", "dark"])("%s labels and focus contrast", (theme) => {
  const css = readFileSync("apps/dashboard/src/theme.css", "utf8");
  const tokens = Object.fromEntries(
    [...css.matchAll(/--([\w-]+):\s*light-dark\(#(\w{6}),\s*#(\w{6})\)/g)].map(
      (m) => [m[1], m[theme === "light" ? 2 : 3]],
    ),
  );
  const shell = readFileSync("apps/dashboard/src/shell.css", "utf8");
  const current = shell.match(
    /\.workspace-shell \.mast \[aria-current\]\s*\{[^}]*?color: var\(--([\w-]+)\)/s,
  );
  const selected = luminance(tokens[current?.[1] ?? ""] ?? "");
  const selection = luminance(tokens.selection);
  expect(
    (Math.max(selection, selected) + 0.05) /
      (Math.min(selection, selected) + 0.05),
  ).toBeGreaterThanOrEqual(4.5);
  const row = tokens.surface.replace(
    /../g,
    (channel: string, offset: number) => {
      const accent = parseInt(tokens.accent.slice(offset, offset + 2), 16);
      return Math.round(parseInt(channel, 16) * 0.92 + accent * 0.08)
        .toString(16)
        .padStart(2, "0");
    },
  );
  for (const bg of ["page", "surface", "selection", "row"]) {
    for (const fg of ["ink", "muted", "accent", "focus", "chart"]) {
      const a = luminance(bg === "row" ? row : tokens[bg]),
        b = luminance(tokens[fg]);
      expect
        .soft(
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          `${fg} on ${bg}`,
        )
        .toBeGreaterThanOrEqual(["focus", "chart"].includes(fg) ? 3 : 4.5);
    }
  }
});

test("light workspace surfaces and type remain independent of root zoom preferences", () => {
  const css = readFileSync("apps/dashboard/src/theme.css", "utf8");
  expect(css).toContain("--sidebar: light-dark(#f6f8f9,");
  expect(css).toContain("--selection: light-dark(#e4f6f0,");
  expect(css).toMatch(/body\s*\{\s*font-size: 14px;/);
  expect(css).toContain("font-weight: 620;");
});
