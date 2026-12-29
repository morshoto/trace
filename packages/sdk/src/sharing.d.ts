declare module "*/contracts/v1/sharing.mjs" {
  import type { ZodType } from "zod";
  export const Share: ZodType<{
    version: 1;
    items: { topic: string; question: string }[];
  }>;
}
