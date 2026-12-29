import { expect, test } from "vitest";
import { codexReader } from "./index.js";
function read(cwd?: string, title?: string) {
  const result = codexReader.read(
    [
      {
        type: "session_meta",
        payload: { id: "demo", cli_version: "synthetic-1", cwd, title },
      },
      {
        type: "event_msg",
        timestamp: 0,
        payload: { type: "user_message", message: "入力" },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n") + "\n",
  );
  if (!result.ok) throw Error("fixture");
  return result;
}
test("project opaque stable directory keys and only recorded safe titles", () => {
  const a = read("/fiction/ancestor-a/資料", "予定");
  const b = read("/fiction/ancestor-b/資料", "/private/UNSAFE");
  expect(a.log?.directory?.label).toBe("資料");
  expect(a.log?.directory?.key).toMatch(/^dir_[0-9a-f]{64}$/);
  expect(read("/fiction/ancestor-a/資料/").log?.directory).toEqual(
    a.log?.directory,
  );
  expect(a.log?.directory?.key).not.toBe(b.log?.directory?.key);
  expect(a).toMatchObject({ title: "予定" });
  expect(JSON.stringify([a, b])).not.toMatch(/ancestor|UNSAFE/);
  for (const cwd of [undefined, "/", "../relative", "/bad\u202eabc", "/a/.."])
    expect(read(cwd).log?.directory).toBeNull();
});
