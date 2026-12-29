import { pathToFileURL } from "node:url";
export { project } from "@trace-internal/sdk";

const usage = "Usage: trace-mentor help | version | sync | sessions";

function main(args: string[]): number {
  const [command = "help"] = args;
  if (args.length <= 1) {
    switch (command) {
      case "help":
      case "--help":
      case "-h":
        console.log(usage);
        return 0;
      case "version":
      case "--version":
      case "-v":
        console.log("trace-mentor 0.0.4-dev");
        return 0;
      case "sync":
      case "sessions":
        console.error(`${command} is unavailable in this build.\n${usage}`);
        return 2;
    }
  }
  console.error(usage);
  return 2;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main(process.argv.slice(2));
}
