import {
  type ReactNode,
  createContext,
  useContext,
  useLayoutEffect,
  useState,
} from "react";
import { en } from "./en.js";
import { ja } from "./ja.js";
export { en, ja };
export type Locale = "en" | "ja";
const key = "trace.locale";
export function chooseLocale(
  saved: string | null,
  languages: readonly string[],
): Locale {
  if (saved === "en" || saved === "ja") return saved;
  for (const tag of languages) {
    try {
      const { language } = new Intl.Locale(tag);
      if (language === "en" || language === "ja") return language;
    } catch {
      /* Ignore malformed platform tags. */
    }
  }
  return "en";
}
function preference() {
  let saved = null;
  try {
    saved = localStorage.getItem(key);
  } catch {}
  return chooseLocale(
    saved,
    navigator.languages?.length ? navigator.languages : [navigator.language],
  );
}
export function catalog(translation: Partial<typeof en>) {
  return { ...en, ...translation };
}
const values: Record<string, string> = {
  developer: "開発者",
  assistant: "アシスタント",
  context: "コンテキスト",
  tool: "ツール",
  unknown: "不明",
  system: "システム",
  user: "ユーザー",
  supported: "対応",
  view_only: "閲覧のみ",
  reviewed: "確認済み",
  version: "バージョン",
  unsupported: "非対応",
  unevaluated: "未評価",
  complete: "完了",
  cancelled: "キャンセル済み",
  error: "エラー",
  failed: "失敗",
  draft: "下書き",
  private: "非公開",
  approved: "承認済み",
  revoked: "取り消し済み",
  unknown_date: "日時不明",
  rerun: "再実行",
  conflict: "競合",
};
function messages(locale: Locale) {
  const japanese = locale === "ja";
  const m = japanese ? catalog(ja) : en;
  const numerals = new Intl.NumberFormat(locale);
  const calendar = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  });
  return {
    locale,
    m,
    number: numerals.format,
    date: (iso: string) => (japanese ? calendar.format(new Date(iso)) : iso),
    value: (code: string) =>
      japanese && Object.hasOwn(values, code) ? values[code] : code,
    eventLabel: (n: number, total = false) =>
      japanese
        ? `${total ? "合計 " : ""}${numerals.format(n)} 件`
        : `${n} ${total ? "total " : ""}${n === 1 ? "event" : "events"}`,
    coverage: (observed: number, count: number) =>
      japanese
        ? `${numerals.format(count)} 件中 ${numerals.format(observed)} 件`
        : `${observed} of ${count}`,
    pageCount: (n: number) =>
      japanese
        ? `このページに ${numerals.format(n)} 件`
        : `${n} ${n === 1 ? "session" : "sessions"} on this page`,
  };
}
const bundles = { en: messages("en"), ja: messages("ja") };
const Context = createContext({
  ...bundles.en,
  setLocale: (_locale: Locale) => {},
});
export const useLocale = () => useContext(Context);
export function LocaleProvider({
  initial,
  children,
}: {
  initial?: Locale;
  children: ReactNode;
}) {
  const [locale, select] = useState<Locale>(() => initial ?? preference());
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useLayoutEffect(() => {
    if (initial) select(initial);
  }, [initial]);
  function setLocale(next: Locale) {
    select(next);
    if (!initial) {
      const host = window as Window & {
        traceLanguage?: (locale: Locale) => Promise<void>;
      };
      void host.traceLanguage?.(next).catch(() => {});
      try {
        localStorage.setItem(key, next);
      } catch {}
    }
  }
  return (
    <Context.Provider value={{ ...bundles[locale], setLocale }}>
      {children}
    </Context.Provider>
  );
}
export function LanguagePicker() {
  const { m, locale, setLocale } = useLocale();
  return (
    <label>
      {m.language}
      <select
        id="trace-language"
        value={locale}
        onChange={(e) =>
          setLocale(e.currentTarget.value === "ja" ? "ja" : "en")
        }
      >
        <option value="en" lang="en">
          English
        </option>
        <option value="ja" lang="ja">
          日本語
        </option>
      </select>
    </label>
  );
}
