declare module "*/contracts/v2/activity.mjs" {
  export function activity(
    session: import("./ports.js").Session,
    times: (number | null)[],
  ): import("./ports.js").Activity;
}
