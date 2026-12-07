// Light / dark / system theme (PROJECT_PROMPT.md §3.1.9). The choice is kept in localStorage.
export const THEMES = Object.freeze(["light", "dark", "system"]);
export const DEFAULT_THEME = "system";
export const THEME_STORAGE_KEY = "analyticmanager-theme";

export function normalizeTheme(value) {
  return THEMES.includes(value) ? value : DEFAULT_THEME;
}

export function readTheme(storage) {
  try {
    return normalizeTheme(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    // Storage can be unavailable (private mode, blocked cookies): fall back to the system theme.
    return DEFAULT_THEME;
  }
}

// Returns false when the choice could not be saved; the theme still applies for this page.
export function saveTheme(storage, theme) {
  try {
    storage.setItem(THEME_STORAGE_KEY, normalizeTheme(theme));
    return true;
  } catch {
    return false;
  }
}

// "system" removes the attribute, so CSS light-dark() follows the operating system.
export function applyTheme(root, theme) {
  const value = normalizeTheme(theme);
  if (value === "system") delete root.dataset.theme;
  else root.dataset.theme = value;
  return value;
}
