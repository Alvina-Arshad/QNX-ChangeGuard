import { ArrowRight, CircleCheck, CircleDashed, CircleX, Factory, FlaskConical, History, Loader2, Play, PlayCircle } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { ScenarioInfo, ScenarioResult } from "../api/types";
import { Badge, Button, Card, cx, EmptyState, ErrorState, ProvenanceBadge, Segmented, Skeleton, StatusPill, Table, Td } from "../components/ui";
import { XmlView } from "../components/XmlView";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

type RunState = { loading?: boolean; result?: ScenarioResult; error?: Error };

interface BatchRun { at: Date; total: number; passed: number; failed: string[] }

/** Scenarios tab of Tests & reports. Results come from POST /api/testlab/{id}/run; nothing is precomputed. */
export function ScenariosTab() {
  const list = useAsync(() => api.testlab(), []);
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [selected, setSelected] = useState<string>();
  const [runningAll, setRunningAll] = useState(false);
  const [history, setHistory] = useState<BatchRun[]>([]);

  const runOne = async (id: string): Promise<boolean> => {
    setRuns((r) => ({ ...r, [id]: { loading: true } }));
    try {
      const result = await api.runScenario(id);
      setRuns((r) => ({ ...r, [id]: { result } }));
      return result.passed;
    } catch (e) {
      setRuns((r) => ({ ...r, [id]: { error: e as Error } }));
      return false;
    }
  };
  const runAll = async () => {
    if (!list.data) return;
    setRunningAll(true);
    const failed: string[] = [];
    for (const s of list.data) if (!(await runOne(s.id))) failed.push(s.id);
    setHistory((h) => [{ at: new Date(), total: list.data!.length, passed: list.data!.length - failed.length, failed }, ...h].slice(0, 5));
    setRunningAll(false);
  };

  const done = Object.values(runs).filter((r) => r.result);
  const passed = done.filter((r) => r.result!.passed).length;
  const sel = selected ? list.data?.find((s) => s.id === selected) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 basis-[420px] text-[12.5px] leading-snug text-fg-muted">
          Reproducible scenarios run through the same engine as the CLI and the API. Each declares its expected results; the lab shows what the engine actually produced.
          Inputs are <span className="font-medium text-fg-2">synthetic</span>: they test ChangeGuard's logic and say nothing about how QNX behaves.
        </p>
        {list.data && list.data.length > 0 && <span className="text-[12.5px] text-fg-muted">{list.data.length} scenarios</span>}
        {done.length > 0 && <StatusPill status={passed === done.length ? "pass" : "fail"}>{passed} of {done.length} run passed</StatusPill>}
        <Button variant="primary" size="sm" icon={<PlayCircle className="size-4" />} onClick={runAll} disabled={runningAll || !list.data?.length}>{runningAll ? "Running…" : "Run all scenarios"}</Button>
      </div>
      {history.length > 0 && (
        <p className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted"><History className="size-3.5" />
          Run history (this browser session): {history.map((h) => `${h.at.toLocaleTimeString()} ${h.passed}/${h.total}`).join(" · ")}
        </p>
      )}
      {list.loading && !list.data ? <Skeleton className="h-64" /> : list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : !list.data?.length ? (
        <EmptyState icon={<FlaskConical className="size-6" />} title="No scenarios found">The examples/scenarios directory is empty or missing.</EmptyState>
      ) : (
        <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.3fr)]" style={{ ["--fill-min" as string]: "400px" }}>
          <div className="min-h-0 space-y-3 overflow-auto rounded-xl lg:pr-1" role="region" aria-label="Scenario list" tabIndex={0}>
          {[
            { title: "Industry examples", hint: "Original synthetic SLM configurations, each showing a different regression. Open one to review it like your own files.", items: list.data.filter((s) => s.industry) },
            { title: "Engine scenarios", hint: "Focused cases for the parser, diff, impact and validation engines.", items: list.data.filter((s) => !s.industry) },
          ].filter((g) => g.items.length).map((g) => (
            <section key={g.title} aria-label={g.title} className="space-y-1.5">
              <div>
                <h3 className="text-[13px] font-semibold text-fg">{g.title} <span className="font-normal text-fg-subtle">({g.items.length})</span></h3>
                <p className="text-[12px] leading-snug text-fg-muted">{g.hint}</p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
                {g.items.map((s) => <ScenarioCard key={s.id} s={s} run={runs[s.id]} active={s.id === selected}
                  onSelect={() => setSelected(s.id)} onRun={() => { setSelected(s.id); void runOne(s.id); }} />)}
              </div>
            </section>
          ))}
          </div>
          <div className="min-h-0 min-w-0 overflow-auto rounded-xl" role="region" aria-label="Scenario detail" tabIndex={0}>
          {sel ? <ScenarioDetail s={sel} run={runs[sel.id]} onRun={() => void runOne(sel.id)} /> : (
            <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-fg-muted">Select a scenario to see its expected and actual results.</p>
          )}
          </div>
        </div>
      )}
    </>
  );
}

function ScenarioCard({ s, run, active, onSelect, onRun }: { s: ScenarioInfo; run?: RunState; active: boolean; onSelect: () => void; onRun: () => void }) {
  const st = run?.loading ? "running" : run?.result ? (run.result.passed ? "passed" : "failed") : run?.error ? "error" : "not run";
  return (
    <div className={cx("flex flex-col rounded-xl border bg-surface px-3 py-2.5 shadow-card transition-colors",
      active ? "border-module ring-2 ring-module/15" : "border-line hover:border-line-strong")}>
      <button onClick={onSelect} className="flex-1 text-left">
        <div className="flex items-center justify-between gap-2">
          {s.industry
            ? <Badge tone="info"><Factory className="size-3" />{s.industry}</Badge>
            : <Badge tone={s.kind === "validation" ? "violet" : "muted"}>{s.kind}</Badge>}
          <span className={cx("inline-flex items-center gap-1 text-[12px] font-medium",
            st === "passed" ? "text-ok" : st === "failed" || st === "error" ? "text-bad" : "text-fg-subtle")}>
            {st === "running" ? <Loader2 className="size-3.5 animate-spin" /> : st === "passed" ? <CircleCheck className="size-3.5" /> : st === "not run" ? <CircleDashed className="size-3.5" /> : <CircleX className="size-3.5" />}
            {st}
          </span>
        </div>
        <div className="mt-1.5 text-[13.5px] font-semibold leading-snug text-fg">{s.title}</div>
        <div className="mt-0.5 line-clamp-2 text-[12px] text-fg-muted" title={s.description}>{s.description}</div>
      </button>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="font-mono text-[11px] text-fg-subtle">{s.id}</span>
        <Button size="sm" variant="ghost" icon={<Play className="size-3.5" />} onClick={onRun} disabled={run?.loading}>Run</Button>
      </div>
    </div>
  );
}

function ScenarioDetail({ s, run, onRun }: { s: ScenarioInfo; run?: RunState; onRun: () => void }) {
  const [xml, setXml] = useState<"baseline" | "updated">("updated");
  const r = run?.result;
  return (
    <div className="space-y-[var(--d-gap)]">
      <Card title={s.title} subtitle={<span className="font-mono">{s.id}</span>}
        actions={<><ProvenanceBadge kind="synthetic" />{s.kind === "configuration" && <OpenInAnalysis id={s.id} />}<Button size="sm" variant="primary" icon={<Play className="size-3.5" />} onClick={onRun} disabled={run?.loading}>Run</Button></>}>
        <p className="text-[13px] text-fg-2">{s.description}</p>
      </Card>
      {run?.loading && <Skeleton className="h-40" />}
      {run?.error && <ErrorState error={run.error} onRetry={onRun} />}
      {!run && <Card><p className="text-sm text-fg-muted">Not run yet. Results appear here after you run the scenario.</p></Card>}
      {r && (
        <>
          <Card title="Expected versus actual" actions={<StatusPill status={r.passed ? "pass" : "fail"}>{r.passed ? "All expectations met" : "Expectation failed"}</StatusPill>}>
            <Table head={["Expectation", "Expected", "Actual", ""]} dense>
              {r.expectations.map((e) => (
                <tr key={e.name}>
                  <Td className="text-fg-2">{e.name}</Td>
                  <Td mono>{e.expected}</Td>
                  <Td mono className={e.passed ? "text-fg-2" : "text-bad"}>{e.actual}</Td>
                  <Td>{e.passed ? <Badge tone="ok">match</Badge> : <Badge tone="bad">mismatch</Badge>}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Explanation r={r} />
          {(r.baseline_xml || r.updated_xml) && (
            <Card title="Input configuration" actions={<Segmented value={xml} onChange={setXml} options={[
              ...(r.baseline_xml ? [{ value: "baseline" as const, label: "baseline.xml" }] : []),
              ...(r.updated_xml ? [{ value: "updated" as const, label: "updated.xml" }] : []),
            ]} />}>
              <XmlView text={(xml === "baseline" ? r.baseline_xml : r.updated_xml) ?? r.baseline_xml ?? r.updated_xml ?? ""} maxHeight="22rem" />
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** Shows the engine output the expectations were checked against: diagnostics, checks or verdicts. */
function Explanation({ r }: { r: ScenarioResult }) {
  const d = r.detail as {
    issues?: { severity: string; code: string; message: string; line: number | null }[];
    checks?: { id: string; triggered: boolean; detail: string[] }[];
    impact?: { command: string; categories: Record<string, string> };
    validation?: { status: string; components: { component: string; verdict: string; explanation: string }[] };
  };
  type Row = { k: string; tone: "bad" | "warn" | "muted" | "violet" | "info"; v: string };
  const rows: Row[] = [
    ...(d.issues ?? []).map((i): Row => ({ k: i.code, tone: i.severity === "error" ? "bad" : i.severity === "warning" ? "warn" : "muted", v: `${i.line ? `line ${i.line}: ` : ""}${i.message}` })),
    ...(d.checks ?? []).filter((c) => c.triggered).map((c): Row => ({ k: `check: ${c.id}`, tone: "warn", v: c.detail.join("; ") })),
    ...Object.entries(d.impact?.categories ?? {}).filter(([, c]) => c !== "unaffected").map(([name, c]): Row => ({ k: name, tone: "info", v: `${c.replace(/_/g, " ")} under ${d.impact!.command}` })),
    ...(d.validation?.components ?? []).map((c): Row => ({ k: `${c.component}: ${c.verdict.replace(/_/g, " ")}`, tone: "violet", v: c.explanation })),
  ];
  const status = d.validation?.status;
  if (!rows.length) return null;
  return (
    <Card title="Engine output" subtitle={status ? `Validation status: ${status}` : "Diagnostics, triggered checks and impact categories"}>
      <ul className="space-y-1.5 text-[13px]">
        {rows.map((x, i) => <li key={i} className="flex gap-2"><Badge tone={x.tone}>{x.k}</Badge><span className="text-fg-2">{x.v}</span></li>)}
      </ul>
    </Card>
  );
}

/** Loads the scenario's two XML files as the workspace pair (stored as source "example") and opens the Overview. */
function OpenInAnalysis({ id }: { id: string }) {
  const { loadExample, demoLoading } = useWorkspace();
  const nav = useNavigate();
  const [error, setError] = useState<string>();
  return (
    <>
      {error && <span role="alert" className="text-[12px] text-bad">{error}</span>}
      <Button size="sm" variant="secondary" icon={<ArrowRight className="size-3.5" />} disabled={demoLoading}
        onClick={async () => {
          setError(undefined);
          try { await loadExample(id); nav("/"); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        }}>Open in analysis</Button>
    </>
  );
}
