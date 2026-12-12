import { ArrowRight, BookOpen, FlaskConical, GitCompareArrows, ScrollText } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { Finding, FindingRun, ModelVersion } from "../api/types";
import { Badge, Card, cx, EmptyState, ErrorState, KV, Mono, OutcomeBadge, Skeleton, Table, Td, VERDICT } from "../components/ui";
import { short } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { TermWindow } from "./Evidence";

/**
 * Experimental findings: runtime experiments in which the ORIGINAL prediction model (v1) was contradicted,
 * shown next to the version that first explained them and every version in between. Everything is computed by
 * the API from stored runtime bundles.
 */
export function FindingsTab({ onOpenRun }: { onOpenRun: (fingerprint: string) => void }) {
  const f = useAsync(() => api.findings(), []);
  if (f.loading && !f.data) return <Skeleton className="h-80" />;
  if (f.error) return <ErrorState error={f.error} onRetry={f.reload} />;
  if (!f.data || f.data.findings.length === 0) {
    return (
      <EmptyState icon={<FlaskConical className="size-5" />} title="No experimental findings yet">
        A finding appears when real QNX runtime evidence contradicts the original prediction model. Nothing is shown
        until such evidence has been imported.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-[var(--d-gap)]">
      {f.data.findings.length > 1 && (
        <nav aria-label="Findings" className="rounded-xl border border-line bg-surface p-[var(--d-pad)] shadow-card">
          <div className="text-[13px] text-fg-muted">
            {(() => {
              const dev = f.data.findings.filter((x) => x.role !== "holdout");
              const ho = f.data.findings.filter((x) => x.role === "holdout");
              const openN = f.data.findings.filter((x) => !x.addressed_by_current_model).length;
              return (
                <>
                  {dev.length} development experiments contradicted the original model (v1);{" "}
                  {dev.filter((x) => (x.contradicted_models ?? []).length > 1).length} of them also contradicted a later version.{" "}
                  {ho.length > 0 && <>{ho.length} holdout experiments, with predictions frozen before the runs, would have contradicted earlier versions.{" "}</>}
                  {openN
                    ? <>{openN} still contradict the current model (v{f.data.current_model}).</>
                    : <>The current model (v{f.data.current_model}) is consistent with all of them. It was derived from the development runs, so only the holdout tests it.</>}
                </>
              );
            })()}
          </div>
          <ul className="mt-2 grid grid-cols-1 gap-1.5 md:grid-cols-2 xl:grid-cols-3">
            {f.data.findings.map((x) => (
              <li key={x.id}>
                <a href={`#${x.id}-title`} className="flex items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-[12.5px] hover:bg-muted">
                  <span className="font-mono font-semibold text-fg">{x.series}</span>
                  <span className="truncate font-mono text-fg-muted">{x.command.replace(/^slmctl /, "").replace(/"/g, "")}</span>
                  {x.role === "holdout" && <Badge tone="violet" className="ml-auto">holdout</Badge>}
                  <Badge tone={x.addressed_by_current_model ? "ok" : "bad"} className={x.role === "holdout" ? "" : "ml-auto"}>{!x.addressed_by_current_model ? "open" : x.role === "holdout" ? `v${f.data!.current_model} consistent` : `explained by v${x.explained_by ?? f.data!.current_model}`}</Badge>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {f.data.findings.map((x) => <FindingView key={x.id} f={x} models={f.data!.models} current={f.data!.current_model} onOpenRun={onOpenRun} />)}
    </div>
  );
}

const SECTIONS = [
  ["documented", "Documented semantics"],
  ["original", "Original prediction"],
  ["observed", "What QNX did"],
  ["revised", "Revised prediction"],
  ["models", "Model versions"],
  ["raw", "Raw evidence"],
  ["limits", "Limitations"],
] as const;

function FindingView({ f, models, current, onOpenRun }: { f: Finding; models: ModelVersion[]; current: string; onOpenRun: (fp: string) => void }) {
  const n = f.runs.length;
  const origBad = f.runs.filter((r) => r.original.status === "discrepancies").length;
  const revOk = f.runs.filter((r) => r.revised.status === "consistent").length;
  const control = f.controls[0];
  const open = !f.addressed_by_current_model;
  const verb = f.operation === "stop" ? "stopped" : "restarted";
  const revised = f.revised_model.version;
  const between = (f.contradicted_models ?? []).filter((v) => v !== "1");
  const okUnder = (v: string) => f.statuses_by_model?.[v]
    ? f.statuses_by_model[v].filter((s) => s === "consistent").length
    : f.runs.filter((r) => r.revised.status === "consistent").length;
  return (
    <article aria-labelledby={`${f.id}-title`} className="space-y-[var(--d-gap)]">
      <section className="rounded-xl border border-line bg-surface p-[var(--d-pad)] shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-fg-muted">
              {f.role === "holdout" ? <Badge tone="violet">Holdout: predictions frozen before the runs</Badge> : <Badge tone="violet">Engineering discovery</Badge>}
              {open && <Badge tone="bad">Current model also contradicted</Badge>}
              {between.map((v) => <Badge key={v} tone="warn">v{v} also contradicted</Badge>)}
              <span>Experiment {f.series} · {n} runs · configuration <Mono>{f.config.name}</Mono> <span className="font-mono">{short(f.config.sha256, 12)}</span></span>
            </div>
            <h2 id={`${f.id}-title`} className="mt-2 text-[18px] font-semibold text-fg">
              The original model said <Mono>{f.command.replace(/^slmctl /, "")}</Mono> leaves stateless dependents running. QNX {verb} them.
            </h2>
            <p className="mt-1.5 max-w-[78ch] text-[13.5px] text-fg-muted">
              This is a discrepancy between ChangeGuard's reading of the slmctl documentation and what one QNX 8.0 target did
              for one configuration. It is not reported as a QNX defect.
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 overflow-hidden rounded-lg border border-line sm:grid-cols-3">
          <Stat label="Original model (v1)" value={`${origBad}/${n} runs`} tone="bad" hint={`${f.unexpected_under_original.length} unexpected per run`} />
          <Stat label={open ? `Current model (v${current})` : `Revised model (v${revised})`} value={`${open ? revOk : okUnder(revised)}/${n} runs`} tone={open ? "bad" : "ok"}
            hint={open ? "consistent with the evidence; model change pending"
              : `consistent with the evidence${between.length ? `; v${between.join(", v")} was not (${between.map((v) => `${okUnder(v)}/${n}`).join(", ")})` : ""}`} />
          <Stat label={control ? `Control ${control.series}` : "Control"} value={control ? control.command.replace(/^slmctl /, "") : "none"} tone="muted"
            hint={control ? `${control.runs} runs, ${control.revised_statuses.join(", ")} under the current model` : "no control experiment imported"} />
        </div>
        <nav aria-label="Finding sections" className="mt-4 flex flex-wrap gap-1.5 text-[12.5px]">
          {SECTIONS.map(([id, label], i) => (
            <a key={id} href={`#${f.id}-${id}`} className="rounded-md border border-line px-2 py-1 text-fg-2 hover:bg-muted">{i + 1}. {label}</a>
          ))}
        </nav>
      </section>

      <Section id={`${f.id}-documented`} n={1} title="Documented semantics" icon={<BookOpen className="size-4" />}
        subtitle="What the QNX SDP 8.0 references say, quoted as ChangeGuard cites them">
        <ul className="space-y-2">
          {f.documented.map((d) => (
            <li key={d.id} className="text-[13.5px] text-fg-2">
              <Mono>{d.id}</Mono> {d.statement} <a href={d.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">({d.source})</a>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-fg-muted">
          The wording of <Mono>-s</Mono> supports two readings: "leave stateless dependents alone" or "ignore the stateless marking".
          The documentation does not say which one applies.
        </p>
      </Section>

      <Section id={`${f.id}-original`} n={2} title="Original prediction (model v1)" subtitle={f.original_model.summary}>
        <OutcomeTable f={f} which="original" />
      </Section>

      <Section id={`${f.id}-observed`} n={3} title="What QNX did" icon={<FlaskConical className="size-4" />}
        subtitle={`Process IDs before and after the command in each run, and the services' own lifecycle log (run 1, ms after the command)`}>
        <ObservedTable f={f} />
        <Lifecycle run={f.runs[0]} unexpected={f.unexpected_under_original} />
        {control && (
          <p className="mt-3 text-[13px] text-fg-muted">
            Control <Mono>{control.series}</Mono> (<Mono>{control.command}</Mono>, {control.runs} runs, same configuration): the same
            dependents were {Object.entries(control.observed).filter(([c]) => f.unexpected_under_original.includes(c))
              .map(([, o]) => o.join("/").replace("_", " ")).filter((v, i, a) => a.indexOf(v) === i).join(", ")}.
          </p>
        )}
      </Section>

      <Section id={`${f.id}-revised`} n={4} title={open ? `Current prediction (model v${current}), still contradicted` : f.role === "holdout" ? `Frozen prediction (model v${current}), consistent` : `Revised prediction (model v${revised})`} subtitle={f.revised_model.summary}>
        <OutcomeTable f={f} which="revised" />
      </Section>

      <Section id={`${f.id}-models`} n={5} title={open ? "Model versions and what is pending" : f.role === "holdout" ? "Model versions (holdout: nothing was refined from it)" : "Model versions and why the model was refined"} icon={<GitCompareArrows className="size-4" />}>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          <ModelCard m={f.original_model} tone="bad" tag="original" />
          {between.map((v) => { const mv = models.find((x) => x.version === v); return mv ? <ModelCard key={v} m={mv} tone="bad" tag="also contradicted" /> : null; })}
          <ModelCard m={f.revised_model} tone={open ? "bad" : "ok"} tag={revised === current ? "current" : "first explained it"} />
        </div>
        <p className="mt-4 max-w-[90ch] text-[13.5px] leading-relaxed text-fg-2">{f.why_refined}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {f.questions.map((q) => (
            <span key={q.id} className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[12.5px] text-fg-2">
              <Mono>{q.id}</Mono> {q.question} <Badge tone="violet">{q.status.replace(/_/g, " ")}</Badge>
            </span>
          ))}
        </div>
      </Section>

      <Section id={`${f.id}-raw`} n={6} title="Supporting raw evidence" icon={<ScrollText className="size-4" />}
        subtitle="Unchanged bundles from the target; each can be opened against either model in Predicted vs observed">
        <RawEvidence f={f} onOpenRun={onOpenRun} />
      </Section>

      <Section id={`${f.id}-limits`} n={7} title="Experimental limitations">
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-fg-2">{f.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </Section>
    </article>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: "ok" | "bad" | "muted" }) {
  return (
    <div className="border-line p-4 sm:border-l sm:first:border-l-0 max-sm:border-t max-sm:first:border-t-0">
      <div className="text-[12.5px] text-fg-muted">{label}</div>
      <div className={cx("mt-1 truncate text-[17px] font-semibold", tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : "font-mono text-[14px] text-fg")}>{value}</div>
      <div className="mt-0.5 text-[12px] text-fg-subtle">{hint}</div>
    </div>
  );
}

function Section({ id, n, title, subtitle, icon, children }: { id: string; n: number; title: string; subtitle?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-4">
      <Card title={`${n}. ${title}`} subtitle={subtitle} icon={icon}>{children}</Card>
    </div>
  );
}

function verdicts(v: Record<string, number>) {
  return Object.entries(v).map(([k, c]) => <Badge key={k} tone={VERDICT[k]?.tone ?? "default"}>{c}× {VERDICT[k]?.label ?? k}</Badge>);
}

function pathText(p: Finding["components"][number]["path"]) {
  return p.length ? p.map((e) => `${e.dependent} → ${e.prerequisite} (${e.state})`).join(", ") : "—";
}

function OutcomeTable({ f, which }: { f: Finding; which: "original" | "revised" }) {
  return (
    <Table head={which === "original"
      ? ["Component", "Dependency path to target", "Model v1 predicted", "Verdict against evidence"]
      : ["Component", "Dependency path to target", "v1 → current", "Condition", "Verdict against evidence"]} dense>
      {f.components.map((c) => (
        <tr key={c.component}>
          <Td mono className="text-fg">{c.component}</Td>
          <Td mono className="text-[12px] text-fg-muted">{pathText(c.path)}</Td>
          {which === "original" ? (
            <>
              <Td><OutcomeBadge outcome={c.original_outcome} operation={f.operation} /></Td>
              <Td><div className="flex flex-wrap gap-1">{verdicts(c.original_verdicts)}</div></Td>
            </>
          ) : (
            <>
              <Td className="whitespace-nowrap"><OutcomeBadge outcome={c.original_outcome} operation={f.operation} />{c.changed && <> <ArrowRight className="inline size-3 text-fg-subtle" /> <OutcomeBadge outcome={c.revised_outcome} operation={f.operation} /></>}</Td>
              <Td className="min-w-[220px] text-[12.5px] text-fg-muted">{c.revised_conditions.join(" ") || "—"}</Td>
              <Td><div className="flex flex-wrap gap-1">{verdicts(c.revised_verdicts)}</div></Td>
            </>
          )}
        </tr>
      ))}
    </Table>
  );
}

function ObservedTable({ f }: { f: Finding }) {
  return (
    <Table head={["Component", ...f.runs.map((r) => r.experiment_id.split("-").slice(0, 2).join("-")), "Observed"]} dense>
      {f.components.map((c) => (
        <tr key={c.component}>
          <Td mono className="text-fg">{c.component}</Td>
          {f.runs.map((r) => {
            const x = r.components.find((y) => y.component === c.component);
            return (
              <Td key={r.experiment_id} mono className="whitespace-nowrap text-[12px]">
                {x?.pre_pid ?? "—"} → <span className={x && x.pre_pid !== x.post_pid ? "text-warn" : ""}>{x?.post_pid ?? "—"}</span>
              </Td>
            );
          })}
          <Td>{Object.entries(c.observed).map(([k, v]) => `${k.replace("_", " ")} ×${v}`).join(", ")}</Td>
        </tr>
      ))}
    </Table>
  );
}

function Lifecycle({ run, unexpected }: { run: FindingRun; unexpected: string[] }) {
  const rows = run.components.flatMap((c) => c.events.map((e) => ({ ...e, component: c.component })))
    .filter((e) => e.offset_ms !== null && e.offset_ms >= 0 && e.offset_ms < 2000 && (e.event === "STOP" || e.event === "START"))
    .sort((a, b) => (a.offset_ms ?? 0) - (b.offset_ms ?? 0));
  if (!rows.length) return null;
  return (
    <div className="mt-4">
      <div className="mb-1.5 text-[12.5px] font-medium text-fg-2">Lifecycle log, {run.experiment_id} (within 2 s of the command)</div>
      <ol className="grid grid-cols-1 gap-x-6 gap-y-1 font-mono text-[12px] sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((e, i) => (
          <li key={i} className="flex gap-2">
            <span className="w-14 shrink-0 text-right tabular-nums text-fg-subtle">+{e.offset_ms} ms</span>
            <span className={cx("w-11 shrink-0", e.event === "STOP" ? "text-bad" : "text-ok")}>{e.event}</span>
            <span className={unexpected.includes(e.component) ? "text-fg" : "text-fg-muted"}>{e.component}</span>
            <span className="text-fg-subtle">pid {e.pid}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ModelCard({ m, tone, tag }: { m: ModelVersion; tone: "ok" | "bad"; tag: string }) {
  return (
    <div className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-semibold text-fg">{m.label}</span>
        <Badge tone={tone === "ok" ? "ok" : "muted"}>{tag} · {m.introduced}</Badge>
      </div>
      <KV items={[
        ["Stateless dependents with -s", m.stateless_with_s],
        ["Basis", m.reason],
        ["Scope", m.scope],
        ...(m.not_extended_to ? [["Not extended to", m.not_extended_to] as [ReactNode, ReactNode]] : []),
      ]} />
    </div>
  );
}

function RawEvidence({ f, onOpenRun }: { f: Finding; onOpenRun: (fp: string) => void }) {
  const [i, setI] = useState(0);
  const r = f.runs[i];
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div>
        <KV items={[
          ["Target", f.environment.uname ?? "—"],
          ["slm / slmctl", `${f.environment.slm_path ?? "?"} · ${f.environment.slmctl_path ?? "?"}`],
          ["Control path", f.environment.control_path ?? "—"],
          ["Config sha256", <span key="s" className="font-mono text-xs">{short(f.config.sha256, 24)}</span>],
          ["Target cksum", f.config.target_cksum ?? "—"],
        ]} />
        <ul className="mt-3 space-y-1.5" aria-label="Runs">
          {f.runs.map((x, k) => (
            <li key={x.fingerprint} className={cx("flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-2", k === i ? "bg-module/[0.09]" : "")}>
              <button className="font-mono text-[12.5px] text-fg hover:underline" onClick={() => setI(k)} aria-pressed={k === i}>{x.experiment_id}</button>
              <span className="text-[12px] text-fg-muted">exit {x.operation.exit_code ?? "?"} · {x.raw_files.length} raw files · <span className="font-mono">{x.raw_location}</span></span>
              <button className="ml-auto text-[12.5px] text-accent hover:underline" onClick={() => onOpenRun(x.fingerprint)}>Open run →</button>
            </li>
          ))}
        </ul>
      </div>
      {r && (
        <TermWindow title={`${r.experiment_id} · slmctl active -v before and after`}>
          <span className="text-term-muted"># pre-active{"\n"}</span>
          {r.slmctl_active["pre-active"] || "(not recorded)\n"}
          <span className="text-term-muted">{"\n"}# {r.operation.command} (exit {r.operation.exit_code ?? "?"}){"\n"}# post-active{"\n"}</span>
          {r.slmctl_active["post-active"] || "(not recorded)"}
        </TermWindow>
      )}
    </div>
  );
}
