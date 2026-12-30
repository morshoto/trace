import type {
  Key,
  EvaluationAttempt,
  RunOptions,
  EvaluationPayload,
} from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";
import type { SkillReport } from "./skills.js";

export type RunRecord = EvaluationAttempt & {
  report: SkillReport | null;
  evidenceAvailable: boolean;
};
export type HistoryProps = {
  sessionKey: Key;
  applied?: RunRecord;
  reports: RunRecord[];
  select: (item: RunRecord) => void;
};
export type Stage = "preparing" | "running" | "saving";
export type Choice = {
  slot: "default" | "team";
  profile: EvaluationAttempt["profile"];
  expected: NonNullable<RunOptions["expected"]>;
};
export type Evaluator = "local" | "codex";
export type Scope = {
  version: 1;
  key: Key;
  tier: "supported" | "view_only" | "unsupported";
  reason: string;
  eligible: number;
  total: number;
  excluded: Record<string, number>;
};
export type Preview = {
  job: string;
  evaluator: Evaluator;
  slot: Choice["slot"];
  expected: Choice["expected"];
  destination: string;
  payload: EvaluationPayload;
};
export type EvaluationView = {
  eligibility?: Scope;
  codex?: boolean;
  preview?: Preview;
  key: Key;
  choices: Choice[];
  reports: RunRecord[];
  resultId?: string;
  teamError?: boolean;
  redraw?: SkillReport;
  stage?: Stage;
};
export type Action =
  | { type: "open" }
  | { type: "preview"; slot: Choice["slot"]; evaluator: Evaluator; job: string }
  | { type: "dismiss"; job: string }
  | {
      type: "run";
      evaluator: Evaluator;
      slot: Choice["slot"];
      expected: Choice["expected"];
      job: string;
    }
  | { type: "cancel" | "progress"; job: string }
  | { type: "weights"; id: string; weights: Record<string, number> };
export type EvaluationClient = (
  key: Key,
  action: Action,
) => Promise<Result<EvaluationView>>;
