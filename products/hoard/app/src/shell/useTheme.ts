import { useCallback, useEffect, useState } from "react";

export type Theme = "dark" | "light";
/** The Settings choice (S5): follow the system, or a fixed theme. Kept in localStorage (a convenience, not data). */
export type ThemeChoice = "system" | Theme;
const QUERY = "(prefers-color-scheme: light)";
const KEY = "hoard.theme";

/** The system theme. Dark is the default; light only when the system prefers it. Resolved when called (at mount). */
export function systemTheme(): Theme {
  return typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches ? "light" : "dark";
}

function readChoice(): ThemeChoice {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "dark" || v === "light" ? v : "system";
  } catch {
    return "system";
  }
}

/** The resolved theme, the choice, and a setter that applies at once and persists. */
export function useTheme(): { theme: Theme; choice: ThemeChoice; setChoice: (c: ThemeChoice) => void } {
  const [system, setSystem] = useState<Theme>(systemTheme);
  const [choice, setChoiceState] = useState<ThemeChoice>(readChoice);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(QUERY);
    const onChange = () => setSystem(mq.matches ? "light" : "dark");
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  const setChoice = useCallback((c: ThemeChoice) => {
    setChoiceState(c);
    try {
      if (c === "system") window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, c);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
  }, []);
  const theme = choice === "system" ? system : choice;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return { theme, choice, setChoice };
}
