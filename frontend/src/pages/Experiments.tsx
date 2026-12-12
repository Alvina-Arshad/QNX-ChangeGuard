import { FlaskConical, GitCompareArrows, History, Network, Timer } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { AccuracyBlock, Classification, Comparison, Condition, ConditionComponent, ExperimentsResponse, PathEdge, TimelineEvent } from "../api/types";
import { Badge, Callout, Card, cx, EmptyState, ErrorState, KV, Mono, OutcomeBadge, Segmented, Skeleton, Table, Td, type Tone } from "../components/ui";
import { short } from "../lib/format";
import { useAsync } from "../lib/useAsync";

/**
 * Experiment programme: every planned condition with the predictions recorded before it ran, what the QNX target
 * actually did (repeatability across runs), pairwise comparisons, propagation and timelines. Rendered only from
 * GET /api/experiments; a condition without imported runtime evidence is shown as "not run", never filled in.
 */

const CLASS: Record<Classification, { tone: Tone; label: string; hint: string }> = {
  confirmed: { tone: "ok", label: "Confirmed", hint: "The model made a firm prediction and every run matched it." },
  conditional_observed: { tone: "violet", label: "Conditional, observed", hint: "The model said 'may go down' (an open documentation question); the runs show what happened for this configuration." },
  unexpected: { tone: "bad", label: "Unexpected", hint: "At least one run contradicted a firm prediction." },
  inconclusive: { tone: "warn", label: "Inconclusive", hint: "The evidence does not show clearly what happened in at least one run." },
  not_run: { tone: "muted", label: "Not run", hint: "No runtime evidence imported for this condition yet. The prediction was recorded in advance." },
};

const EFFECT: Record<string, string> = { restarted: "restarted", stopped: "stopped", not_restarted: "kept running", inconclusive: "inconclusive", absent: "absent", started: "started" };

function observedText(o: Record<string, number>) {
  const n = Object.values(o).reduce((a, b) => a + b, 0);
  return Object.entries(o).map(([k, v]) => `${EFFECT[k] ?? k} ${v}/${n}`).join(", ");
}
function isAffected(o: Record<string, number> | null | undefined) {
  if (!o || !Object.keys(o).length) return null;
  return Object.keys(o).every((k) => k === "restarted" || k === "stopped") ? true
    : Object.keys(o).every((k) => k === "not_restarted") ? false : null;
}

export function ExperimentsTab({ onOpenRun }: { onOpenRun: (fp: string, model: string) => void }) {
  const r = useAsync(() => api.experiments(), []);
  const [model, setModel] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  if (r.loading && !r.data) return <Skeleton className="h-96" />;
  if (r.error) return <ErrorState error={r.error} onRetry={r.reload} />;
  const d = r.data;
  if (!d || !d.conditions.length) {
    return <EmptyState icon={<FlaskConical className="size-5" />} title="No experiment plan found">The API found no qnx/experiments/plan.tsv.</EmptyState>;
  }
  const versions = modelIds(d);
  const m = model && versions.includes(model) ? model : d.current_model;
  const selected = d.conditions.find((c) => c.id === sel) ?? d.conditions.find((c) => c.runs.length) ?? d.conditions[0];
  return (
    <div className="space-y-[var(--d-gap)]">
      <Summary d={d} model={m} setModel={setModel} />
      <Evolution d={d} />
      <Matrix d={d} m={m} selected={selected.id} onSelect={setSel} />
      <Comparisons d={d} onSelect={setSel} />
      <Detail c={selected} m={m} versions={versions} onOpenRun={(fp) => onOpenRun(fp, m)} />
    </div>
  );
}

function modelIds(d: ExperimentsResponse) {
  return d.models?.length ? d.models.map((x) => x.version) : [d.original_model, d.current_model];
}

function modelLabel(d: ExperimentsResponse, v: string) {
  return v === d.current_model ? `v${v} (current)` : v === d.original_model ? `v${v} (original)` : `v${v}`;
}

function Summary({ d, model, setModel }: { d: ExperimentsResponse; model: string; setModel: (v: string) => void }) {
  const late = d.conditions.filter((c) => c.preregistered?.recorded_after_runs).map((c) => c.id);
  return (
    <section className="rounded-xl border border-line bg-surface p-[var(--d-pad)] shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-fg">Experiment programme</h2>
          <p className="mt-1 max-w-[80ch] text-[13px] text-fg-muted">
            {d.summary.conditions_run} of {d.summary.conditions} conditions have runtime evidence: {d.summary.runs} runs on a real QNX target
            {d.summary.configurations ? <> across {d.summary.configurations} configuration{d.summary.configurations === 1 ? "" : "s"}</> : null}
            {d.summary.holdout_runs ? <>, {d.summary.holdout_runs} of them holdout runs</> : null}.
            Predictions for all {d.summary.preregistered} conditions were recorded with <Mono>changeguard experiments preregister</Mono> before
            the runs{late.length ? <>, except {late.join(" and ")}, which were recorded after their runs and are marked as such</> : null}.
          </p>
        </div>
        <Segmented ariaLabel="Prediction model" value={model} onChange={setModel}
          options={[...modelIds(d)].reverse().map((v) => ({ value: v, label: modelLabel(d, v) }))} />
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-fg-muted" aria-label="Legend">
        {(Object.keys(CLASS) as Classification[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5" title={CLASS[k].hint}><Badge tone={CLASS[k].tone}>{CLASS[k].label}</Badge></li>
        ))}
      </ul>
      {d.unplanned_runs.length > 0 && (
        <p className="mt-3 text-[12.5px] text-warn">Runs that match no plan row (kept, not counted): {d.unplanned_runs.join(", ")}</p>
      )}
    </section>
  );
}

/** Model evolution: every version with the evidence it came from and how its exact predictions fared. */
function Evolution({ d }: { d: ExperimentsResponse }) {
  if (!d.models?.length || !d.accuracy) return null;
  const dev = d.accuracy.development, hold = d.accuracy.holdout;
  const exact = (b: AccuracyBlock | null, v: string) => {
    const a = b?.[v];
    if (!a || !("exact_total" in a)) return <span className="text-fg-subtle">—</span>;
    return (
      <span className="tabular-nums">
        <span className="text-fg">{a.exact_correct}</span> correct · <span className={a.exact_wrong ? "font-medium text-bad" : "text-fg"}>{a.exact_wrong}</span> wrong
      </span>
    );
  };
  const cond = (b: AccuracyBlock | null, v: string) => {
    const a = b?.[v];
    if (!a || !("exact_total" in a)) return <span className="text-fg-subtle">—</span>;
    return <span className="tabular-nums">{a.conditional_affected + a.conditional_unaffected}</span>;
  };
  return (
    <Card title="Model evolution" icon={<History className="size-4" />}
      subtitle="Each version is kept and every run is validated against all of them. Counted per component per run. Only firm predictions (goes down / keeps running) can be correct or wrong; 'may go down' predictions are counted separately and never as correct.">
      <Table head={["Version", "Changed", "Derived from", "Development runs: firm predictions", "conditional", "Holdout runs: firm predictions", "conditional"]} dense>
        {[...d.models].reverse().map((mv) => (
          <tr key={mv.version}>
            <Td className="whitespace-nowrap"><span className="font-semibold text-fg">v{mv.version}</span>{mv.version === d.current_model && <Badge tone="info" className="ml-1.5">current</Badge>}</Td>
            <Td className="max-w-[34ch] text-[12px]">{mv.stateless_with_s}</Td>
            <Td mono className="text-[12px]">{mv.derived_from?.length ? mv.derived_from.join(", ") : "documentation only"}</Td>
            <Td className="text-[12px]">{exact(dev, mv.version)}</Td>
            <Td className="text-[12px]">{cond(dev, mv.version)}</Td>
            <Td className="text-[12px]">{mv.holdout?.length && !hold ? <span className="text-fg-muted">{mv.holdout.join(", ")}: not run yet</span> : exact(hold, mv.version)}</Td>
            <Td className="text-[12px]">{cond(hold, mv.version)}</Td>
          </tr>
        ))}
        {d.observed_rule && (
          <tr>
            <Td className="whitespace-nowrap"><span className="font-semibold text-fg">{d.observed_rule.id}</span> <Badge tone="violet" className="ml-1">exact rule</Badge></Td>
            <Td className="max-w-[34ch] text-[12px]">{d.observed_rule.statement}</Td>
            <Td mono className="text-[12px]">{d.observed_rule.derived_from[0]}–{d.observed_rule.derived_from[d.observed_rule.derived_from.length - 1]}</Td>
            <Td className="text-[12px] tabular-nums">{dev ? <><span className="text-fg">{dev.rule.correct}</span> correct · <span className={dev.rule.wrong ? "font-medium text-bad" : "text-fg"}>{dev.rule.wrong}</span> wrong</> : "—"}</Td>
            <Td className="text-[12px] text-fg-subtle">none</Td>
            <Td className="text-[12px] tabular-nums">{hold ? <><span className="text-fg">{hold.rule.correct}</span> correct · <span className={hold.rule.wrong ? "font-medium text-bad" : "text-fg"}>{hold.rule.wrong}</span> wrong</> : <span className="text-fg-muted">not run yet</span>}</Td>
            <Td className="text-[12px] text-fg-subtle">none</Td>
          </tr>
        )}
      </Table>
      <p className="mt-2 text-[12px] text-fg-muted">
        Development results are not independent: each later version was derived from them, so being right there is expected. Only the holdout
        conditions, whose predictions were recorded before they ran on a configuration no version was derived from, test a version independently.
        All results come from one QNX 8.0 virtual target and say nothing about other targets, production safety or timing.
      </p>
    </Card>
  );
}

function Matrix({ d, m, selected, onSelect }: { d: ExperimentsResponse; m: string; selected: string; onSelect: (id: string) => void }) {
  const byConfig = useMemo(() => {
    const g = new Map<string, Condition[]>();
    d.conditions.forEach((c) => g.set(c.config, [...(g.get(c.config) ?? []), c]));
    return [...g.entries()];
  }, [d]);
  return (
    <Card title="Comparison matrix" icon={<FlaskConical className="size-4" />}
      subtitle="Rows are experimental conditions, columns are components. Each cell: what QNX did across the runs, coloured by how it compares with the recorded prediction.">
      <div className="space-y-5">
        {byConfig.map(([config, conds]) => {
          const comps = [...new Set(conds.flatMap((c) => c.components.map((x) => x.component)))].sort();
          return (
            <div key={config}>
              <div className="mb-1.5 flex items-center gap-2 text-[12.5px] text-fg-muted">
                <Mono>{config}</Mono><span className="font-mono">{short(conds[0].config_sha256 ?? "", 12)}</span>
                {conds[0].role === "holdout" && <Badge tone="info">holdout: predictions frozen before the runs</Badge>}
              </div>
              <div className="relative overflow-x-auto rounded-lg border border-line">
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="bg-sunken text-left text-fg-muted">
                      <th scope="col" className="sticky left-0 z-10 bg-sunken px-2.5 py-2 font-medium">Condition</th>
                      {comps.map((c) => <th key={c} scope="col" className="px-2 py-2 font-mono font-medium">{c}</th>)}
                      <th scope="col" className="px-2.5 py-2 font-medium">Runs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conds.map((c) => (
                      <tr key={c.id} className={cx("border-t border-line", c.id === selected && "bg-module/[0.06]")}>
                        <th scope="row" className="sticky left-0 z-10 bg-surface px-2.5 py-1.5 text-left font-normal">
                          <button onClick={() => onSelect(c.id)} aria-pressed={c.id === selected} className="text-left hover:underline">
                            <span className="font-mono font-semibold text-fg">{c.id}</span>{" "}
                            <span className="font-mono text-fg-muted">{c.command.replace(/^slmctl /, "").replace(/"/g, "")}</span>
                          </button>
                        </th>
                        {comps.map((name) => <Cell key={name} c={c} x={c.components.find((y) => y.component === name)} m={m} />)}
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-fg-muted">
                          {c.runs.length ? `${c.runs.length}/${c.repeats}` : "—"}
                          {c.status === "config_mismatch" && <Badge tone="warn" className="ml-1">config changed</Badge>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Cell({ c, x, m }: { c: Condition; x?: ConditionComponent; m: string }) {
  if (!x) return <td className="px-2 py-1.5 text-fg-subtle">—</td>;
  const cls = x.classification[m] ?? "not_run";
  const pred = x.preregistered[m] ?? x.predicted[m];
  const tone = CLASS[cls].tone;
  const ring: Record<Tone, string> = {
    ok: "border-ok/35 bg-ok/[0.07]", bad: "border-bad/40 bg-bad/[0.08]", violet: "border-hypo/35 bg-hypo/[0.07]",
    warn: "border-warn/40 bg-warn/[0.08]", muted: "border-dashed border-line-strong", info: "border-info/35", default: "border-line",
  };
  const title = `${x.component} · ${c.id}\nPredicted (v${m}): ${pred ?? "?"}\n${cls === "not_run" ? "Not run yet" : `Observed: ${observedText(x.observed)}`}\n${CLASS[cls].label}${x.repeatable === false ? " · runs disagree" : ""}`;
  return (
    <td className="px-1.5 py-1.5">
      <div title={title} className={cx("min-w-[104px] rounded-md border px-1.5 py-1 leading-tight", ring[tone])}>
        {cls === "not_run" ? (
          <span className="text-fg-subtle">predicted: <span className="text-fg-muted">{pred === "target" ? "target" : pred === "certain" ? "goes down" : pred === "possible" ? "may go down" : "keeps running"}</span></span>
        ) : (
          <>
            <span className={cx("font-medium", tone === "bad" ? "text-bad" : tone === "ok" ? "text-ok" : tone === "violet" ? "text-hypo" : "text-warn")}>
              {Object.keys(x.observed).length === 1 ? EFFECT[Object.keys(x.observed)[0]] : "mixed"}
            </span>{" "}
            <span className="tabular-nums text-fg-muted">{Math.max(...Object.values(x.observed))}/{Object.values(x.observed).reduce((a, b) => a + b, 0)}</span>
          </>
        )}
      </div>
    </td>
  );
}

const KIND: Record<Comparison["kind"], string> = {
  baseline_vs_updated: "Baseline vs updated", plain_vs_s: "restart vs restart -s", stop_vs_restart: "stop vs restart",
};

function Comparisons({ d, onSelect }: { d: ExperimentsResponse; onSelect: (id: string) => void }) {
  const [kind, setKind] = useState<Comparison["kind"]>("plain_vs_s");
  const list = d.comparisons.filter((c) => c.kind === kind);
  return (
    <Card title="Pairwise comparisons" icon={<GitCompareArrows className="size-4" />}
      subtitle="Each pair differs in exactly one factor: configuration, the -s flag, or stop versus restart"
      actions={<Segmented ariaLabel="Comparison kind" value={kind} onChange={setKind}
        options={(Object.keys(KIND) as Comparison["kind"][]).map((k) => ({ value: k, label: KIND[k] }))} />}>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {list.map((p) => (
          <div key={`${p.a}-${p.b}`} className="rounded-lg border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-fg">{p.title}</span>
              {p.available
                ? <Badge tone={p.differences ? "violet" : "ok"}>{p.differences} difference{p.differences === 1 ? "" : "s"}</Badge>
                : <Badge tone="muted">waiting for {p.missing.join(", ")}</Badge>}
            </div>
            <div className="mt-1 text-[12px] text-fg-muted">
              <button className="font-mono hover:underline" onClick={() => onSelect(p.a)}>{p.a}</button> vs{" "}
              <button className="font-mono hover:underline" onClick={() => onSelect(p.b)}>{p.b}</button>
            </div>
            {p.available && (
              <ul className="mt-2 space-y-1 text-[12px]">
                {p.rows.filter((r) => r.differs).map((r) => (
                  <li key={r.component} className="flex flex-wrap gap-x-1.5">
                    <Mono>{r.component}</Mono>
                    <span className="text-fg-muted">{observedText(r.a ?? {})}</span>
                    <span className="text-fg-subtle">→</span>
                    <span className="text-fg-2">{observedText(r.b ?? {})}</span>
                  </li>
                ))}
                {p.differences === 0 && <li className="text-fg-muted">Every component behaved the same way in both conditions.</li>}
              </ul>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function Detail({ c, m, versions, onOpenRun }: { c: Condition; m: string; versions: string[]; onOpenRun: (fp: string) => void }) {
  return (
    <Card title={`${c.id}: ${c.command}`} icon={<Network className="size-4" />} subtitle={c.description}>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0">
          <KV items={[
            ["Configuration", <span key="c"><Mono>{c.config}</Mono> <span className="font-mono text-xs text-fg-muted">{short(c.config_sha256 ?? "", 16)}</span></span>],
            ["Role", c.role === "holdout" ? <span key="r"><Badge tone="info">holdout</Badge> <span className="text-fg-muted">not used to derive any model version</span></span> : "development (models were derived from these results)"],
            ["Prediction recorded", c.preregistered
              ? <span key="p">{c.preregistered.recorded_at.replace("T", " ").replace("+00:00", " UTC")}{c.preregistered.recorded_after_runs && <Badge tone="warn" className="ml-1.5">after the runs</Badge>}{!c.preregistered_matches_config && <Badge tone="bad" className="ml-1.5">config changed since</Badge>}</span>
              : "not recorded"],
            ["Recorded for models", c.preregistered?.model_versions?.length
              ? <span key="mv">{c.preregistered.model_versions.map((v) => `v${v}`).join(", ")}
                  {c.preregistered_matches_model && Object.values(c.preregistered_matches_model).some((x) => x === false)
                    ? <Badge tone="bad" className="ml-1.5">a model changed since</Badge>
                    : <span className="text-fg-muted"> · unchanged since recording</span>}
                </span>
              : "—"],
            ["Runs", c.runs.length ? `${c.runs.length} of ${c.repeats} planned · exit codes ${[...new Set(c.runs.map((r) => r.exit_code ?? "?"))].join(", ")}` : `0 of ${c.repeats} planned`],
            ["slmctl command time", c.command_ms ? statText(c.command_ms) : "—"],
            ["Recovery (last READY)", c.recovery_ms ? statText(c.recovery_ms) : c.operation === "stop" ? "not applicable to stop" : "—"],
          ]} />
        </div>
        <div className="min-w-0">
          {c.timeline ? <Timeline events={c.timeline.events} id={c.timeline.experiment_id} /> : (
            <Callout tone="info" title="Runtime validation pending">
              This condition has not been run on a QNX target. The predictions below were recorded in advance and will be compared
              with the evidence once the bundles are imported.
            </Callout>
          )}
        </div>
      </div>
      {c.runs.length > 0 && <div className="mt-5"><Propagation c={c} /></div>}
      {c.runs.length > 0 && <div className="mt-5"><Runs c={c} m={m} versions={versions} onOpenRun={onOpenRun} /></div>}
      <div className="mt-5"><ComponentTable c={c} m={m} versions={versions} /></div>
    </Card>
  );
}

function statText(s: { n: number; min: number; median: number; max: number }) {
  return `median ${s.median} ms (min ${s.min}, max ${s.max}, n=${s.n})`;
}

const RULE_TEXT: Record<string, string> = { target: "target", affected: "goes down", unaffected: "keeps running" };

function ComponentTable({ c, m, versions }: { c: Condition; m: string; versions: string[] }) {
  return (
    <Table head={["Component", `Predicted ${versions.map((v) => `v${v}`).join(" → ")}`, "R1 expected", "Observed", "Repeatable", `Classification (v${m})`]} dense>
      {c.components.map((x) => {
        const cls = x.classification[m] ?? "not_run";
        const outs = versions.map((v) => x.preregistered[v] ?? x.predicted[v] ?? null);
        return (
          <tr key={x.component}>
            <Td mono className="text-fg">{x.component}</Td>
            <Td className="whitespace-nowrap">
              {outs.map((o, i) => (i === 0 || o !== outs[i - 1]) && o
                ? <span key={i}>{i > 0 && <span className="text-fg-subtle"> → v{versions[i]} </span>}<OutcomeBadge outcome={o} operation={c.operation} /></span>
                : null)}
            </Td>
            <Td className="whitespace-nowrap text-[12px]">{x.rule_expected === undefined ? "—" : x.rule_expected === null ? <span className="text-fg-muted">no expectation</span> : RULE_TEXT[x.rule_expected]}
              {x.rule?.wrong ? <Badge tone="bad" className="ml-1.5">wrong {x.rule.wrong}×</Badge> : null}</Td>
            <Td className="text-[12px]">{Object.keys(x.observed).length ? observedText(x.observed) : "—"}</Td>
            <Td className="text-[12px]">{x.repeatable === null ? "—" : x.repeatable ? "yes" : <span className="text-warn">no</span>}</Td>
            <Td>
              <Badge tone={CLASS[cls].tone} title={CLASS[cls].hint}>{CLASS[cls].label}</Badge>
              {x.question_ids.length > 0 && <div className="mt-0.5 font-mono text-[11px] text-fg-subtle">{x.question_ids.join(", ")}</div>}
            </Td>
          </tr>
        );
      })}
    </Table>
  );
}

/** Layered diagram: the target on the left, dependents by distance; edges by dependency state; nodes by observed effect. */
function Propagation({ c }: { c: Condition }) {
  const layout = useMemo(() => {
    // Longest-path layering from the target, so every edge points strictly to the right (SLM forbids cycles;
    // the iteration bound keeps a malformed graph from looping).
    const depth = new Map<string, number>([[c.target, 0]]);
    for (let round = 0, changed = true; changed && round < c.edges.length + 1; round++) {
      changed = false;
      for (const e of c.edges) {
        const d = depth.get(e.prerequisite);
        if (d !== undefined && (depth.get(e.dependent) ?? -1) < d + 1 && e.dependent !== c.target) {
          depth.set(e.dependent, d + 1); changed = true;
        }
      }
    }
    const names = c.components.map((x) => x.component);
    const maxD = Math.max(0, ...depth.values());
    names.forEach((n) => { if (!depth.has(n)) depth.set(n, maxD + 1); });
    const cols = new Map<number, string[]>();
    names.sort().forEach((n) => cols.set(depth.get(n)!, [...(cols.get(depth.get(n)!) ?? []), n]));
    const pos = new Map<string, { x: number; y: number }>();
    const W = 132, H = 34, GX = 44, GY = 14;
    // Edges that skip a column are drawn as arcs above the boxes; reserve room for them.
    const span = (e: PathEdge) => (depth.get(e.dependent) ?? 0) - (depth.get(e.prerequisite) ?? 0);
    const maxSpan = Math.max(1, ...c.edges.map(span));
    const TOP = maxSpan > 1 ? 14 + 9 * maxSpan : 8;
    let rows = 0;
    [...cols.entries()].forEach(([d, list]) => { rows = Math.max(rows, list.length); list.forEach((n, i) => pos.set(n, { x: 8 + d * (W + GX), y: TOP + i * (H + GY) })); });
    return { pos, W, H, width: 16 + (Math.max(...cols.keys()) + 1) * (W + GX) - GX, height: TOP + 8 + rows * (H + GY) - GY, unrelated: names.filter((n) => depth.get(n)! > maxD) };
  }, [c]);
  const effect = (n: string) => isAffected(c.components.find((x) => x.component === n)?.observed);
  const edge = (e: PathEdge) => {
    const a = layout.pos.get(e.prerequisite), b = layout.pos.get(e.dependent);
    if (!a || !b) return null;
    const cols = Math.round((b.x - a.x) / (layout.W + 44));
    const x1 = a.x + layout.W, y1 = a.y + layout.H / 2, x2 = b.x, y2 = b.y + layout.H / 2;
    const arc = cols > 1 || cols < 1;
    const top = Math.min(a.y, b.y) - 10 - 9 * Math.abs(cols);
    const d = arc
      ? `M${a.x + layout.W / 2},${a.y} C${a.x + layout.W / 2},${top} ${b.x + layout.W / 2},${top} ${b.x + layout.W / 2},${b.y}`
      : `M${x1},${y1} C${x1 + 22},${y1} ${x2 - 22},${y2} ${x2},${y2}`;
    const prop = effect(e.prerequisite) && effect(e.dependent);
    return (
      <path key={`${e.dependent}-${e.prerequisite}`} d={d} fill="none"
        className={prop ? "stroke-bad" : "stroke-fg-subtle"} strokeWidth={prop ? 2 : 1.5} strokeDasharray={e.state === "stateless" ? "5 4" : e.state === "unspecified" ? "2 3" : undefined}>
        <title>{`${e.dependent} → ${e.prerequisite} (${e.state})`}</title>
      </path>
    );
  };
  return (
    <figure>
      <figcaption className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-muted">
        <span className="font-medium text-fg-2">Observed propagation</span>
        <span className="flex items-center gap-1"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" className="stroke-fg-subtle" strokeWidth="1.5" /></svg>session</span>
        <span className="flex items-center gap-1"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" className="stroke-fg-subtle" strokeWidth="1.5" strokeDasharray="5 4" /></svg>stateless</span>
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-bad/70" />{c.operation === "stop" ? "stopped" : "restarted"} in every run</span>
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-line-strong" />kept running</span>
      </figcaption>
      <div className="overflow-x-auto rounded-lg border border-line bg-sunken/40">
        <svg width={layout.width} height={layout.height} role="img" aria-label={`Observed propagation for ${c.id}`} className="block">
          {c.edges.map(edge)}
          {[...layout.pos.entries()].map(([n, p]) => {
            const a = effect(n);
            return (
              <g key={n} transform={`translate(${p.x},${p.y})`}>
                <rect width={layout.W} height={layout.H} rx="7" className="fill-surface" />
                <rect width={layout.W} height={layout.H} rx="7" className={cx(a === true ? "fill-bad/15 stroke-bad" : a === false ? "fill-surface stroke-line-strong" : "fill-warn/10 stroke-warn", n === c.target && "stroke-[2.5]")} strokeWidth={n === c.target ? 2.5 : 1.2} />
                <text x="9" y="15" className="fill-fg font-mono text-[11px] font-semibold">{n}</text>
                <text x="9" y="27" className="fill-fg-muted text-[10px]">{n === c.target ? "target · " : ""}{a === true ? (c.operation === "stop" ? "stopped" : "restarted") : a === false ? "kept running" : "mixed / unclear"}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {layout.unrelated.length > 0 && <p className="mt-1 text-[12px] text-fg-muted">Rightmost column: components with no dependency path to <Mono>{c.target}</Mono> ({layout.unrelated.join(", ")}).</p>}
    </figure>
  );
}

const EV_CLASS: Record<string, string> = {
  STOP: "fill-bad", START: "fill-ok", READY: "fill-ok", SERVER_LOST: "fill-warn", LOGGER_LOST: "fill-warn",
  SERVER_CONNECTED: "fill-info", LOGGER_CONNECTED: "fill-info",
};

function Timeline({ events, id }: { events: TimelineEvent[]; id: string }) {
  const [hover, setHover] = useState<TimelineEvent | null>(null);
  const shown = events.filter((e) => e.offset_ms >= -50);
  const comps = [...new Set(shown.map((e) => e.component))].sort();
  if (!shown.length) return null;
  const max = Math.max(100, ...shown.map((e) => e.offset_ms));
  const L = 112, R = 12, LANE = 22, W = 560;
  const x = (ms: number) => L + ((ms + 50) / (max + 50)) * (W - L - R);
  const ticks = [0, Math.round(max / 4), Math.round(max / 2), Math.round((3 * max) / 4), max];
  return (
    <figure>
      <figcaption className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-muted">
        <span className="flex items-center gap-1 font-medium text-fg-2"><Timer className="size-3.5" />Event timeline · <span className="font-mono">{id}</span></span>
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-bad" />STOP</span>
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-ok" />START / READY</span>
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-warn" />connection lost</span>
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-info" />connected</span>
      </figcaption>
      <div className="overflow-x-auto rounded-lg border border-line">
        <svg viewBox={`0 0 ${W} ${comps.length * LANE + 30}`} className="block w-full min-w-[480px]" role="img"
          aria-label={`Lifecycle events of ${id}, milliseconds after the slmctl command, until the post-operation state was stable`} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={4} y2={comps.length * LANE + 6} className="stroke-line" />
              <text x={x(t)} y={comps.length * LANE + 22} textAnchor={t === max ? "end" : "middle"} className="fill-fg-subtle text-[10px] tabular-nums">{t} ms</text>
            </g>
          ))}
          <line x1={x(0)} x2={x(0)} y1={2} y2={comps.length * LANE + 8} className="stroke-accent" strokeWidth="1.5" />
          {comps.map((cname, i) => (
            <g key={cname}>
              <text x={L - 8} y={i * LANE + 18} textAnchor="end" className="fill-fg-2 font-mono text-[10.5px]">{cname}</text>
              {shown.filter((e) => e.component === cname).sort((a, b) => (EV_CLASS[a.event] === "fill-info" ? 0 : 1) - (EV_CLASS[b.event] === "fill-info" ? 0 : 1)).map((e, k) => (
                <circle key={k} cx={x(e.offset_ms)} cy={i * LANE + 14} r={hover === e ? 5.5 : 4}
                  className={cx(EV_CLASS[e.event] ?? "fill-fg-subtle", "cursor-pointer")} onMouseEnter={() => setHover(e)} onFocus={() => setHover(e)} tabIndex={0}>
                  <title>{`+${e.offset_ms} ms ${e.event} ${cname} pid ${e.pid} ${e.detail}`}</title>
                </circle>
              ))}
            </g>
          ))}
        </svg>
      </div>
      <p className="mt-1 min-h-[1.25rem] font-mono text-[11.5px] text-fg-muted" aria-live="polite">
        {hover ? `+${hover.offset_ms} ms  ${hover.event}  ${hover.component}  pid ${hover.pid}  ${hover.detail}` : "Hover an event for details. 0 ms is the start of the slmctl command; the window ends when the post-operation state was recorded as stable."}
      </p>
    </figure>
  );
}

function Runs({ c, m, versions, onOpenRun }: { c: Condition; m: string; versions: string[]; onOpenRun: (fp: string) => void }) {
  const env = c.runs[0].environment;
  const rows: [ReactNode, ReactNode][] = [["QNX", env.uname ?? "—"]];
  if (env.slm_build) rows.push(["slm build", env.slm_build]);
  if (env.changeguard_rev) rows.push(["ChangeGuard revision", env.changeguard_rev]);
  return (
    <div className="space-y-3">
      <KV items={rows} />
      <Table head={["Run", "Exit", "Stable pre/post", ...versions.map((v) => `v${v}`), "Recovery", ""]} dense>
        {c.runs.map((r) => (
          <tr key={r.fingerprint}>
            <Td mono className="whitespace-nowrap text-[12px] text-fg"><span title={r.experiment_id}>{r.experiment_id.split("-").slice(0, 2).join("-")}</span></Td>
            <Td mono>{r.exit_code ?? "?"}</Td>
            <Td className="text-[12px]">{r.stability.pre ?? "?"} / {r.stability.post ?? "?"}</Td>
            {versions.map((v) => <Td key={v}>{r.status[v] ? <StatusBadge s={r.status[v]} /> : "—"}</Td>)}
            <Td mono className="text-[12px]">{r.recovery_ms !== null ? `${r.recovery_ms} ms` : "—"}</Td>
            <Td><button className="whitespace-nowrap text-[12.5px] text-accent hover:underline" onClick={() => onOpenRun(r.fingerprint)}>Open v{m} →</button></Td>
          </tr>
        ))}
      </Table>
      <p className="text-[12px] text-fg-subtle">Raw files for every run are in <Mono>evidence/raw/&lt;run id&gt;/</Mono>, unchanged from the target.</p>
    </div>
  );
}

function StatusBadge({ s }: { s: string }) {
  const tone: Tone = s === "consistent" ? "ok" : s === "discrepancies" ? "bad" : "warn";
  return <Badge tone={tone}>{s}</Badge>;
}
