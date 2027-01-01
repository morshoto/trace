import type { Inspection } from "./browser.js";
import { claudeOpening } from "./claude.js";
import { codexOpening, metadataAnchors } from "./codex.js";
import type { Session, SessionRow } from "./ports.js";
import { sensitive } from "./sensitive.js";
import { record } from "./replay.js";

// A digit immediately following a marker is part of a word to JavaScript's
// boundary matcher. Check credential cues before considering their values.
function credentialCue(value: string) {
  const words = value.replace(/[ .・-]+/gu, " ");
  return (
    /\b(?:pin|otp|totp|hotp|mfa|2 ?fa|pass ?phrase|pass ?code|pwd|passwd|pass ?word|verification code|one ?time (?:code|password)|(?:auth|recovery|security|verification) ?code|secret key|access key|token|credentials?|secret|private|bearer|authorization|api ?key)(?![a-z])/iu.test(
      words,
    ) ||
    /パスワード|秘密鍵|認証情報|トークン|暗証番号|ワンタイム(?:コード|パスワード)|認証コード|確認コード|パスフレーズ|暗証コード/iu.test(
      value,
    )
  );
}

// A preview is a short, single plain-language line. Do not truncate a
// structured message (even if the first few words look like a request).
export function plainTitle(value: unknown, id: string) {
  if (typeof value !== "string" || value.length > 96) return;
  const clean = value.trim().normalize("NFC");
  // Preserve Japanese punctuation. Continue to reject compatibility forms
  // of letters, digits and other characters that can obscure source syntax.
  const check = clean.replace(/[！？（）]/gu, "");
  if (
    !clean ||
    clean === id ||
    check.normalize("NFKC") !== check ||
    sensitive(clean) ||
    /^(?:true|false|null)$/i.test(clean) ||
    credentialCue(clean) ||
    /(?:[.。] *){2}|--|\b(?:truncated|omitted|redacted|shortened)\b|省略|中略|切り捨て/iu.test(
      clean,
    ) ||
    !/^[\p{L}\p{M}\p{N} ,.?!'’、。「」！？・ー()（）-]+$/u.test(value) ||
    !/\p{L}/u.test(clean) ||
    /[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}|[a-z\d]{24,}|\d{6}|\b[a-f\d]{12,}\b|\b(?=[a-z\d]*\d)[a-z\d]{16,}\b|\w\.\w/i.test(
      clean,
    ) ||
    /\b(?:(?:tool|command|shell|execution|function) (?:output|result|call|invocation|response)|exit (?:code|status)|(?:process|command|program) exited|wall time|stdout|stderr|uuid)\b|終了コード|ツール(?:出力|結果|呼び出し|実行)|コマンド(?:出力|結果|実行結果)/iu.test(
      clean.replace(/[ -]+/g, " "),
    ) ||
    /^(?:git|npm|pnpm|bash|sh|zsh|echo|curl|cat|ls|node|python|sudo|rm|select .+ from|insert into|update .+ set|delete from)\s/i.test(
      clean,
    )
  )
    return;
  return clean.replace(/ +/g, " ");
}

// Never skip a missing start, automated answer or unsafe first request to
// promote a later message. Claude uses an observed developer message, whereas
// Codex separates genuine prompts from context envelopes and choice replies.
function firstRequest(item: Inspection) {
  const anchors = metadataAnchors(item.session);
  const event = item.log?.events.find(
    (e) =>
      !anchors?.has(e.event) || item.session.events[e.order]?.kind !== "gap",
  );
  if (
    !event ||
    item.unresolvedBranch ||
    event.agent !== null ||
    event.confidence !== "observed" ||
    event.role !== "developer" ||
    event.source.segment !== 1 ||
    (item.session.provider === "codex"
      ? event.kind !== "prompt"
      : event.kind !== "message" ||
        item.details?.[0]?.parentUuid !== null ||
        event.source.block !== null)
  )
    return;
  const text = plainTitle(event.text, item.session.id);
  return text ? { text, line: event.source.line } : undefined;
}

// Keep source-only facts tied to this exact parsed session. The v4 replay
// digest historically included recorded titles even when unsuitable for
// display. Keep that identity separate from the new filtered title, without
// exposing rejected metadata through public inspections or summary fields.
const evidence = new WeakMap<
  Session,
  { recorded?: string; opening: number | null }
>();
export function recordedForDigest(item: Inspection) {
  return evidence.get(item.session)?.recorded ?? item.title ?? null;
}
export function projectOpening(
  item: Inspection,
  source: string | Buffer,
  recorded?: string,
) {
  evidence.set(item.session, {
    recorded,
    opening: item.title ? null : locate(item, source),
  });
}
export function openingLength(item: Inspection) {
  return evidence.get(item.session)?.opening ?? null;
}
export function derivedOpening(item: Inspection) {
  return openingLength(item) ? firstRequest(item)?.text : undefined;
}

// The index contains only an end position, never a request or a serialized
// replay. A bounded prefix always starts at byte zero. No arbitrary seeking.
export const maxOpening = 32 * 1024;
function locate(item: Inspection, source: string | Buffer) {
  const request = firstRequest(item);
  if (!request || request.line > 32) return null;
  const bytes =
    typeof source === "string"
      ? Buffer.from(source.slice(0, maxOpening + 1))
      : source;
  const prefix = bytes.subarray(0, maxOpening);
  let start = 0;
  for (let i = 0; i < request.line; i++) {
    const end = prefix.indexOf(10, start);
    if (end === -1) {
      if (bytes.length > maxOpening || i !== request.line - 1) return null;
      start = bytes.length;
      break;
    }
    start = end + 1;
  }
  return openingLabel(item.session, prefix.subarray(0, start)) === request.text
    ? start
    : null;
}

export function openingLabel(
  row: Pick<SessionRow, "provider" | "id">,
  bytes: Buffer,
) {
  if (!bytes.length || bytes.length > maxOpening) return;
  const lines = new TextDecoder().decode(bytes).trimEnd().split("\n");
  if (lines.length > 32) return;
  const records = lines.map(record);
  const opening = row.provider === "claude" ? claudeOpening : codexOpening;
  return plainTitle(opening(records, row.id), row.id);
}
