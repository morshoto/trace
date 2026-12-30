import { spawn } from "node:child_process";
import { childEnvironment } from "./child-environment.js";
export function openBrowser(url: string) {
  const [cmd, ...args] =
    process.platform === "darwin"
      ? ["/usr/bin/open", url]
      : process.platform === "win32"
        ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
        : ["xdg-open", url];
  const child = spawn(cmd, args, { stdio: "ignore", env: childEnvironment() });
  const fallback = () =>
    console.error("Open the private launch link in your browser.");
  child.on("error", fallback);
  child.on("exit", (code) => {
    if (code) fallback();
  });
  child.unref();
}
