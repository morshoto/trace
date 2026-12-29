import { parseArgs } from "node:util";

export async function dashboard(args: string[]) {
  let options: { root: string; cache: string; headless?: boolean };
  try {
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: {
        root: { type: "string" },
        cache: { type: "string" },
        headless: { type: "boolean" },
      },
    });
    if (
      !values.root ||
      !values.cache ||
      tokens.length !== Object.keys(values).length
    )
      throw Error();
    options = {
      root: values.root,
      cache: values.cache,
      headless: values.headless,
    };
  } catch {
    console.error(
      "Usage: trace-mentor dashboard --root DIR --cache DIR [--headless]",
    );
    return 2;
  }
  try {
    const launcher = new URL(
      "../../dashboard/dist/launcher.js",
      import.meta.url,
    );
    const { openDashboard } = await import(launcher.href);
    const app = await openDashboard(
      options.cache,
      options.root,
      options.headless,
    );
    const stop = () => void app.close();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      console.log("Dashboard ready.");
      await app.closed;
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      await app.close();
    }
    return 0;
  } catch {
    console.error("Dashboard unavailable.");
    return 1;
  }
}
