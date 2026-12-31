import type { Result } from "../../../contracts/v2/client.mjs";
import type { Provider } from "./ports.js";

// Inclusive UTC start dates. Omit absent filters and the initial cursor.
export type SessionQuery = {
  provider?: Provider;
  directory?: string;
  hour?: number;
  facets?: boolean;
  keyword?: string;
  from?: string;
  dateMode?: "activity";
  to?: string;
  cursor?: string;
  limit: number;
};
export type SessionPage = {
  coverage?: import("./stats.js").IndexCoverage;
  items: import("./facets.js").PreviewRow[];
  directories?: import("./facets.js").Directory[];
  cursor: string | null;
  partial: boolean;
};
export type SessionSearch = (
  query: SessionQuery,
) => Promise<Result<SessionPage>>;
