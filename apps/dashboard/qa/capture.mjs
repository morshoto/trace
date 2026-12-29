import assert from "node:assert/strict";

// Read only visible metadata. Do not consult the client, fixture or SDK.
export async function capture(page, provider, scenario) {
  await page.getByRole("link", { name: "Session sample", exact: true }).click();
  await page.getByLabel("Provider").selectOption(provider);
  await page.getByLabel("Test scenario").selectOption(scenario);
  const panel = page.getByRole("article");
  await panel.waitFor();
  assert.ok(!/SENTINEL|rationale|receipt/.test(await page.content()));
  const fields = await panel
    .locator("dl > div")
    .evaluateAll((items) =>
      Object.fromEntries(
        items.map((item) => [
          item.querySelector("dt").innerText,
          item.querySelector("dd").innerText,
        ]),
      ),
    );
  const id = await panel.getByRole("heading", { level: 2 }).innerText();
  const rows = await panel
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((item) => [...item.children].map((cell) => cell.innerText)),
    );
  const events = rows.map(([id, speaker, utc]) => {
    if (utc === "Unknown date") return { id, speaker, time: null };
    const time = Date.parse(utc);
    assert.equal(new Date(time).toISOString(), utc);
    return { id, speaker, time };
  });
  assert.ok(
    await panel
      .locator("h2,dt,dd,li > *")
      .evaluateAll((nodes) =>
        nodes.every((node) =>
          node.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }),
        ),
      ),
  );
  return {
    provider: fields.Provider,
    id,
    revision: Number(fields.Revision),
    events,
    capability: { tier: fields.Eligibility, reason: fields.Reason },
  };
}
