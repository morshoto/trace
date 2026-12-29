import assert from "node:assert/strict";
import { cpus, loadavg, platform, release, arch, totalmem } from "node:os";
import { openDashboard } from "../dist/launcher.js";
import {
  delayedCancellation,
  input,
  withTrial,
} from "../../../tests/replay/evaluation-paths.mjs";
import { plan, report } from "../../../tests/replay/latency-samples.mjs";

// Runs inside Chromium. Exclude Playwright polling, profile selection, fixture
// preparation and confirmation reading time. A previous chart can look identical.
function arm(button, weights) {
  const applied = () =>
    document.querySelector("[data-applied]")?.dataset.applied;
  const previous = applied();
  window.redrawTime = new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("Redraw unavailable")),
      15000,
    );
    button.addEventListener(
      "click",
      () => {
        const start = performance.now();
        function ready() {
          const meters = [
            ...document.querySelectorAll("main figure meter"),
          ].filter((m) => m.checkVisibility());
          const total = [...document.querySelectorAll("main dl dd")].find(
            (el) => el.checkVisibility(),
          );
          return (
            applied() &&
            (weights ? applied() === previous : applied() !== previous) &&
            total?.textContent === (weights ? "50" : "60") &&
            meters.length === 2 &&
            meters[0].value === 100 &&
            meters[1].value === 0 &&
            meters.every((m) => {
              const rect = m.getBoundingClientRect();
              return (
                rect.width > 0 &&
                rect.height > 0 &&
                rect.top >= 0 &&
                rect.bottom <= innerHeight
              );
            })
          );
        }
        // Require the updated result on both sides of a rendering opportunity.
        function frame() {
          if (!ready()) return requestAnimationFrame(frame);
          requestAnimationFrame(() => {
            if (!ready()) return requestAnimationFrame(frame);
            clearTimeout(timeout);
            resolve({ ms: performance.now() - start, id: applied() });
          });
        }
        requestAnimationFrame(frame);
      },
      { once: true, capture: true },
    );
  });
}

export function measure(path) {
  return withTrial(
    path,
    async ({ cache, root, key, profileFile, verify, history }) => {
      const { page, close } = await openDashboard(
        cache,
        root,
        true,
        profileFile,
      );
      try {
        let unexpected = false;
        for (const event of ["download", "websocket", "pageerror", "console"])
          page.on(event, () => {
            unexpected = true;
          });
        page.on("request", (request) => {
          if (
            request.method() !== "GET" ||
            !/^https:\/\/trace\.invalid\/assets\/[\w.-]+\.(js|css|woff2)$/.test(
              request.url(),
            )
          )
            unexpected = true;
        });
        await page.setViewportSize({ width: 1440, height: 1400 });
        page.setDefaultTimeout(8000);
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        await page
          .getByRole("button", { name: new RegExp(key.id) })
          .first()
          .click();
        await button("Skill Map").click();
        await page
          .getByRole("combobox", { name: "Profile", exact: true })
          .selectOption("team");
        const weights = path === "weights";
        if (weights)
          await page
            .getByRole("spinbutton", { name: "Weight · Choice" })
            .fill("40");
        else await button("Evaluate").click();
        const trigger = button(weights ? "Apply weights" : "Run evaluation");
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await trigger.evaluate(arm, weights);
        await trigger.click();
        const { ms, id } = await page.evaluate(() => window.redrawTime);
        const mode = verify();
        assert.equal(id, history()[0].id);
        assert.ok(!unexpected);
        const browser = page.context().browser().version();
        return { path, mode, ms, browser };
      } finally {
        await close();
      }
    },
  );
}

if (import.meta.main) {
  const machine = {
    platform: platform(),
    release: release(),
    arch: arch(),
    cpu: cpus()[0].model,
    cores: cpus().length,
    bytes: totalmem(),
    node: process.version,
    loadBefore: loadavg(),
  };
  const rows = [];
  for (const path of plan()) {
    try {
      rows.push(await measure(path));
    } catch {
      rows.push({ path, mode: "failed" });
      process.exitCode = 1;
    }
  }
  const redrawMs = report(rows);
  const cancellation = await delayedCancellation(5100);
  console.log(
    JSON.stringify({
      machine: {
        ...machine,
        loadAfter: loadavg(),
        chromium: rows.find((row) => row.browser)?.browser,
      },
      input,
      redrawMs,
      cancellation,
    }),
  );
}
