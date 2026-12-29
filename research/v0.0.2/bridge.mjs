import { aggregate, extract, profiles, score } from "./scoring.mjs";

export class Bridge {
  #sessions = new Map();
  #runs = new Map();
  #cache = new Map();
  #generation = 0;

  constructor(sessions) {
    for (const session of sessions) this.#sessions.set(session.id, session);
  }
  history(id) {
    return structuredClone(this.#runs.get(id) ?? []);
  }
  cancel() {
    this.#generation++;
  }
  replace(session) {
    this.cancel();
    this.#sessions.set(session.id, session);
    this.#cache.delete(session.id);
  }
  async run(id, config, { force = false, delay = 0 } = {}) {
    const session = this.#sessions.get(id);
    const generation = ++this.#generation;
    const { prompt, weights } = structuredClone(config);
    if (
      !session ||
      weights.length !== 2 ||
      weights.some((w) => !Number.isFinite(w) || w < 0)
    )
      throw Error("Invalid evaluation");
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (generation !== this.#generation) throw Error("Cancelled");
    const previous = this.#cache.get(id);
    let path, result;
    if (!force && previous?.prompt === prompt) {
      if (weights.every((w, i) => w === previous.weights[i])) {
        path = "cache";
        result = previous;
      } else {
        path = "weights";
        result = { ...previous, ...aggregate(previous.values, weights) };
      }
    } else {
      path = force ? "full" : previous ? "warm" : "cold";
      const findings =
        path === "warm" ? previous.findings : extract(session.events);
      const profile = profiles.find((p) => p.prompt === prompt) ?? profiles[0];
      result = score(findings, { ...profile, weights });
    }
    const run = {
      ...result,
      id,
      revision: session.revision,
      prompt,
      weights,
      path,
    };
    this.#cache.set(id, run);
    if (!this.#runs.has(id)) this.#runs.set(id, []);
    this.#runs.get(id).push(run);
    return structuredClone(run);
  }
}
