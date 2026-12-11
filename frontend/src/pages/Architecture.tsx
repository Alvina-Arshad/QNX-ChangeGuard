import { ArrowRight, MousePointerClick, PanelRightClose, PanelRightOpen, Play, Square, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { GraphPayload, ImpactPrediction, PairAnalysis } from "../api/types";
import { DepGraph, GraphLegend, useEdgeColors } from "../components/DepGraph";
import { WithAnalysis } from "../components/NeedPair";
import {
  Badge, Button, Callout, cx, ErrorState, Mono, OutcomeBadge, PageHeader, ProvenanceBadge, Segmented, Skeleton, Toggle,
} from "../components/ui";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

type View = "updated" | "baseline" | "compare";
const INSPECTOR_KEY = "changeguard.inspector";

export default function Architecture() {
  return (
    <>
      <PageHeader module="architecture" title="Service architecture" />
      <WithAnalysis>{(a) => <Body a={a} />}</WithAnalysis>
    </>
  );
}

function useParam<T extends string>(key: string, fallback: T): [T, (v: T | undefined) => void] {
  const [p, setP] = useSearchParams();
  const v = (p.get(key) as T | null) ?? fallback;
  const set = (nv: T | undefined) => setP((cur) => {
    const n = new URLSearchParams(cur);
    if (nv === undefined || nv === fallback) n.delete(key);
    else n.set(key, nv);
    return n;
  }, { replace: true });
  return [v, set];
}

function Body({ a }: { a: PairAnalysis }) {
  const { sel } = useWorkspace();
  const [view, setView] = useParam<View>("view", "updated");
  const [selectedRaw, setSelected] = useParam<string>("c", "");
  const [simulate, setSimulate] = useParam<"0" | "1">("simulate", "0");
  const [op, setOp] = useParam<"restart" | "stop">("op", "restart");
  const [labels, setLabels] = useParam<"1" | "0">("labels", "1");
  const selected = selectedRaw || undefined;
  const changed = new Set(a.diff.changes.map((c) => c.component ?? ""));
  const sim = simulate === "1" && !!selected;

  const inB = !!selected && !!a.baseline.components[selected];
  const inU = !!selected && !!a.updated.components[selected];
  const bImp = useAsync(() => api.impact(a.diff.baseline_sha256, selected!, op, sel.ignoreStateless), [selected, op, sel.ignoreStateless, a.diff.baseline_sha256], inB);
  const uImp = useAsync(() => api.impact(a.diff.updated_sha256, selected!, op, sel.ignoreStateless), [selected, op, sel.ignoreStateless, a.diff.updated_sha256], inU);

  const focus = view === "baseline" ? { graph: a.baseline_graph, imp: bImp, name: a.baseline.source } : { graph: a.updated_graph, imp: uImp, name: a.updated.source };
  const panes: { key: "baseline" | "updated"; graph: GraphPayload; impact?: ImpactPrediction; title: string }[] = view === "compare"
    ? [{ key: "baseline", graph: a.baseline_graph, impact: bImp.data, title: `Baseline · ${a.baseline.source}` }, { key: "updated", graph: a.updated_graph, impact: uImp.data, title: `Updated · ${a.updated.source}` }]
    : [{ key: view, graph: focus.graph, impact: focus.imp.data, title: focus.name }];
  const cycles = [...a.baseline_graph.cycles, ...a.updated_graph.cycles];
  const [inspector, setInspectorState] = useState(() => localStorage.getItem(INSPECTOR_KEY) !== "hidden");
  const setInspector = (v: boolean) => {
    try {
      localStorage.setItem(INSPECTOR_KEY, v ? "shown" : "hidden");
    } catch { /* private mode */ }
    setInspectorState(v);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Segmented ariaLabel="Architecture version" value={view} onChange={(v) => setView(v)} options={[
          { value: "updated", label: "Updated" }, { value: "baseline", label: "Baseline" }, { value: "compare", label: "Side by side" }]} />
        <Toggle checked={labels === "1"} onChange={(v) => setLabels(v ? "1" : "0")} label="Edge labels" />
        <div className="ml-auto flex items-center gap-2">
          <ProvenanceBadge kind="static" />
          <Button size="sm" variant="ghost" onClick={() => setInspector(!inspector)} aria-expanded={inspector} aria-controls="arch-inspector"
            icon={inspector ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />}>
            {inspector ? "Hide inspector" : "Show inspector"}
          </Button>
        </div>
      </div>
      <GraphLegend impact={sim} />
      {cycles.length > 0 && (
        <Callout tone="bad" title="Circular dependency">
          {a.updated_graph.cycles.map((c) => [...c, c[0]].join(" → ")).join("; ") || "Only in the baseline."} SLM reports circular dependencies as an error, so these services have no start order.
        </Callout>
      )}

      <div className={cx("ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)]", inspector && "lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]")}
        style={{ ["--fill-min" as string]: "420px" }}>
        <div className={cx("grid min-h-0 min-w-0 gap-[var(--d-gap)]", view === "compare" ? (inspector ? "grid-rows-2 2xl:grid-cols-2 2xl:grid-rows-1" : "grid-rows-2 xl:grid-cols-2 xl:grid-rows-1") : "grid-rows-1")}>
          {panes.map((p) => (
            <div key={p.key} className={cx("min-h-0 min-w-0", view === "compare" ? "h-[440px] lg:h-full" : "h-[60vh] min-h-[420px] lg:h-full lg:min-h-0")}>
              <DepGraph graph={p.graph} impact={sim ? p.impact : undefined} selected={selected} onSelect={(id) => setSelected(id)}
                changed={p.key === "updated" ? changed : undefined} showLabels={labels === "1"} minimap={view !== "compare"} height="100%"
                overlay={<span className="rounded-md border border-line bg-surface/90 px-2 py-1 font-mono text-[11.5px] text-fg-2 shadow-card">{p.title}</span>} />
            </div>
          ))}
        </div>
        {inspector && (
          <aside id="arch-inspector" className="pane animate-fade-in rounded-xl border border-line bg-surface shadow-card" aria-label="Component inspector">
            <div className="pane-body space-y-4 p-[var(--d-pad)]">
              {!selected ? <NoSelection graph={focus.graph} onSelect={(id) => setSelected(id)} /> : (
                <Inspector graph={focus.graph} id={selected} changed={changed.has(selected)} imp={focus.imp} op={op} setOp={(v) => setOp(v)}
                  simulate={sim} setSimulate={(v) => setSimulate(v ? "1" : "0")} onSelect={(id) => setSelected(id)} />
              )}
            </div>
          </aside>
        )}
      </div>
    </>
  );
}

function NoSelection({ graph, onSelect }: { graph: GraphPayload; onSelect: (id: string) => void }) {
  return (
    <div>
      <div className="flex items-center gap-2 text-[14px] font-semibold text-fg"><MousePointerClick className="size-4 text-module" /> Select a service</div>
      <p className="mt-1 text-[13px] text-fg-muted">Click a node on the canvas, or pick one here, to see its configuration, what depends on it and what a restart would take down.</p>
      <ul className="mt-3 space-y-1">
        {[...graph.nodes].sort((x, y) => y.dependents.length - x.dependents.length || x.id.localeCompare(y.id)).map((n) => (
          <li key={n.id}>
            <button onClick={() => onSelect(n.id)} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-muted">
              <span className="font-mono text-[12.5px] text-fg">{n.id}</span>
              <span className="text-[12px] text-fg-muted">{n.dependents.length} dependent{n.dependents.length === 1 ? "" : "s"}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Inspector({ graph, id, changed, imp, op, setOp, simulate, setSimulate, onSelect }: {
  graph: GraphPayload; id: string; changed: boolean; imp: { data?: ImpactPrediction; error?: Error; loading: boolean };
  op: "restart" | "stop"; setOp: (v: "restart" | "stop") => void; simulate: boolean; setSimulate: (v: boolean) => void; onSelect: (id: string) => void;
}) {
  const edgeCol = useEdgeColors();
  const n = graph.nodes.find((x) => x.id === id);
  if (!n) return <p className="text-[13px] text-fg-muted"><Mono>{id}</Mono> does not exist in this version of the configuration.</p>;
  const deps = graph.edges.filter((e) => e.source === id);
  const dependents = graph.edges.filter((e) => e.target === id);
  const p = imp.data;
  return (
    <>
      <div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[16px] font-semibold text-fg">{n.id}</span>
          {changed && <Badge tone="warn">changed</Badge>}
          {n.missing && <Badge tone="bad">not defined</Badge>}
        </div>
        {!n.missing && <div className="mt-0.5 truncate font-mono text-[12px] text-fg-muted">{n.command}{n.args ? ` ${n.args}` : ""}</div>}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Tile label="Direct dependents" value={dependents.length} />
        <Tile label={`Transitive ${op} impact`} value={imp.loading ? "…" : p ? `${p.certain.length}${p.possible.length ? ` + ${p.possible.length}` : ""}` : "—"}
          hint={p ? (p.possible.length ? "certain + conditional" : "certain") : undefined} />
      </div>

      <div className="rounded-xl bg-muted p-3">
        <div className="flex items-center justify-between gap-2">
          <Segmented ariaLabel="Operation" value={op} onChange={setOp} options={[{ value: "restart", label: "restart" }, { value: "stop", label: "stop" }]} />
          <Button size="sm" variant={simulate ? "secondary" : "primary"} icon={simulate ? <Square className="size-3.5" /> : <Play className="size-3.5" />} onClick={() => setSimulate(!simulate)}>
            {simulate ? "Clear" : `Simulate ${op}`}
          </Button>
        </div>
        {p && <div className="mt-2 font-mono text-[11.5px] text-fg-muted">{p.command}</div>}
      </div>

      {imp.error && <ErrorState error={imp.error} />}
      {simulate && (imp.loading && !p ? <Skeleton className="h-24" /> : p && (
        <section>
          <h3 className="mb-2 flex items-center justify-between text-[12px] font-semibold uppercase tracking-wider text-fg-muted">
            Predicted impact <ProvenanceBadge kind="static" />
          </h3>
          {p.certain.length + p.possible.length === 0 ? <p className="text-[13px] text-fg-muted">Only {id} itself is affected.</p> : (
            <ul className="space-y-2">
              {p.components.filter((c) => c.outcome === "certain" || c.outcome === "possible").map((c) => (
                <li key={c.name} className="rounded-lg border border-line p-2.5">
                  <div className="flex items-center justify-between gap-2"><span className="font-mono text-[12.5px] text-fg">{c.name}</span><OutcomeBadge outcome={c.outcome} /></div>
                  <div className="mt-1 font-mono text-[11px] leading-relaxed text-fg-muted">{[p.target, ...c.path.map((e) => `${e.dependent} [${e.state}]`)].join(" ← ")}</div>
                  {c.conditions.map((x, k) => <div key={k} className="mt-1 text-[11.5px] text-warn">{x}</div>)}
                </li>
              ))}
            </ul>
          )}
          <Link to={`/simulator?target=${encodeURIComponent(id)}&op=${op}`} className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
            <Zap className="size-3.5" /> Try a what-if edit in the impact simulator <ArrowRight className="size-3.5" />
          </Link>
        </section>
      ))}

      {!n.missing && (
        <section>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-fg-muted">Configuration</h3>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[12.5px]">
            <dt className="text-fg-muted">Priority</dt><dd className="font-mono text-fg-2">{n.priority ?? "default"}</dd>
            <dt className="text-fg-muted">Ready when</dt><dd className="break-all font-mono text-fg-2">{n.waitfor ? `${n.waitfor.wait} ${n.waitfor.data ?? ""}` : "started (no waitfor)"}</dd>
            <dt className="text-fg-muted">Recovery</dt><dd className="font-mono text-fg-2">{n.repair ?? "default (slm -r)"}</dd>
            <dt className="text-fg-muted">Start layer</dt><dd className="text-fg-2">{n.layer ?? "none (cycle)"}</dd>
            {n.line && <><dt className="text-fg-muted">Defined at</dt><dd className="text-fg-2">line {n.line}</dd></>}
          </dl>
        </section>
      )}

      <Rel title="Depends on" edges={deps.map((e) => ({ other: e.target, state: e.state, text: e.explanation }))} onSelect={onSelect} color={edgeCol} />
      <Rel title="Depended on by" edges={dependents.map((e) => ({ other: e.source, state: e.state, text: e.explanation }))} onSelect={onSelect} color={edgeCol} />
    </>
  );
}

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="text-[11.5px] font-medium text-fg-muted">{label}</div>
      <div className="mt-1 text-[22px] font-semibold tabular-nums text-fg">{value}</div>
      {hint && <div className="text-[11px] text-fg-subtle">{hint}</div>}
    </div>
  );
}

function Rel({ title, edges, onSelect, color }: { title: string; edges: { other: string; state: string; text: string }[]; onSelect: (id: string) => void; color: Record<string, string> }) {
  return (
    <section>
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-fg-muted">{title} ({edges.length})</h3>
      {edges.length === 0 ? <p className="text-[13px] text-fg-subtle">None</p> : (
        <ul className="space-y-2">
          {edges.map((e) => (
            <li key={e.other}>
              <div className="flex items-center gap-2">
                <button onClick={() => onSelect(e.other)} className="font-mono text-[12.5px] font-medium text-accent hover:underline">{e.other}</button>
                <span className="inline-flex items-center gap-1 text-[11.5px] text-fg-muted">
                  <i className="h-0.5 w-3 rounded" style={{ background: color[e.state] ?? color.unspecified }} />{e.state === "unspecified" ? "no state" : e.state}
                </span>
              </div>
              <p className="text-[12px] leading-snug text-fg-muted">{e.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
