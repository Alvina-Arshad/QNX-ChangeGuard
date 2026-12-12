import { FileJson, Microscope, Terminal, Trash2, Upload } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { EvidenceBundle, EvidenceDetail, ModelId, ServiceEvent, ValidationResult } from "../api/types";
import {
  Badge, Button, Callout, Card, cx, ErrorState, KV, Mono, OutcomeBadge, ProvenanceBadge, Skeleton,
  Table, Td, VERDICT,
} from "../components/ui";
import { useThemeColors } from "../theme/theme";
import { fmtTime, short } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

/** Evidence tab of the Runtime validation screen. Renders only imported bundles; never simulated results. */
export function EvidenceTab() {
  const { health } = useWorkspace();
  const list = useAsync(() => api.listEvidence(), []);
  const [params, setParams] = useSearchParams();
  const selected = params.get("fp") ?? undefined;
  const requested = params.get("model");
  const model: ModelId = requested === "1" || requested === "2" ? requested : "3";
  const setSelected = (fp: string | undefined) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (fp) n.set("fp", fp); else n.delete("fp");
    return n;
  }, { replace: true });
  const setModel = (m: ModelId) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (m !== "3") n.set("model", m); else n.delete("model");
    return n;
  }, { replace: true });
  const [importErr, setImportErr] = useState<string>();
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const runtime = (list.data ?? []).filter((e) => e.provenance === "runtime");
  const readOnly = !!health.data?.public_demo;
  const current = (selected && runtime.some((e) => e.fingerprint === selected) ? selected : undefined) ?? runtime[0]?.fingerprint;

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setImporting(true);
    setImportErr(undefined);
    const errs: string[] = [];
    let last: string | undefined;
    for (const f of Array.from(files)) {
      try {
        last = (await api.importEvidence(await f.text())).fingerprint;
      } catch (e) {
        errs.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setImporting(false);
    if (errs.length) setImportErr(errs.join("\n"));
    if (last) setSelected(last);
    list.reload();
    health.reload();
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-fg-muted">Bundles recorded by <Mono>qnx/scripts/run_experiments.sh</Mono> on a QNX 8.0 target. Synthetic bundles are rejected.</p>
        <input ref={fileRef} type="file" accept=".json,application/json" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} aria-label="Evidence bundle files" />
        {readOnly ? (
          <span className="text-[12.5px] text-fg-muted">Read-only in the public demo</span>
        ) : (
          <Button variant="primary" icon={<Upload className="size-3.5" />} onClick={() => fileRef.current?.click()} disabled={importing}>
            {importing ? "Importing…" : "Import evidence bundle"}
          </Button>
        )}
      </div>
      {importErr && <Callout tone="bad" title="Import rejected"><pre className="whitespace-pre-wrap font-sans">{importErr}</pre></Callout>}

      {list.loading && !list.data ? <Skeleton className="h-64" /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : runtime.length === 0 ? (
        <Pending />
      ) : (
        <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[300px_minmax(0,1fr)]" style={{ ["--fill-min" as string]: "420px" }}>
          <Card fill title="Experiment history" subtitle="Imported runtime experiments, newest first" actions={<ProvenanceBadge kind="runtime" />}
            bodyClass="!px-2 lg:max-h-none max-h-[40vh]">
            <ul className="space-y-1" aria-label="Experiments">
              {runtime.map((e) => (
                <li key={e.fingerprint}>
                  <button onClick={() => setSelected(e.fingerprint)} aria-current={e.fingerprint === current || undefined}
                    className={cx("w-full rounded-lg px-2.5 py-2 text-left transition-colors", e.fingerprint === current ? "bg-module/[0.09]" : "hover:bg-muted")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12.5px] font-medium text-fg">{e.experiment_id}</span>
                      <StatusBadge status={e.status} />
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11.5px] text-accent" title={e.command}>{e.command}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11.5px] text-fg-muted">
                      <span className="font-mono">{e.config_name} {short(e.config_sha256, 8)}</span> · {fmtTime(e.imported_at)}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">{Object.entries(e.counts).map(([k, n]) => <Badge key={k} tone={VERDICT[k]?.tone ?? "default"}>{n} {VERDICT[k]?.label ?? k}</Badge>)}</div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <div className="min-h-0 min-w-0 overflow-auto rounded-xl" role="region" aria-label="Experiment detail" tabIndex={0}>
            {current && <Detail fp={current} model={model} onModel={setModel} readOnly={readOnly} onDeleted={() => { setSelected(undefined); list.reload(); health.reload(); }} />}
          </div>
        </div>
      )}
    </>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone = status === "consistent" ? "ok" : status === "discrepancies" ? "bad" : "warn";
  return <Badge tone={tone}>{status}</Badge>;
}

function Pending() {
  return (
    <div className="grid grid-cols-1 gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <Card>
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-module/12 text-module"><Microscope className="size-6" /></span>
          <div>
            <h2 className="text-[17px] font-semibold text-fg">Runtime validation pending</h2>
            <p className="mt-1 text-[13.5px] text-fg-muted">
              No QNX runtime evidence has been imported. ChangeGuard never simulates runtime results: this workspace fills only with
              bundles recorded on a real QNX 8.0 target. Until then, every prediction is unverified.
            </p>
          </div>
        </div>
        <div className="mt-5">
          <div className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-fg-muted">How to produce evidence</div>
          <ol className="list-decimal space-y-2 pl-5 text-[13px] text-fg-2">
            <li>Set up an x86_64 Linux or Windows host with QNX SDP 8.0 and a QNX 8.0 QEMU or VM target (see <Mono>docs/QNX_SETUP.md</Mono>).</li>
            <li>Source the SDP environment so <Mono>qcc</Mono> is on PATH.</li>
            <li>Run the experiment plan. The script deploys the demo services, starts an isolated <Mono>slm -n /dev/slm-changeguard</Mono>, performs one allowlisted <Mono>slmctl</Mono> operation per experiment and fetches the results.</li>
            <li>Import the generated <Mono>evidence/*.json</Mono> bundles here.</li>
          </ol>
        </div>
      </Card>
      <TermWindow title="Experiment runner · host shell">
        <span className="text-term-muted"># on the x86_64 host with QNX SDP 8.0 (see docs/QNX_SETUP.md){"\n"}</span>
        <Prompt>source ~/qnx800/qnxsdp-env.sh</Prompt>
        <Prompt>export CG_TARGET=root@&lt;target-ip&gt;</Prompt>
        <span className="text-term-muted"># E1 / E2: does a plain restart of cg_logger stop stateless dependents?{"\n"}</span>
        <Prompt>qnx/scripts/run_experiments.sh E1 E2</Prompt>
        <span className="text-term-muted"># convert and check a run{"\n"}</span>
        <Prompt>changeguard evidence import-raw evidence/raw/&lt;id&gt; -o evidence/&lt;id&gt;.json</Prompt>
        <Prompt>changeguard evidence validate evidence/&lt;id&gt;.json</Prompt>
        <span className="text-term-muted">{"\n"}# no output is shown here until a real run is imported</span>
      </TermWindow>
    </div>
  );
}

function Prompt({ children }: { children: ReactNode }) {
  return <span className="block"><span className="select-none text-[#34d399]">$ </span>{children}</span>;
}

export function TermWindow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="term overflow-hidden rounded-xl border border-black/20 shadow-pop" aria-label={title}>
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-[#f87171]/80" /><span className="size-2.5 rounded-full bg-[#fbbf24]/80" /><span className="size-2.5 rounded-full bg-[#34d399]/80" />
        <span className="ml-2 inline-flex items-center gap-1.5 text-[12px] text-term-muted"><Terminal className="size-3.5" />{title}</span>
      </div>
      <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap px-4 py-3 font-mono text-[12.5px] leading-6">{children}</pre>
    </section>
  );
}

function Detail({ fp, model, onModel, onDeleted, readOnly }: { fp: string; model: ModelId; onModel: (m: ModelId) => void; onDeleted: () => void; readOnly?: boolean }) {
  const d = useAsync(() => api.getEvidence(fp, model), [fp, model]);
  if (d.loading && !d.data) return <Skeleton className="h-80" />;
  if (d.error) return <ErrorState error={d.error} onRetry={d.reload} />;
  if (!d.data) return null;
  const v = d.data.validation;
  const delFn = readOnly ? undefined : async () => {
    if (!confirm(`Delete experiment ${d.data!.bundle.experiment_id} from the local evidence store?`)) return;
    await api.deleteEvidence(fp);
    onDeleted();
  };
  return (
    <div className="space-y-[var(--d-gap)]">
      <div className="grid grid-cols-1 gap-[var(--d-gap)] 2xl:grid-cols-[380px_minmax(0,1fr)]">
        <Provenance d={d.data} onDelete={delFn} />
        {"error" in v ? <ErrorState error={new Error(v.error)} /> : <Comparison v={v} model={model} onModel={onModel} />}
      </div>
      <Timeline b={d.data.bundle} />
      {"error" in v ? null : <Questions v={v} />}
      <Commands b={d.data.bundle} />
    </div>
  );
}

function Provenance({ d, onDelete }: { d: EvidenceDetail; onDelete?: () => void }) {
  const b = d.bundle;
  const env = b.environment;
  return (
    <Card title="Evidence provenance" actions={<><ProvenanceBadge kind="runtime" />{onDelete && <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={onDelete} title="Delete from local store" />}</>}>
      <KV items={[
        ["Experiment", <Mono key="e">{b.experiment_id}</Mono>],
        ["Operation", <Mono key="o">{b.command}</Mono>],
        ["Exit code", b.operation_result ? <span key="x" className="tabular-nums">{b.operation_result.exit_code} <span className="text-fg-subtle">(recorded verbatim; undocumented)</span></span> : "not recorded"],
        ["Configuration", <span key="c">{b.config_name} · <span className="font-mono text-xs">{short(b.config_sha256, 16)}</span></span>],
        ["Target cksum", env.config_cksum ?? "—"],
        ["Target", env.uname ?? "—"],
        ["Hostname", env.hostname ?? "—"],
        ["slm / slmctl", `${env.slm_path ?? "?"} · ${env.slmctl_path ?? "?"}`],
        ["Control path", env.control_path ?? "—"],
        ["slogger2", env.slogger2_running ? `${env.slogger2_running} process(es)` : "—"],
        ["Completed", b.done_status ?? "DONE marker missing"],
        ["Raw files", `${Object.keys(b.raw_files).length} (sha256 recorded)`],
        ["Bundle id", <span key="f" className="font-mono text-xs">{short(d.fingerprint, 16)}</span>],
        ["Imported", fmtTime(b.imported_at)],
      ]} />
      {(b.errors.length > 0 || b.import_warnings.length > 0) && (
        <div className="mt-3 space-y-1 text-xs">
          {b.errors.map((e, i) => <div key={i} className="text-bad">target error: {e}</div>)}
          {b.import_warnings.map((e, i) => <div key={i} className="text-warn">import: {e}</div>)}
        </div>
      )}
    </Card>
  );
}

function ModelSwitch({ model, onModel }: { model: ModelId; onModel: (m: ModelId) => void }) {
  return (
    <div role="radiogroup" aria-label="Prediction model" className="inline-flex rounded-lg border border-line p-0.5 text-[12px]">
      {([["3", "Current v3"], ["2", "v2"], ["1", "Original v1"]] as const).map(([m, label]) => (
        <button key={m} role="radio" aria-checked={model === m} onClick={() => onModel(m)}
          className={cx("rounded-md px-2 py-1", model === m ? "bg-module/[0.12] font-medium text-fg" : "text-fg-muted hover:text-fg")}>{label}</button>
      ))}
    </div>
  );
}

function Comparison({ v, model, onModel }: { v: ValidationResult; model: ModelId; onModel: (m: ModelId) => void }) {
  return (
    <Card title="Predicted vs observed" subtitle={`Validated against prediction model v${v.model_version}${v.model_version === "1" ? " (original, kept for comparison)" : ""} · stability: pre ${v.stability.pre ?? "?"} · post ${v.stability.post ?? "?"}`}
      actions={<><ModelSwitch model={model} onModel={onModel} /><StatusBadge status={v.status} /></>}>
      <Table head={["Component", "Predicted", "Observed", "Verdict", "PID before → after", "Basis"]} dense>
        {v.components.map((c) => (
          <tr key={c.component}>
            <Td mono className="text-fg">{c.component}</Td>
            <Td><OutcomeBadge outcome={c.predicted} /></Td>
            <Td>{c.observed.replace("_", " ")}</Td>
            <Td><Badge tone={VERDICT[c.verdict].tone}>{VERDICT[c.verdict].label}</Badge></Td>
            <Td mono className="whitespace-nowrap">{c.observation.pre_pid ?? "—"} → <span className={c.observation.pre_pid !== c.observation.post_pid ? "text-warn" : ""}>{c.observation.post_pid ?? "—"}</span></Td>
            <Td className="min-w-[240px] text-fg-muted">{c.explanation} {c.observation.basis.join(" ")}</Td>
          </tr>
        ))}
      </Table>
      <ul className="mt-3 space-y-0.5 text-[11.5px] text-fg-subtle">{v.caveats.map((c, i) => <li key={i}>• {c}</li>)}</ul>
    </Card>
  );
}

const EVENT_VAR: Record<string, string> = {
  START: "--cg-ok", READY: "--cg-info", STOP: "--cg-bad", SERVER_LOST: "--cg-warn", SERVER_CONNECTED: "--cg-hypo",
  LOGGER_LOST: "--cg-warn", LOGGER_CONNECTED: "--cg-hypo", ERROR: "--cg-bad",
};
const TL_VARS = ["--cg-ok", "--cg-info", "--cg-bad", "--cg-warn", "--cg-hypo", "--cg-line", "--cg-fg-muted", "--cg-fg-2", "--cg-surface", "--cg-accent-mark"] as const;

function Timeline({ b }: { b: EvidenceBundle }) {
  const [hover, setHover] = useState<ServiceEvent>();
  const col = useThemeColors(TL_VARS) as Record<string, string>;
  const EVENT_COLOR = Object.fromEntries(Object.entries(EVENT_VAR).map(([k, v]) => [k, col[v]]));
  const { lanes, t0, t1, phases, events } = useMemo(() => {
    const comps = [...new Set(b.service_events.map((e) => e.component))].sort();
    const op = b.phases.find((p) => p.name === "operation");
    const times = [...b.service_events.map((e) => e.ts_ms), ...b.phases.flatMap((p) => [p.begin_ms, p.end_ms]).filter((x): x is number => x !== null)];
    const lo = op?.begin_ms ? Math.min(op.begin_ms - 1500, ...times.filter((t) => t >= op.begin_ms! - 1500)) : Math.min(...times);
    const hi = Math.max(...times);
    return {
      lanes: comps, t0: lo, t1: hi === lo ? lo + 1 : hi,
      phases: b.phases.filter((p) => p.begin_ms && p.end_ms && ["pre", "operation", "post"].includes(p.name)),
      events: b.service_events.filter((e) => e.ts_ms >= lo),
    };
  }, [b]);
  if (!lanes.length) return <Card title="Event timeline"><p className="text-sm text-fg-muted">No lifecycle events were recorded by the services.</p></Card>;
  const W = 1000, laneH = 34, top = 26, left = 120;
  const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (W - left - 20);
  const H = top + lanes.length * laneH + 10;
  const opBegin = b.phases.find((p) => p.name === "operation")?.begin_ms;
  return (
    <Card title="Event timeline" subtitle="Lifecycle lines written by each service, aligned with the experiment phases (wall-clock ms on the target)">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[760px]" role="img" aria-label="Service lifecycle event timeline">
          {phases.map((p) => (
            <g key={p.name}>
              <rect x={x(Math.max(p.begin_ms!, t0))} y={top - 6} width={Math.max(2, x(p.end_ms!) - x(Math.max(p.begin_ms!, t0)))} height={H - top}
                fill={p.name === "operation" ? col["--cg-accent-mark"] : col["--cg-fg-muted"]} fillOpacity={p.name === "operation" ? 0.1 : 0.05} />
              <text x={x(Math.max(p.begin_ms!, t0)) + 4} y={14} fill={col["--cg-fg-muted"]} fontSize="10">{p.name}{p.result ? ` · ${p.result}` : ""}</text>
            </g>
          ))}
          {lanes.map((c, i) => (
            <g key={c}>
              <line x1={left} x2={W - 20} y1={top + i * laneH + laneH / 2} y2={top + i * laneH + laneH / 2} stroke={col["--cg-line"]} />
              <text x={8} y={top + i * laneH + laneH / 2 + 4} fill={col["--cg-fg-2"]} fontSize="11" fontFamily="var(--font-mono)">{c}</text>
            </g>
          ))}
          {events.map((e, i) => {
            const lane = lanes.indexOf(e.component);
            const cy = top + lane * laneH + laneH / 2;
            return (
              <g key={i} onMouseEnter={() => setHover(e)} onMouseLeave={() => setHover(undefined)} className="cursor-pointer">
                <circle cx={x(e.ts_ms)} cy={cy} r={11} fill="transparent" />
                <circle cx={x(e.ts_ms)} cy={cy} r={hover === e ? 6.5 : 5} fill={EVENT_COLOR[e.event] ?? col["--cg-fg-muted"]} stroke={col["--cg-surface"]} strokeWidth={2} />
              </g>
            );
          })}
        </svg>
      </div>
      <div className="mt-2 flex min-h-[22px] flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-3 text-fg-muted">
          {Object.entries(EVENT_COLOR).slice(0, 5).map(([k, c]) => <span key={k} className="inline-flex items-center gap-1"><i className="size-2 rounded-full" style={{ background: c }} />{k}</span>)}
        </div>
        {hover && (
          <div className="font-mono text-fg-2">
            {hover.component} · {hover.event} · pid {hover.pid} · {opBegin ? `${hover.ts_ms - opBegin >= 0 ? "+" : ""}${hover.ts_ms - opBegin} ms` : hover.ts_ms} {hover.detail && `· ${hover.detail}`}
          </div>
        )}
      </div>
    </Card>
  );
}

function Questions({ v }: { v: ValidationResult }) {
  return (
    <Card title="Uncertainty resolution for this experiment" subtitle="Applies to this configuration and target only">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {v.questions.map((q) => (
          <div key={q.question_id} className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-fg-2">{q.question_id}</span>
              <Badge tone={q.status === "not_tested" ? "muted" : q.status === "contradictory" ? "bad" : "violet"}>{q.status.replace(/_/g, " ")}</Badge></div>
            <p className="mt-1.5 text-[13px] text-fg-muted">{q.detail}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Commands({ b }: { b: EvidenceBundle }) {
  const [i, setI] = useState(0);
  const c = b.commands[i];
  return (
    <Card title="Recorded commands" subtitle="Verbatim output captured on the target" icon={<FileJson className="size-4" />}>
      {b.commands.length === 0 ? <p className="text-[13px] text-fg-muted">The bundle contains no command records.</p> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <ul className="max-h-[420px] space-y-1 overflow-y-auto">
            {b.commands.map((x, k) => (
              <li key={k}>
                <button onClick={() => setI(k)} className={cx("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px]", k === i ? "bg-module/10 text-fg" : "text-fg-2 hover:bg-muted")}>
                  <span className={cx("size-1.5 shrink-0 rounded-full", x.exit_code === 0 ? "bg-ok" : "bg-bad")} />
                  <span className="flex-1 truncate font-mono">{x.name}</span>
                  <span className="text-[11px] text-fg-subtle">{x.end_ms - x.start_ms} ms</span>
                </button>
              </li>
            ))}
          </ul>
          {c && (
            <TermWindow title={`${c.name} · exit ${c.exit_code}`}>
              <Prompt>{c.command}</Prompt>
              {c.stdout || <span className="text-term-muted">(no stdout)</span>}
              {c.stderr ? <span className="text-[#fca5a5]">{`\n--- stderr ---\n${c.stderr}`}</span> : null}
            </TermWindow>
          )}
        </div>
      )}
    </Card>
  );
}
