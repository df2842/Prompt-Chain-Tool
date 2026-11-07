"use client";

import { useSyncExternalStore } from "react";
import { THEME_EVENT, THEME_KEY, applyTheme, readThemePref, setThemePref, type ThemePref } from "@/lib/theme";

const OPTIONS: { value: ThemePref; label: string; icon: string }[] = [
  { value: "light", label: "Light", icon: "☀️" },
  { value: "dark", label: "Dark", icon: "🌙" },
  { value: "system", label: "System", icon: "💻" },
];

/** Re-renders on a choice in this tab, another tab, or an OS change while on System. */
function subscribe(onChange: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readThemePref() === "system") applyTheme("system");
    onChange();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_KEY && e.key !== null) return;
    applyTheme(readThemePref());
    onChange();
  };
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  media.addEventListener("change", onSystem);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
    media.removeEventListener("change", onSystem);
  };
}

/** Light / Dark / System switch for the header (a radio group). */
export default function ThemeToggle() {
  // The server can't know the saved choice, so it renders "System" first.
  const pref = useSyncExternalStore(subscribe, readThemePref, () => "system" as ThemePref);

  return (
    <fieldset className="flex items-center rounded-xl bg-white/10 p-1">
      <legend className="sr-only">Color theme</legend>
      {OPTIONS.map((o) => {
        const active = pref === o.value;
        return (
          <label
            key={o.value}
            title={o.label}
            className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${
              active ? "bg-header-foreground text-header" : "text-header-foreground/80 hover:bg-white/10"
            }`}
          >
            <input
              type="radio"
              name="theme"
              value={o.value}
              checked={active}
              onChange={() => setThemePref(o.value)}
              className="sr-only"
            />
            <span aria-hidden>{o.icon}</span>
            <span className="hidden sm:inline">{o.label}</span>
            <span className="sr-only sm:hidden">{o.label}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
