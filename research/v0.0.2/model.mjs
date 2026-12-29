import { matrix } from "./inference.mjs";
import { extract } from "./scoring.mjs";

export async function rescore(invoke) {
  const evidence = extract(matrix).map(({ id, label }) => ({
    id,
    label,
    text: matrix.find((row) => row.id === id).text,
  }));
  const prompt =
    "<|im_start|>user\nRate each developer decision from 0 to 100 for specificity, rewarding concrete test results. Return only a JSON object mapping each id to its numeric score.\n" +
    JSON.stringify(evidence) +
    "<|im_end|>\n<|im_start|>assistant\n";
  const raw = await invoke(prompt);
  const scores = JSON.parse(
    raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1),
  );
  const links = evidence.map((row) => row.id);
  const values = links.map((id) => scores[id]);
  if (
    Object.keys(scores).length !== links.length ||
    values.some((v) => !Number.isFinite(v) || v < 0 || v > 100)
  )
    throw Error("Invalid model response");
  return {
    links,
    total: values.reduce((a, b) => a + b, 0) / values.length,
    bytes: Buffer.byteLength(prompt),
  };
}
