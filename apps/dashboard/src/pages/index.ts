import { Overview } from "./Overview/index.js";
import { SessionExplorer } from "./SessionExplorer/index.js";
import { SessionSample } from "./SessionSample/index.js";
import { NotFound } from "./NotFound/index.js";

export const pages = {
  overview: Overview,
  explorer: SessionExplorer,
  session: SessionSample,
  missing: NotFound,
} as const;
export type Route = keyof typeof pages;
