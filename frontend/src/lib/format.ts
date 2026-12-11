export const short = (sha?: string | null, n = 10) => (sha ? sha.slice(0, n) : "—");

export function fmtValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (Array.isArray(v)) return v.length ? v.map(fmtValue).join(", ") : "—";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("target" in o && "state" in o) return `${o.target} (${o.state})`;
    if ("raw" in o) return String(o.raw);
    return Object.entries(o).map(([k, x]) => `${k}=${fmtValue(x)}`).join(", ");
  }
  return String(v);
}

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export const basename = (p?: string | null) => (p ? p.split("/").pop() ?? p : "");
