import { ArrowRight, Code2, FileDiff, Lightbulb, ListTree, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type DiffRow } from "../api/client";
import type { Change, Component, Issue, PairAnalysis } from "../api/types";
import { WithAnalysis } from "../components/NeedPair";
import { SideBySideDiff } from "../components/XmlView";
import {
  Badge, Card, cx, EmptyState, ErrorState, PageHeader, ProvenanceBadge, Segmented, Skeleton, Tabs, Toggle, type Tone,
} from "../components/ui";
import { fmtValue, short } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useMedia } from "../lib/useMedia";

export default function Review() {
  return (
    <>
      <PageHeader module="review" title="Configuration review" />
      <WithAnalysis>{(a) => <Body a={a} />}</WithAnalysis>
    </>
  );
}

const SIG_TONE: Record<Change["significance"], Tone> = { high: "bad", medium: "warn", low: "muted" };
const ALL = "__all__";

type Status = "added" | "removed" | "modified" | "unchanged";

function Body({ a }: { a: PairAnalysis }) {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const view = (params.get("view") === "xml" ? "xml" : "structured") as "structured" | "xml";

  const comps = useMemo(() => {
    const names = [...new Set([...Object.keys(a.baseline.components), ...Object.keys(a.updated.components)])].sort();
    return names.map((name) => {
      const changes = a.diff.changes.filter((c) => c.component === name);
      const status: Status = !a.baseline.components[name] ? "added" : !a.updated.components[name] ? "removed" : changes.length ? "modified" : "unchanged";
      return { name, changes, status };
    });
  }, [a]);
  const selected = params.get("c") ?? ALL;
  const select = (c: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (c === ALL) n.delete("c");
    else n.set("c", c);
    return n;
  }, { replace: true });
  const setView = (v: "structured" | "xml") => setParams((p) => {
    const n = new URLSearchParams(p);
    n.set("view", v);
    return n;
  }, { replace: true });

  const s = a.diff.summary;
  const list = comps.filter((c) => (!changedOnly || c.status !== "unchanged") && c.name.toLowerCase().includes(q.toLowerCase()));
  const current = comps.find((c) => c.name === selected);
  const wide = useMedia("(min-width: 1536px)");

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="warn" n={s.modified ?? 0} label="modified" />
        <Pill tone="ok" n={s.added ?? 0} label="added" />
        <Pill tone="bad" n={s.removed ?? 0} label="removed" />
        <Pill tone="info" n={a.diff.changes.length} label="changes" />
        <span className="hidden text-[12.5px] text-fg-muted md:inline">
          <span className="font-mono">{a.baseline.source}</span> <span className="text-fg-subtle">{short(a.baseline.sha256, 7)}</span>
          {" → "}<span className="font-mono">{a.updated.source}</span> <span className="text-fg-subtle">{short(a.updated.sha256, 7)}</span>
        </span>
        <div className="ml-auto flex items-center gap-2">
          <ProvenanceBadge kind="static" />
          <Segmented ariaLabel="Review view" value={view} onChange={setView} options={[
            { value: "structured", label: <span className="inline-flex items-center gap-1.5"><ListTree className="size-3.5" />Structured</span> },
            { value: "xml", label: <span className="inline-flex items-center gap-1.5"><Code2 className="size-3.5" />XML</span> },
          ]} />
        </div>
      </div>

      <div className={cx("ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[220px_minmax(0,1fr)]",
        // Diagnostics get their own column only when the screen is wide enough; otherwise they follow the review.
        wide && "2xl:grid-cols-[240px_minmax(0,1fr)_320px]")}
        style={{ ["--fill-min" as string]: "360px" }}>
        <aside className="pane rounded-xl border border-line bg-surface shadow-card" aria-label="Components">
          <div className="shrink-0 border-b border-line p-2.5">
            <label className="flex items-center gap-2 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5">
              <Search className="size-3.5 text-fg-subtle" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter components" aria-label="Filter components"
                className="w-full bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:outline-none" />
            </label>
            <div className="mt-2"><Toggle checked={changedOnly} onChange={setChangedOnly} label="Changed only" /></div>
          </div>
          <ul className="pane-body max-h-[50vh] p-1.5 lg:max-h-none">
            <li>
              <SideItem active={selected === ALL} onClick={() => select(ALL)} label="All changes" count={a.diff.changes.length} />
            </li>
            <li className="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">Components</li>
            {list.map((c) => (
              <li key={c.name}>
                <SideItem active={selected === c.name} onClick={() => select(c.name)} label={c.name} mono status={c.status} count={c.changes.length || undefined} />
              </li>
            ))}
            {list.length === 0 && <li className="px-2.5 py-3 text-[13px] text-fg-muted">No components match.</li>}
          </ul>
        </aside>

        <div className={cx("min-h-0 min-w-0 space-y-[var(--d-gap)] rounded-xl", view === "xml" ? "flex flex-col" : "overflow-auto")} role="region" aria-label="Review details" tabIndex={0}>
          {view === "xml" ? <XmlPane a={a} component={current?.name} />
            : current ? <ComponentReview a={a} name={current.name} status={current.status} changes={current.changes} /> : <AllChanges a={a} onSelect={select} />}
          {!wide && <Issues a={a} capped={view === "xml"} />}
        </div>
        {wide && <Issues a={a} column />}
      </div>
    </>
  );
}

function Pill({ tone, n, label }: { tone: Tone; n: number; label: string }) {
  return <Badge tone={n ? tone : "muted"} className="px-2.5 py-1 text-[12.5px]"><span className="font-semibold tabular-nums">{n}</span> {label}</Badge>;
}

const STATUS_DOT: Record<Status, string> = { added: "bg-ok", removed: "bg-bad", modified: "bg-warn", unchanged: "bg-line-strong" };

function SideItem({ active, onClick, label, count, mono, status }: { active: boolean; onClick: () => void; label: string; count?: number; mono?: boolean; status?: Status }) {
  return (
    <button onClick={onClick} aria-current={active || undefined}
      className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors",
        active ? "bg-module/10 text-fg" : "text-fg-2 hover:bg-muted")}>
      {status && <span className={cx("size-2 shrink-0 rounded-full", STATUS_DOT[status])} title={status} />}
      <span className={cx("flex-1 truncate", mono && "font-mono text-[12.5px]", active && "font-medium")}>{label}</span>
      {count !== undefined && <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-fg-muted">{count}</span>}
    </button>
  );
}

/** Link to the architecture view that explains a change: for a dependency, restart the prerequisite. */
function pathLink(c: Change): string | null {
  if (c.scope === "dependency") {
    const t = (c.after ?? c.before) as { target?: string } | null;
    if (t?.target) return `/architecture?c=${encodeURIComponent(t.target)}&simulate=1`;
  }
  return c.component ? `/architecture?c=${encodeURIComponent(c.component)}` : null;
}

function ChangeCard({ c, showComponent, onSelect }: { c: Change; showComponent?: boolean; onSelect?: (n: string) => void }) {
  const link = pathLink(c);
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={SIG_TONE[c.significance]}>{c.significance} significance</Badge>
        {showComponent && c.component && (
          <button onClick={() => onSelect?.(c.component!)} className="font-mono text-[13px] font-medium text-fg hover:text-accent hover:underline">{c.component}</button>
        )}
        <span className="text-[13px] text-fg-2">{c.kind} <span className="font-medium text-fg">{c.field ?? c.scope}</span></span>
        {(c.line_before || c.line_after) && <span className="ml-auto text-[11.5px] text-fg-subtle">line {c.line_before ?? "—"} → {c.line_after ?? "—"}</span>}
      </div>
      <div className="mt-2.5 grid grid-cols-1 overflow-hidden rounded-lg border border-line font-mono text-[12.5px] sm:grid-cols-2">
        <div className="bg-[var(--diff-del)] px-3 py-2"><span className="mr-2 font-sans text-[11px] font-medium text-fg-muted">Baseline</span><span className="break-words text-fg">{fmtValue(c.before)}</span></div>
        <div className="border-t border-line bg-[var(--diff-add)] px-3 py-2 sm:border-l sm:border-t-0"><span className="mr-2 font-sans text-[11px] font-medium text-fg-muted">Updated</span><span className="break-words text-fg">{fmtValue(c.after)}</span></div>
      </div>
      <div className="mt-2.5 flex gap-2.5 rounded-lg bg-muted px-3 py-2 text-[13px]">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-warn" />
        <div className="min-w-0">
          <div className="font-medium text-fg">Why this change matters</div>
          <p className="text-fg-2">{c.note}</p>
          {link && (
            <Link to={link} className="mt-1 inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
              Inspect the supporting dependency path <ArrowRight className="size-3.5" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function AllChanges({ a, onSelect }: { a: PairAnalysis; onSelect: (n: string) => void }) {
  const [sig, setSig] = useState<"all" | Change["significance"]>("all");
  const rank = (s: string) => ({ high: 0, medium: 1, low: 2 })[s] ?? 3;
  const shown = [...a.diff.changes].filter((c) => sig === "all" || c.significance === sig).sort((x, y) => rank(x.significance) - rank(y.significance));
  return (
    <Card title="All changes" subtitle="Most significant first. Select a component to review it in detail."
      actions={<Segmented ariaLabel="Significance" value={sig} onChange={setSig} options={[
        { value: "all", label: "All" }, { value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]} />}>
      {a.diff.changes.length === 0 ? <EmptyState icon={<FileDiff className="size-6" />} title="No semantic differences">The two configurations define the same components with the same settings.</EmptyState>
        : shown.length === 0 ? <p className="text-sm text-fg-muted">No changes at this significance.</p>
        : <div className="space-y-2.5">{shown.map((c, i) => <ChangeCard key={i} c={c} showComponent onSelect={onSelect} />)}</div>}
    </Card>
  );
}

const FIELDS: [string, (c: Component) => string][] = [
  ["command", (c) => c.command ?? "—"],
  ["launch", (c) => c.launch.join(" ") || "—"],
  ["args", (c) => c.args ?? "—"],
  ["depends", (c) => c.depends.map((d) => `${d.target} (${d.state})`).join(", ") || "—"],
  ["priority", (c) => c.priority ? `${c.priority.raw}${c.priority.policy ? ` · ${c.priority.policy}` : ""}` : "default"],
  ["waitfor", (c) => c.waitfor ? `${c.waitfor.wait} ${c.waitfor.data ?? ""}${c.waitfor.polltime ? ` (poll ${c.waitfor.polltime})` : ""}` : "none"],
  ["repair", (c) => c.repair ? `${c.repair.mode}${c.repair.backoff_s !== null ? ` · backoff ${c.repair.backoff_s}s` : ""}` : "default (slm -r)"],
  ["stop", (c) => c.stop ? `${c.stop.signal ?? "SIGTERM"}${c.stop.timeout_ms ? ` · ${c.stop.timeout_ms} ms` : ""}` : "SIGTERM (default)"],
  ["runmask", (c) => c.runmask ?? "—"],
  ["user", (c) => c.user ?? "—"],
  ["envvars", (c) => c.envvars.join(" ") || "—"],
];

function ComponentReview({ a, name, status, changes }: { a: PairAnalysis; name: string; status: Status; changes: Change[] }) {
  const base = a.baseline.components[name];
  const upd = a.updated.components[name];
  const [all, setAll] = useState(false);
  const rows = FIELDS.map(([f, get]) => ({ f, b: base ? get(base) : "—", u: upd ? get(upd) : "—" })).map((r) => ({ ...r, diff: r.b !== r.u }));
  return (
    <>
      <Card title={<span className="flex items-center gap-2 font-mono">{name}
        <Badge tone={status === "added" ? "ok" : status === "removed" ? "bad" : status === "modified" ? "warn" : "muted"}>{status}</Badge></span>}
        subtitle={`Defined at line ${base?.line ?? "—"} in the baseline and line ${upd?.line ?? "—"} in the updated file`}
        actions={<Link to={`/architecture?c=${encodeURIComponent(name)}`} className="text-[12.5px] font-medium text-accent hover:underline">View in architecture</Link>}>
        {changes.length === 0 ? <p className="text-[13px] text-fg-muted">No semantic changes in this component.</p> : (
          <div className="space-y-3">{changes.map((c, i) => <ChangeCard key={i} c={c} />)}</div>
        )}
      </Card>
      <Card title="Structural comparison" subtitle="Every modelled SLM field, side by side"
        actions={<Toggle checked={all} onChange={setAll} label="Show unchanged fields" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wider text-fg-muted">
                <th className="w-32 py-2 pr-3 font-medium">Field</th><th className="py-2 pr-3 font-medium">Baseline</th><th className="py-2 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.filter((r) => all || r.diff).map((r) => (
                <tr key={r.f} className="align-top">
                  <td className="py-2 pr-3 font-medium text-fg-2">{r.f}{r.diff && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-warn align-middle" />}</td>
                  <td className={cx("py-2 pr-3 font-mono text-[12px] break-words", r.diff ? "text-fg-2" : "text-fg-muted")}>
                    {r.diff ? <span className="rounded bg-[var(--diff-del)] px-1">{r.b}</span> : r.b}
                  </td>
                  <td className={cx("py-2 font-mono text-[12px] break-words", r.diff ? "text-fg" : "text-fg-muted")}>
                    {r.diff ? <span className="rounded bg-[var(--diff-add)] px-1">{r.u}</span> : r.u}
                  </td>
                </tr>
              ))}
              {!all && !rows.some((r) => r.diff) && <tr><td colSpan={3} className="py-3 text-fg-muted">No field differs. Turn on “Show unchanged fields” to see the full definition.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/** Line range [start, end) of each component in a file, from the parser's start lines. */
function ranges(cfg: PairAnalysis["baseline"]): Map<string, [number, number]> {
  const starts = Object.values(cfg.components).filter((c) => c.line).map((c) => [c.name, c.line!] as const).sort((x, y) => x[1] - y[1]);
  const m = new Map<string, [number, number]>();
  starts.forEach(([n, l], i) => m.set(n, [l, starts[i + 1]?.[1] ?? Infinity]));
  return m;
}

function XmlPane({ a, component }: { a: PairAnalysis; component?: string }) {
  const [changedOnly, setChangedOnly] = useState(!component);
  const d = useAsync(() => api.textDiff(a.diff.baseline_sha256, a.diff.updated_sha256), [a.diff.baseline_sha256, a.diff.updated_sha256]);
  const rows = useMemo<DiffRow[] | undefined>(() => {
    if (!d.data) return undefined;
    if (!component) return d.data.rows;
    const br = ranges(a.baseline).get(component);
    const ur = ranges(a.updated).get(component);
    const inR = (n: number | null, r?: [number, number]) => n !== null && !!r && n >= r[0] && n < r[1];
    return d.data.rows.filter((r) => inR(r.left_no, br) || inR(r.right_no, ur));
  }, [d.data, component, a]);
  return (
    <Card fill className="min-h-[300px] flex-1" bodyClass="flex flex-col" title={component ? <span className="font-mono">{component}</span> : "Side-by-side XML"}
      subtitle={component ? "Raw XML of this component, with SLM-aware highlighting" : "Line diff of the original files"}
      actions={<Toggle checked={changedOnly} onChange={setChangedOnly} label="Changed lines only" />}>
      {d.loading ? <Skeleton className="h-72" /> : d.error ? <ErrorState error={d.error} onRetry={d.reload} /> : rows ? (
        rows.length ? <SideBySideDiff rows={rows} changedOnly={changedOnly} maxHeight="70vh" fill
          labels={[<><span className="text-fg-muted">Baseline · </span><span className="font-mono">{a.baseline.source}</span></>, <><span className="text-fg-muted">Updated · </span><span className="font-mono">{a.updated.source}</span></>]} />
          : <p className="text-sm text-fg-muted">No XML lines were attributed to this component.</p>
      ) : null}
    </Card>
  );
}

function Issues({ a, column, capped }: { a: PairAnalysis; column?: boolean; capped?: boolean }) {
  const [tab, setTab] = useState<"new" | "resolved" | "persisting">("new");
  const sets = { new: a.diff.issues.new, resolved: a.diff.issues.resolved, persisting: a.diff.issues.persisting };
  const empty = { new: "The update introduces no new diagnostics.", resolved: "No baseline diagnostics were fixed.", persisting: "No diagnostics carried over from the baseline." };
  return (
    <Card fill={column || capped} className={column ? undefined : capped ? "max-h-[32vh] shrink-0" : "shrink-0"} title="Diagnostics" subtitle="From the secure parser and the SLM model">
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: "new", label: "New", count: sets.new.length }, { value: "resolved", label: "Fixed", count: sets.resolved.length },
        { value: "persisting", label: "Persisting", count: sets.persisting.length }]} />
      <div className="pt-3">
        {sets[tab].length === 0 ? <p className="text-[13px] text-fg-muted">{empty[tab]}</p> : <IssueList issues={sets[tab]} />}
      </div>
    </Card>
  );
}

function IssueList({ issues }: { issues: Issue[] }) {
  return (
    <ul className="space-y-2.5">
      {issues.map((i, k) => (
        <li key={k} className="text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={i.severity === "error" ? "bad" : i.severity === "warning" ? "warn" : "info"}>{i.severity}</Badge>
            <span className="font-mono text-[12px] text-fg-2">{i.code}</span>
            {i.component && <span className="font-mono text-[12px] text-fg-muted">{i.component}</span>}
            {i.line ? <span className="text-[12px] text-fg-subtle">line {i.line}</span> : null}
            {i.unsupported && <Badge tone="muted">unsupported construct</Badge>}
          </div>
          <p className="mt-0.5 text-fg-muted">{i.message}</p>
        </li>
      ))}
    </ul>
  );
}
