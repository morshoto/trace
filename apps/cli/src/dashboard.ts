import { parseArgs } from "node:util";

export async function dashboard(args: string[]) {
  let options: {
    root: string;
    cache: string;
    headless?: boolean;
    noOpen?: boolean;
    port: number;
    profile?: string;
  };
  try {
    const { values, tokens } = parseArgs({
      args,
      tokens: true,
      options: {
        root: { type: "string" },
        cache: { type: "string" },
        profile: { type: "string" },
        port: { type: "string" },
        "no-open": { type: "boolean" },
        headless: { type: "boolean" },
      },
    });
    if (
      (values.headless && (values["no-open"] || values.port !== undefined)) ||
      (values.port !== undefined &&
        (!/^\d+$/.test(values.port) || Number(values.port) > 65535)) ||
      !values.root ||
      !values.cache ||
      values.profile === "" ||
      tokens.length !== Object.keys(values).length
    )
      throw Error();
    options = {
      root: values.root,
      port: Number(values.port ?? 0),
      noOpen: values["no-open"],
      cache: values.cache,
      headless: values.headless,
      profile: values.profile,
    };
  } catch {
    console.error(
      "Usage: trace-mentor dashboard --root DIR --cache DIR [--no-open] [--port PORT] [--headless] [--profile FILE]",
    );
    return 2;
  }
  try {
    const launcher = new URL(
      "../../dashboard/dist/launcher.js",
      import.meta.url,
    );
    const { openDashboard, serveDashboard, openBrowser } = await import(
      launcher.href
    );
    const app = options.headless
      ? await openDashboard(options.cache, options.root, true, options.profile)
      : await serveDashboard(
          options.cache,
          options.root,
          options.profile,
          options.port,
        );
    const stop = () => void app.close();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      console.log("Dashboard ready.");
      if (app.url) {
        console.log("Private launch link: " + app.url);
        if (!options.noOpen) openBrowser(app.url);
      }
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
