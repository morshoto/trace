import { createContext } from "react";
import type { Key } from "@trace-internal/sdk";
export const ExportContext = createContext<((key: Key) => void) | undefined>(
  undefined,
);
