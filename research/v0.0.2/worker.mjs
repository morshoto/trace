import { Bridge } from "./bridge.mjs";
import { profiles } from "./scoring.mjs";

const events = Array.from({ length: 100 }, (_, i) => ({
  id: String(i),
  actor: "user",
  text:
    i % 2 ? "I accept the regression test." : "I ran the test and it passed.",
}));
const bridge = new Bridge([
  { id: "A", revision: 1, events },
  {
    id: "B",
    revision: 1,
    get events() {
      throw Error("Sentinel read");
    },
  },
]);
process.on("message", async (mode) => {
  if (mode === "abort") {
    bridge.cancel();
    return;
  }
  const prompt = profiles[mode === "cold" ? 0 : 1].prompt;
  const weights =
    mode === "failure"
      ? [-1, 1]
      : ["weights", "full"].includes(mode)
        ? [40, 60]
        : [60, 40];
  const prior = bridge.history("A").length;
  try {
    const result = await bridge.run(
      "A",
      { prompt, weights },
      { force: mode === "full", delay: mode === "cancel" ? 1000 : 0 },
    );
    process.send({
      path: result.path,
      total: result.total,
      coverage: result.coverage,
      links: result.findings.map((f) => f.id),
      bytes: Buffer.byteLength(JSON.stringify(events)),
      sentinel: bridge.history("B").length,
      added: bridge.history("A").length - prior,
    });
  } catch (error) {
    process.send({
      status: error.message === "Cancelled" ? "cancel" : "failure",
      sentinel: bridge.history("B").length,
      added: bridge.history("A").length - prior,
    });
  }
});
