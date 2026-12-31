// Read only the settings needed to locate browser binaries, launch desktop
// applications and display native dialogs. Never enumerate provider values.
const desktopSettings = [
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "TMP",
  "TEMP",
  "PLAYWRIGHT_BROWSERS_PATH",
  // Linux desktop sessions and browser caches.
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XAUTHORITY",
  "XDG_RUNTIME_DIR",
  "XDG_CACHE_HOME",
  "XDG_CURRENT_DESKTOP",
  "DBUS_SESSION_BUS_ADDRESS",
  // Windows process startup and browser profiles.
  "SystemRoot",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
];

export function childEnvironment(source: NodeJS.ProcessEnv = process.env) {
  const env: Record<string, string> = {};
  for (const name of desktopSettings) {
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}
