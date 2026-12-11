import { ArrowRight, BookOpen, FlaskConical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { DeltaCategory, DependState, ImpactDelta, ImpactPrediction, Modification, PairAnalysis, WhatIfResult } from "../api/types";
import { DepGraph, GraphLegend } from "../components/DepGraph";
import { WithAnalysis } from "../components/NeedPair";
import {
  Badge, Button, Callout, Card, cx, ErrorState, OutcomeBadge, PageHeader, ProvenanceBadge, Segmented, Select, Skeleton, Tabs, Toggle, type Tone,
} from "../components/ui";
import { useAsync } from "../lib/useAsync";
import { useMedia } from "../lib/useMedia";
import { useWorkspace } from "../state/workspace";

export default function Simulator() {
  return (
    <>
      <PageHeader module="simulator" title="Impact simulator" />
      <WithAnalysis>{(a) => <Body a={a} />}</WithAnalysis>
    </>
  );
}

export const CATEGORY: Record<DeltaCategory, { label: string; tone: Tone }> = {
  newly_affected: { label: "Newly affected", tone: "bad" },
  escalated: { label: "Conditional → certain", tone: "bad" },
  still_affected: { label: "Still affected", tone: "warn" },
  deescalated: { label: "Certain → conditional", tone: "ok" },
  no_longer_affected: { label: "No longer affected", tone: "ok" },
  unaffected: { label: "Unaffected", tone: "muted" },
  added_component: { label: "Added component", tone: "info" },
  removed_component: { label: "Removed component", tone: "info" },
};

const GROUPS: { title: string; cats: DeltaCategory[]; tone: Tone; empty: string }[] = [
  { title: "Newly affected", cats: ["newly_affected", "escalated"], tone: "bad", empty: "Your edits put no additional service at risk." },
  { title: "No longer affected", cats: ["no_longer_affected", "deescalated"], tone: "ok", empty: "Your edits protect no service that was affected." },
  { title: "Still affected", cats: ["still_affected"], tone: "warn", empty: "None." },
  { title: "Unaffected", cats: ["unaffected", "added_component", "removed_component"], tone: "muted", empty: "None." },
];

function Body({ a }: { a: PairAnalysis }) {
  const { sel } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [which, setWhich] = useState<"updated" | "baseline">("updated");
  const cfg = which === "updated" ? a.updated : a.baseline;
  const sha = which === "updated" ? a.diff.updated_sha256 : a.diff.baseline_sha256;
  const names = useMemo(() => Object.keys(cfg.components).sort(), [cfg]);
  const target = params.get("target") && names.includes(params.get("target")!) ? params.get("target")! : names.includes("cg_logger") ? "cg_logger" : names[0] ?? "";
  const op = (params.get("op") === "stop" ? "stop" : "restart") as "restart" | "stop";
  const setP = (k: string, v: string) => setParams((cur) => {
    const n = new URLSearchParams(cur);
    n.set(k, v);
    return n;
  }, { replace: true });
  const [s, setS] = useState(sel.ignoreStateless);
  const [mods, setMods] = useState<Modification[]>([]);
  useEffect(() => {
    setMods([]);
  }, [which]);
  const [tab, setTab] = useState<"changes" | "assumptions">("changes");
  const wide = useMedia("(min-width: 1536px)");

  const res = useAsync(() => api.whatIf(sha, target, op, s, mods), [sha, target, op, s, JSON.stringify(mods)], Boolean(target));
  const r = res.data;

  const addMod = () => {
    const comp = names.find((n) => cfg.components[n].depends.length) ?? names[0];
    const dep = cfg.components[comp]?.depends[0];
    setMods((m) => [...m, dep
      ? { op: "set_state", component: comp, target: dep.target, state: dep.state === "session" ? "stateless" : "session" }
      : { op: "add_dependency", component: names[1] ?? comp, target: names[0], state: "session" }]);
  };

  const newly = r ? r.deltas.filter((d) => GROUPS[0].cats.includes(d.category)).length : 0;
  const conditional = r ? r.hypothetical.components.filter((c) => c.outcome === "possible").length : 0;
  const details = <Details r={r} err={res.error} tab={tab} setTab={setTab} newly={newly} conditional={conditional} column={wide} />;

  return (
    <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[310px_minmax(0,1fr)] 2xl:grid-cols-[330px_minmax(0,1fr)_minmax(340px,0.55fr)]"
      style={{ ["--fill-min" as string]: "460px" }}>
      {/* Controls (and, below 1536 px, the details underneath them) */}
      <div className="min-h-0 space-y-[var(--d-gap)] overflow-auto rounded-xl" aria-label="Simulation controls">
        <Card title="1 · Restart target" subtitle="What would you run on the target?">
          <div className="space-y-3">
            <Select label="Configuration" value={which} onChange={(v) => setWhich(v as "updated" | "baseline")}>
              <option value="updated">Updated · {a.updated.source}</option>
              <option value="baseline">Baseline · {a.baseline.source}</option>
            </Select>
            <Select label="Service" value={target} onChange={(v) => setP("target", v)}>{names.map((n) => <option key={n} value={n}>{n}</option>)}</Select>
            <div className="space-y-1.5">
              <div className="text-[12px] font-medium text-fg-muted">Documented slmctl operation</div>
              <Segmented ariaLabel="Operation" value={op} onChange={(v) => setP("op", v)} options={[{ value: "restart", label: "restart" }, { value: "stop", label: "stop" }]} />
            </div>
            <div>
              <Toggle checked={s} onChange={setS} label={<span>Add <code className="font-mono">-s</code></span>} />
              <p className="mt-1 pl-11 text-[12px] text-fg-muted">“Ignore any stateless dependencies when stopping components.”</p>
            </div>
            <div className="break-all rounded-lg bg-term px-3 py-2 font-mono text-[12px] text-term-fg">
              <span className="text-term-muted">$ </span>slmctl -n /dev/slm-changeguard "{op}{s ? " -s" : ""} {target}"
            </div>
          </div>
        </Card>

        <Card title="2 · What-if edits" subtitle="Applied to an in-memory copy. The stored configuration never changes."
          actions={<ProvenanceBadge kind="hypothetical" />}>
          {mods.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line-strong px-3 py-2.5 text-[13px] text-fg-muted">No edits yet: the prediction uses the configuration as stored.</p>
          ) : (
            <div className="space-y-2.5">
              {mods.map((m, i) => (
                <ModRow key={i} m={m} names={names} cfg={cfg} onChange={(nm) => setMods((all) => all.map((x, k) => (k === i ? nm : x)))}
                  onRemove={() => setMods((all) => all.filter((_, k) => k !== i))} />
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <Button size="sm" icon={<Plus className="size-3.5" />} onClick={addMod}>Add edit</Button>
            {mods.length > 0 && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setMods([])}>Reset</Button>}
          </div>
        </Card>
        {!wide && details}
      </div>

      {/* Before / after and the graph */}
      <div className="flex min-h-0 min-w-0 flex-col gap-[var(--d-gap)]">
        {res.error ? <ErrorState error={res.error} onRetry={res.reload} /> : !r ? <Skeleton className="h-full min-h-[320px]" /> : (
          <>
            {r.cycles.length > 0 && (
              <Callout tone="bad" title="These edits create a circular dependency">
                {r.cycles.map((c) => [...c, c[0]].join(" → ")).join("; ")}. SLM would reject this configuration.
              </Callout>
            )}
            <div className="grid shrink-0 grid-cols-1 items-stretch gap-[var(--d-gap)] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <Outcome title="As configured" p={r.original} kind="static" />
              <div className="hidden items-center sm:flex"><ArrowRight className="size-5 text-fg-subtle" /></div>
              <Outcome title={mods.length ? "With your edits" : "With your edits (none yet)"} p={r.hypothetical} kind="hypothetical" compare={r.original} />
            </div>

            <Card fill className="min-h-[340px] flex-1" bodyClass="flex flex-col gap-2" title="Dependency visualisation" subtitle="The prediction with your edits; the propagation path is animated"
              actions={<span className={cx("hidden rounded-md px-2 py-0.5 font-mono text-[11.5px] md:inline", res.loading ? "text-fg-subtle" : "text-fg-muted")}>{res.loading ? "updating…" : r.hypothetical.command}</span>}>
              <GraphLegend impact />
              <div className="min-h-[260px] flex-1">
                <DepGraph graph={r.graph} impact={r.hypothetical} selected={target} onSelect={(id) => id && setP("target", id)} height="100%" />
              </div>
            </Card>
          </>
        )}
      </div>

      {wide && details}
    </div>
  );
}

function Details({ r, err, tab, setTab, newly, conditional, column }: {
  r?: WhatIfResult; err?: Error; tab: "changes" | "assumptions"; setTab: (t: "changes" | "assumptions") => void; newly: number; conditional: number; column: boolean;
}) {
  return (
      <section aria-label="Prediction details" className={cx("rounded-xl border border-line bg-surface shadow-card", column && "pane")}>
        <Tabs idBase="sim" className="px-[var(--d-pad)] pt-1" value={tab} onChange={setTab} tabs={[
          { value: "changes", label: "What changes", count: r ? newly : undefined, tone: newly ? "bad" : undefined },
          { value: "assumptions", label: "Assumptions", count: r ? conditional : undefined, tone: conditional ? "warn" : undefined },
        ]} />
        <div id="sim-panel" role="tabpanel" aria-labelledby={`sim-tab-${tab}`} tabIndex={0} className={cx("space-y-2.5 px-[var(--d-pad)] py-3", column && "pane-body")}>
          {!r ? (err ? <p className="text-[13px] text-fg-muted">No prediction available.</p> : <Skeleton className="h-40" />)
            : tab === "changes" ? GROUPS.map((g) => <DeltaGroup key={g.title} g={g} deltas={r.deltas} />)
            : <Assumptions p={r.hypothetical} />}
        </div>
      </section>
  );
}

function Outcome({ title, p, kind, compare }: { title: string; p: ImpactPrediction; kind: "static" | "hypothetical"; compare?: ImpactPrediction }) {
  const d = (k: "certain" | "possible") => (compare ? p[k].length - compare[k].length : 0);
  return (
    <section className="animate-fade-in rounded-xl border border-line bg-surface p-[var(--d-pad)] shadow-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-fg">{title}</h2>
        <ProvenanceBadge kind={kind} />
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        <Count n={p.certain.length} delta={d("certain")} label="Will stop" cls="text-bad" />
        <Count n={p.possible.length} delta={d("possible")} label="May stop" cls="text-warn" />
        <Count n={p.unaffected.length} label="Keep running" cls="text-fg-2" />
      </div>
    </section>
  );
}

function Count({ n, label, cls, delta = 0 }: { n: number; label: string; cls: string; delta?: number }) {
  return (
    <div className="rounded-lg bg-muted px-2.5 py-2">
      <div className="flex items-baseline gap-1.5">
        <span key={n} className={cx("animate-fade-in text-[length:var(--d-stat)] font-semibold leading-none tabular-nums", cls)}>{n}</span>
        {delta !== 0 && <span className="text-[12px] font-medium text-fg-muted">{delta > 0 ? `+${delta}` : delta}</span>}
      </div>
      <div className="mt-1 text-[12px] text-fg-muted">{label}</div>
    </div>
  );
}

function DeltaGroup({ g, deltas }: { g: (typeof GROUPS)[number]; deltas: ImpactDelta[] }) {
  const items = deltas.filter((d) => g.cats.includes(d.category));
  return (
    <section className="rounded-lg border border-line p-3">
      <h3 className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-fg">{g.title}<Badge tone={items.length ? g.tone : "muted"}>{items.length}</Badge></h3>
      {items.length === 0 ? <p className="text-[12.5px] text-fg-muted">{g.empty}</p> : (
        <ul className="space-y-2">
          {items.map((d) => (
            <li key={d.name} className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="font-mono text-fg">{d.name}</span>
              {d.category !== "unaffected" && <Badge tone={CATEGORY[d.category].tone}>{CATEGORY[d.category].label}</Badge>}
              <span className="ml-auto flex items-center gap-1.5">
                {d.baseline ? <OutcomeBadge outcome={d.baseline} /> : <span className="text-fg-subtle">—</span>}
                <ArrowRight className="size-3 text-fg-subtle" />
                {d.updated ? <OutcomeBadge outcome={d.updated} /> : <span className="text-fg-subtle">—</span>}
              </span>
              {d.updated_path.length > 0 && (
                <div className="w-full font-mono text-[11px] text-fg-muted">{d.updated_path.map((e) => `${e.dependent} [${e.state}] → ${e.prerequisite}`).join(" · ")}</div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Assumptions({ p }: { p: ImpactPrediction }) {
  const conditional = p.components.filter((c) => c.outcome === "possible");
  return (
    <div>
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg"><BookOpen className="size-4 text-fg-subtle" />Assumptions behind this prediction</h3>
      <p className="mb-2 mt-0.5 text-[12px] text-fg-muted">Certain = affected under every documented reading. Conditional = depends on an open documentation question.</p>
      <ul className="space-y-1.5 text-[13px] text-fg-2">
        {p.assumptions.map((x, i) => <li key={i} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" />{x}</li>)}
      </ul>
      {conditional.length > 0 && (
        <div className="mt-4 space-y-2">
          {conditional.map((c) => (
            <div key={c.name} className="rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono font-medium text-fg">{c.name}</span><OutcomeBadge outcome="possible" />
                {c.question_ids.map((q) => <Badge key={q} tone="muted">{q}</Badge>)}</div>
              {c.conditions.map((x, i) => <p key={i} className="mt-1 text-fg-2">{x}</p>)}
            </div>
          ))}
          <Link to="/validation?tab=uncertainty" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
            <FlaskConical className="size-3.5" /> How these questions are tested on QNX
          </Link>
        </div>
      )}
    </div>
  );
}

function ModRow({ m, names, cfg, onChange, onRemove }: {
  m: Modification; names: string[]; cfg: PairAnalysis["updated"]; onChange: (m: Modification) => void; onRemove: () => void;
}) {
  const deps = cfg.components[m.component]?.depends.map((d) => d.target) ?? [];
  const targets = m.op === "add_dependency" ? names.filter((n) => n !== m.component && !deps.includes(n)) : deps;
  const fixTarget = (next: Modification): Modification => {
    const d2 = cfg.components[next.component]?.depends.map((d) => d.target) ?? [];
    const t2 = next.op === "add_dependency" ? names.filter((n) => n !== next.component && !d2.includes(n)) : d2;
    return t2.includes(next.target) ? next : { ...next, target: t2[0] ?? "" };
  };
  return (
    <div className="space-y-2.5 rounded-xl border border-hypo/25 bg-hypo/[0.05] p-3">
      <div className="flex items-end gap-2">
        <Select className="flex-1" label="Edit" value={m.op} onChange={(v) => onChange(fixTarget({ ...m, op: v as Modification["op"] }))}>
          <option value="set_state">Change dependency type</option>
          <option value="add_dependency">Add dependency</option>
          <option value="remove_dependency">Remove dependency</option>
        </Select>
        <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={onRemove} title="Remove this edit" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select label="Service" value={m.component} onChange={(v) => onChange(fixTarget({ ...m, component: v }))}>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
        <Select label="Depends on" value={m.target} onChange={(v) => onChange({ ...m, target: v })}>
          {targets.length === 0 && <option value="">(none available)</option>}
          {targets.map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
      </div>
      {m.op !== "remove_dependency" && (
        <Select label="Dependency type" value={m.state} onChange={(v) => onChange({ ...m, state: v as DependState })}>
          <option value="session">session</option><option value="stateless">stateless</option><option value="unspecified">no state attribute</option>
        </Select>
      )}
    </div>
  );
}
