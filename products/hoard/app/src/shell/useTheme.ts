import { useEffect, useState } from "react";

export type Theme = "dark" | "light";
const QUERY = "(prefers-color-scheme: light)";

/** The system theme. Dark is the default; light only when the system prefers it. Resolved when called (at mount). */
export function systemTheme(): Theme {
  return typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches ? "light" : "dark";
}

export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(systemTheme);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(QUERY);
    const onChange = () => setTheme(mq.matches ? "light" : "dark");
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return theme;
}
