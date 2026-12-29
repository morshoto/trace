import type { Result } from "../../../contracts/v2/client.mjs";
import type { Provider, SessionRow } from "./ports.js";

// Inclusive UTC start dates. Omit absent filters and the initial cursor.
export type SessionQuery = {
  provider?: Provider;
  keyword?: string;
  from?: string;
  dateMode?: "activity";
  to?: string;
  cursor?: string;
  limit: number;
};
export type SessionPage = {
  items: SessionRow[];
  cursor: string | null;
  partial: boolean;
};
export type SessionSearch = (
  query: SessionQuery,
) => Promise<Result<SessionPage>>;
