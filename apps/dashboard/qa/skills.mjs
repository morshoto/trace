import assert from "node:assert/strict";
import { readFileSync, renameSync } from "node:fs";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";
import { skillsExample } from "./skill-example.ts";

for (const route of ["explorer", "overview"])
  test(
    route + " restores the active skill axis after an exact exchange visit",
    async (t) => {
      const { page, file } = await decisionFixture(t);
      const original = readFileSync(file);
      await page.setViewportSize({ width: 360, height: 800 });
      await page.locator('nav a[href="#' + route + '"]').click();
      await page.getByRole("button", { name: /harbor/ }).click();
      const trigger = page.getByRole("button", {
        name: "Skill Map",
        exact: true,
      });
      await trigger.click();
      await page
        .getByText("No session evaluation has been recorded.", { exact: true })
        .waitFor();
      assert.equal(await page.locator("main h1").innerText(), "Session Detail");
      assert.equal(await page.locator(".reading-panel h2:focus").count(), 1);
      assert.equal(await page.locator(".reading-panel figure").count(), 0);
      assert.equal(await page.getByRole("meter").count(), 0);
      await page.keyboard.press("Escape");
      assert.ok(await trigger.evaluate((e) => e === document.activeElement));
      await page.evaluate((data) => {
        window.traceLocal.skills = async () => ({ ok: true, value: data });
      }, skillsExample());
      await trigger.press("Enter");
      const axis = page
        .getByRole("figure")
        .getByRole("button", { name: /日程の明示/ });
      await axis.press("Enter");
      await page
        .locator('[data-event="line9"][data-item="0"][aria-pressed=true]')
        .waitFor();
      await page.locator(".language select").selectOption("ja");
      await page.keyboard.press("Escape");
      await axis.waitFor();
      assert.ok(await axis.evaluate((e) => e === document.activeElement));
      await page.getByText("Planning · 計画", { exact: true }).waitFor();
      renameSync(file, file + ".moved");
      await axis.click();
      await page.getByRole("alert").waitFor();
      renameSync(file + ".moved", file);
      await page.getByRole("button", { name: "スキルマップに戻る" }).click();
      assert.ok(await axis.evaluate((e) => e === document.activeElement));
      assert.deepEqual(readFileSync(file), original);
    },
  );
