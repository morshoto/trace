import { Presentation } from "./Presentation/index.js";
import { ExportStudio } from "./ExportStudio/index.js";
import { OneOnOne } from "./OneOnOne/index.js";
import { Growth } from "./Growth/index.js";
import { DecisionReview } from "./DecisionReview/index.js";
import { Overview } from "./Overview/index.js";
import { SessionExplorer } from "./SessionExplorer/index.js";
import { SessionSample } from "./SessionSample/index.js";
import { NotFound } from "./NotFound/index.js";

import { SkillMap } from "./SkillMap/index.js";
export const pages = {
  overview: Overview,
  explorer: SessionExplorer,
  growth: Growth,
  session: SessionSample,
  missing: NotFound,
  review: DecisionReview,
  oneOnOne: OneOnOne,
  skills: SkillMap,
  studio: ExportStudio,
  presentation: Presentation,
} as const;
export type Route = keyof typeof pages;
