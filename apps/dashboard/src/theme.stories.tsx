import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";

const meta = {
  title: "Foundations/Theme",
  parameters: { route: "overview", layout: "fullscreen" },
} satisfies Meta;
export default meta;

export const Workspace: StoryObj<typeof meta> = {
  render: () => (
    <section style={{ display: "grid", gap: "var(--card-gap)" }}>
      <h2>時間帯別のアクティビティ · Hourly activity</h2>
      <div
        style={{ display: "flex", flexWrap: "wrap", gap: "var(--card-gap)" }}
      >
        {[
          "page",
          "surface",
          "sidebar",
          "selection",
          "ink",
          "muted",
          "accent",
          "line",
          "chart",
          "focus",
        ].map((token) => (
          <div key={token}>
            <div
              style={{
                height: 48,
                width: 96,
                backgroundColor: `var(--${token})`,
                border: "var(--border)",
              }}
            />
            <code>--{token}</code>
          </div>
        ))}
      </div>
      <div
        style={{
          border: "var(--border)",
          background: "var(--surface)",
          borderRadius: "var(--card-radius)",
          padding: 20,
        }}
      >
        <label>
          セッションを検索 · Search sessions <input type="search" />
        </label>
        <button type="button">検索 · Search</button>
      </div>
    </section>
  ),
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("searchbox");
    field.focus();
    await userEvent.tab();
    const button = within(canvasElement).getByRole("button", {
      name: /Search/,
    });
    await expect(button).toHaveFocus();
    await expect(button).toHaveStyle({ outlineStyle: "solid" });
  },
};
