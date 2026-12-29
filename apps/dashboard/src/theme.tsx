import { useLocale } from "./locale.js";
import "./theme.css";

const storageKey = "trace.theme";
export function preference(value: string | null) {
  return value === "light" || value === "dark" ? value : "system";
}

export function readPreference() {
  try {
    return preference(localStorage.getItem(storageKey));
  } catch {
    return "system";
  }
}

export function ThemePicker() {
  const { m } = useLocale();
  return (
    <label className="theme">
      {m.theme}
      <select
        defaultValue={document.documentElement.dataset.theme}
        onChange={(event) => {
          const value = preference(event.currentTarget.value);
          document.documentElement.dataset.theme = value;
          try {
            localStorage.setItem(storageKey, value);
          } catch {
            /* Storage may be disabled. */
          }
        }}
      >
        <option value="system">{m.system}</option>
        <option value="light">{m.light}</option>
        <option value="dark">{m.dark}</option>
      </select>
    </label>
  );
}
