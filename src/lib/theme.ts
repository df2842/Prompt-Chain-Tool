/** The three choices in the header. "system" follows the OS setting. */
export type ThemePref = "light" | "dark" | "system";

export const THEME_KEY = "theme";
/** Fired on window after the preference changes (this tab). */
export const THEME_EVENT = "themechange";

export function isThemePref(value: unknown): value is ThemePref {
  return value === "light" || value === "dark" || value === "system";
}

/**
 * Runs in <head> before the first paint so the page never flashes the wrong
 * theme: reads the saved choice and sets data-theme on <html>.
 */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||(p!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";}catch(e){}})();`;

/** The choice made in this tab, used when storage is blocked. */
let chosen: ThemePref | null = null;

/** Reads the saved choice (System when nothing is saved). */
export function readThemePref(): ThemePref {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return isThemePref(saved) ? saved : "system";
  } catch {
    return chosen ?? "system";
  }
}

/** Sets data-theme on <html> for a choice. */
export function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** Saves and applies a choice, and tells every toggle on the page. */
export function setThemePref(pref: ThemePref) {
  chosen = pref;
  try {
    if (pref === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Private windows can block storage; the choice still applies until reload.
  }
  applyTheme(pref);
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: pref }));
}
