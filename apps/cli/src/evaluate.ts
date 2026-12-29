import { parseArgs } from "node:util";
import {
  localRubric,
  ProfileError,
  prepareEvaluation,
} from "@trace-internal/sdk";

export async function evaluateCommand(args: string[]) {
  try {
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: {
        root: { type: "string" },
        cache: { type: "string" },
        provider: { type: "string" },
        id: { type: "string" },
        revision: { type: "string" },
        evaluator: { type: "string" },
        profile: { type: "string" },
        json: { type: "boolean" },
      },
    });
    const { root, cache, provider, id, revision, evaluator, profile, json } =
      values;
    if (
      tokens.length !== Object.keys(values).length ||
      !root ||
      !cache ||
      (provider !== "codex" && provider !== "claude") ||
      !id ||
      !/^[A-Za-z0-9_.-]+$/.test(id) ||
      !revision ||
      !/^[1-9]\d*$/.test(revision) ||
      !Number.isSafeInteger(Number(revision)) ||
      evaluator !== localRubric.model ||
      profile === ""
    )
      throw Error();
    try {
      const request = await prepareEvaluation(
        cache,
        root,
        { provider, id, revision: Number(revision) },
        { evaluator: localRubric, profileFile: profile },
      );
      const scores = await request.run();
      const { model, configHash, promptHash } = request;
      console.log(
        json
          ? JSON.stringify({ model, configHash, promptHash, scores })
          : model +
              " " +
              scores.status +
              " " +
              (scores.total ?? "—") +
              " (" +
              scores.observed +
              "/" +
              scores.metrics.length +
              ")",
      );
      return 0;
    } catch (error) {
      console.error(
        error instanceof ProfileError
          ? error.message
          : "Cannot evaluate this session locally.",
      );
      return 1;
    }
  } catch {
    console.error(
      "Usage: trace-mentor evaluate --root DIR --cache DIR --provider codex|claude --id ID --revision N --evaluator local-rubric-v1 [--profile FILE] [--json]",
    );
    return 2;
  }
}
