import { parseArgs } from "node:util";
import {
  evaluationEligibility,
  localRubric,
  ProfileError,
  runEvaluation,
  readEvaluations,
  type EvaluationAttempt,
} from "@trace-internal/sdk";

function summary({ model, mode, status, scores, id }: EvaluationAttempt) {
  return [
    model,
    status,
    scores &&
      `${scores.total ?? "—"} (${scores.observed}/${scores.metrics.length})`,
    mode,
    id,
  ]
    .filter(Boolean)
    .join(" ");
}
export async function evaluateCommand(
  command: "history" | "evaluate",
  args: string[],
) {
  const history = command === "history";
  const usage =
    "--root DIR --cache DIR --provider codex|claude --id ID --revision N";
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
        eligibility: { type: "boolean" },
        force: { type: "boolean" },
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
      (history && values.eligibility) ||
      (history || values.eligibility
        ? evaluator !== undefined || profile !== undefined || values.force
        : evaluator !== localRubric.model) ||
      profile === ""
    )
      throw Error();
    const controller = new AbortController();
    const abort = () => controller.abort();
    try {
      const key = { provider, id, revision: Number(revision) } as const;
      if (values.eligibility) {
        const policy = await evaluationEligibility(cache, root, key);
        console.log(
          json
            ? JSON.stringify(policy)
            : [
                policy.tier,
                policy.reason,
                policy.eligible + "/" + policy.total,
                JSON.stringify(policy.excluded),
              ].join(" "),
        );
        return policy.tier === "unsupported" ? 1 : 0;
      }
      if (history) {
        const attempts = readEvaluations(cache, root, key);
        console.log(
          json
            ? JSON.stringify({ attempts })
            : attempts.map(summary).join("\n") || "No evaluations.",
        );
        return 0;
      }
      process.once("SIGINT", abort);
      const result = await runEvaluation(cache, root, key, {
        evaluator: localRubric,
        profileFile: profile,
        force: values.force,
        signal: controller.signal,
      });
      console.log(json ? JSON.stringify(result) : summary(result));
      return result.scores ? 0 : 1;
    } catch (error) {
      console.error(
        error instanceof ProfileError
          ? error.message
          : history
            ? "Cannot read evaluation history."
            : "Cannot evaluate this session locally.",
      );
      return 1;
    } finally {
      process.removeListener("SIGINT", abort);
    }
  } catch {
    console.error(
      `Usage: trace-mentor ${command} ${usage}${history ? "" : " --eligibility | --evaluator local-rubric-v1 [--profile FILE] [--force]"} [--json]`,
    );
    return 2;
  }
}
