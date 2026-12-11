import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ThemePref = "hybrid" | "light" | "dark" | "system";
export type ResolvedTheme = "hybrid" | "light" | "dark";

export const THEME_KEY = "changeguard.theme";
export const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: "hybrid", label: "Hybrid" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const prefersDark = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;

export function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" || v === "hybrid" || v === "system" ? v : "hybrid";
  } catch {
    return "hybrid";
  }
}

export type Density = "compact" | "comfortable";
export const DENSITY_KEY = "changeguard.density";
export const DENSITY_OPTIONS: { value: Density; label: string }[] = [
  { value: "compact", label: "Compact" },
  { value: "comfortable", label: "Comfortable" },
];
export function readDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === "comfortable" ? "comfortable" : "compact";
  } catch {
    return "compact";
  }
}
export function applyDensity(d: Density) {
  document.documentElement.dataset.density = d;
}

export const resolve = (p: ThemePref): ResolvedTheme => (p === "system" ? (prefersDark() ? "dark" : "light") : p);

/** Set the attribute synchronously so that colours read during the next render are already correct. */
export function applyTheme(t: ResolvedTheme) {
  document.documentElement.dataset.theme = t;
}

interface ThemeCtx {
  pref: ThemePref; resolved: ResolvedTheme; setPref: (p: ThemePref) => void; cycle: () => void;
  density: Density; setDensity: (d: Density) => void;
}
const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(readPref);
  const [resolved, setResolved] = useState<ResolvedTheme>(() => {
    const r = resolve(readPref());
    applyTheme(r);
    return r;
  });

  const [density, setDensityState] = useState<Density>(() => {
    const d = readDensity();
    applyDensity(d);
    return d;
  });
  const setDensity = useCallback((d: Density) => {
    try {
      localStorage.setItem(DENSITY_KEY, d);
    } catch { /* private mode: keep in memory */ }
    applyDensity(d);
    setDensityState(d);
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    try {
      localStorage.setItem(THEME_KEY, p);
    } catch { /* private mode: keep in memory */ }
    const r = resolve(p);
    applyTheme(r);
    setPrefState(p);
    setResolved(r);
  }, []);

  useEffect(() => {
    if (pref !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => {
      const r = resolve("system");
      applyTheme(r);
      setResolved(r);
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [pref]);

  const cycle = useCallback(() => {
    const order = THEME_OPTIONS.map((o) => o.value);
    setPref(order[(order.indexOf(pref) + 1) % order.length]);
  }, [pref, setPref]);

  const value = useMemo(() => ({ pref, resolved, setPref, cycle, density, setDensity }), [pref, resolved, setPref, cycle, density, setDensity]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTheme outside ThemeProvider");
  return v;
}

// Fallbacks for environments without computed custom properties (tests).
const FALLBACK: Record<string, string> = {
  "--chart-baseline": "#0891b2", "--chart-updated": "#6d28d9", "--edge-session": "#2563eb", "--edge-stateless": "#94a3b8",
  "--edge-unspecified": "#d97706", "--cg-path": "#db2777", "--cg-bad": "#dc2626", "--cg-warn": "#b45309", "--cg-ok": "#047857",
  "--cg-accent": "#4f46e5", "--cg-hypo": "#7c3aed", "--cg-info": "#2563eb", "--cg-surface": "#ffffff", "--cg-line": "#e2e8f0",
  "--cg-line-strong": "#cbd5e1", "--cg-fg": "#172033", "--cg-fg-2": "#334155", "--cg-fg-muted": "#64748b", "--grid-dot": "#cbd5e1",
  "--cg-muted-strong": "#e2e8f0", "--cg-canvas": "#f1f5f9",
};

/**
 * Resolved colour values for SVG attributes (Recharts, React Flow markers, minimap), which cannot use var().
 * Re-read whenever the resolved theme changes.
 */
export function useThemeColors<K extends string>(names: readonly K[]): Record<K, string> {
  const { resolved } = useTheme();
  const key = names.join(",");
  return useMemo(() => {
    const cs = getComputedStyle(document.documentElement);
    const out = {} as Record<K, string>;
    for (const n of names) out[n] = cs.getPropertyValue(n).trim() || FALLBACK[n] || "#888888";
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, key]);
}
