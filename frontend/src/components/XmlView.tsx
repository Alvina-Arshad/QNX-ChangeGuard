import type { ReactNode } from "react";
import type { DiffRow } from "../api/client";
import { cx } from "./ui";

export interface Token { t: "tag" | "attr" | "value" | "comment" | "text" | "punct" | "prefix"; v: string }

/** Tokenise one line of XML for highlighting (display only; never parsed for meaning). */
export function tokenize(line: string): Token[] {
  const out: Token[] = [];
  const re = /(<!--.*?(?:-->|$))|(<\/?)([A-Za-z_][\w.\-]*:)?([A-Za-z_][\w.\-]*)|([A-Za-z_][\w.\-:]*)(=)("[^"]*"|'[^']*')|(\/?>|\?>|<\?xml)|(\s+)|([^<\s][^<]*?(?=\s*(?:<|$)|\s+[A-Za-z_][\w.\-:]*=))/g;
  let m: RegExpExecArray | null;
  let inTag = false;
  while ((m = re.exec(line))) {
    if (m[1]) out.push({ t: "comment", v: m[1] });
    else if (m[2]) {
      inTag = true;
      out.push({ t: "punct", v: m[2] });
      if (m[3]) out.push({ t: "prefix", v: m[3] });
      out.push({ t: "tag", v: m[4] });
    } else if (m[5]) {
      out.push({ t: "attr", v: m[5] }, { t: "punct", v: m[6] }, { t: "value", v: m[7] });
    } else if (m[8]) {
      inTag = !m[8].endsWith(">");
      out.push({ t: "punct", v: m[8] });
    } else if (m[9]) out.push({ t: "punct", v: m[9] });
    else if (m[10]) out.push({ t: inTag ? "punct" : "text", v: m[10] });
    if (m[0] === "") re.lastIndex++;
  }
  return out;
}

const CLS: Record<Token["t"], string> = {
  tag: "text-[var(--syn-tag)]", prefix: "text-[var(--syn-prefix)]", attr: "text-[var(--syn-attr)]", value: "text-[var(--syn-value)]",
  comment: "text-[var(--syn-comment)] italic", text: "text-[var(--syn-text)]", punct: "text-[var(--syn-punct)]",
};

export function XmlLine({ line }: { line: string }) {
  return <>{tokenize(line).map((tk, i) => <span key={i} className={CLS[tk.t]}>{tk.v}</span>)}</>;
}

export function XmlView({ text, highlight, maxHeight = "28rem" }: { text: string; highlight?: Set<number>; maxHeight?: string }) {
  return (
    <pre className="overflow-auto rounded-xl border border-line bg-code py-2 font-mono text-[12px] leading-5" style={{ maxHeight }}>
      {text.split("\n").map((l, i) => (
        <div key={i} className={cx("flex", highlight?.has(i + 1) && "bg-accent/10")}>
          <span className="w-10 shrink-0 select-none pr-3 text-right text-fg-subtle">{i + 1}</span>
          <span className="whitespace-pre"><XmlLine line={l} /></span>
        </div>
      ))}
    </pre>
  );
}

const DEL = "bg-[var(--diff-del)]", ADD = "bg-[var(--diff-add)]", EMPTY = "bg-muted/60";
const ROW_BG: Record<DiffRow["kind"], [string, string]> = {
  equal: ["", ""],
  replace: [DEL, ADD],
  delete: [DEL, EMPTY],
  insert: [EMPTY, ADD],
};

function Side({ no, text, bg, mark }: { no: number | null; text: string | null; bg: string; mark: ReactNode }) {
  return (
    <div className={cx("flex h-5 w-max min-w-full", bg)}>
      <span className="w-9 shrink-0 select-none pr-2 text-right text-fg-subtle">{no ?? ""}</span>
      <span className={cx("w-3 shrink-0 select-none", mark === "−" ? "text-bad" : "text-ok")}>{text !== null ? mark : ""}</span>
      <span className="whitespace-pre pr-3">{text !== null ? <XmlLine line={text} /> : ""}</span>
    </div>
  );
}

function Gap({ label }: { label?: boolean }) {
  return <div className="flex h-6 w-max min-w-full items-center border-y border-line bg-muted px-3 font-sans text-[11px] text-fg-subtle">{label ? "⋯ unchanged lines hidden" : ""}</div>;
}

/**
 * Side-by-side line diff, laid out like a code editor: two equal panes that share one vertical scroll and each
 * scroll horizontally on their own, so a long line never overlaps or hides the other side. Every row has a fixed
 * height, so the two sides stay aligned.
 * With `fill`, it takes the height of its flex parent; otherwise it is limited to `maxHeight`.
 */
export function SideBySideDiff({ rows, changedOnly, labels, maxHeight = "34rem", fill }: {
  rows: DiffRow[]; changedOnly?: boolean; labels?: [ReactNode, ReactNode]; maxHeight?: string; fill?: boolean;
}) {
  const shown = changedOnly ? withContext(rows, 2) : rows.map((r) => ({ row: r, gap: false }));
  const side = (left: boolean) => shown.map(({ row: r, gap }, i) => gap ? <Gap key={i} label={left} /> : left
    ? <Side key={i} no={r.left_no} text={r.left} bg={ROW_BG[r.kind][0]} mark={r.kind === "delete" || r.kind === "replace" ? "−" : ""} />
    : <Side key={i} no={r.right_no} text={r.right} bg={ROW_BG[r.kind][1]} mark={r.kind === "insert" || r.kind === "replace" ? "+" : ""} />);
  return (
    <div className={cx("flex flex-col overflow-hidden rounded-lg border border-line bg-code font-mono text-[12px] leading-5", fill && "min-h-0 flex-1")}
      style={fill ? undefined : { maxHeight }}>
      {labels && (
        <div className="grid shrink-0 grid-cols-2 divide-x divide-line border-b border-line bg-surface font-sans text-[12px] font-medium text-fg-2">
          <div className="truncate px-3 py-1.5">{labels[0]}</div><div className="truncate px-3 py-1.5">{labels[1]}</div>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-2 divide-x divide-line py-1">
          <div className="min-w-0 overflow-x-auto" role="region" aria-label="Baseline lines" tabIndex={0}>{side(true)}</div>
          <div className="min-w-0 overflow-x-auto" role="region" aria-label="Updated lines" tabIndex={0}>{side(false)}</div>
        </div>
      </div>
    </div>
  );
}

function withContext(rows: DiffRow[], ctx: number): { row: DiffRow; gap: boolean }[] {
  const keep = new Set<number>();
  rows.forEach((r, i) => {
    if (r.kind !== "equal") for (let k = i - ctx; k <= i + ctx; k++) if (k >= 0 && k < rows.length) keep.add(k);
  });
  const out: { row: DiffRow; gap: boolean }[] = [];
  let prev = -1;
  [...keep].sort((a, b) => a - b).forEach((i) => {
    if (prev !== -1 && i > prev + 1) out.push({ row: rows[i], gap: true });
    out.push({ row: rows[i], gap: false });
    prev = i;
  });
  if (!out.length) return [];
  return out;
}
