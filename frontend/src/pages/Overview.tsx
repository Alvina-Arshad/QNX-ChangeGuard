import { AlertTriangle, ArrowRight, ChevronRight, CircleCheck, CircleX, History as HistoryIcon, Plus } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { PairAnalysis } from "../api/types";
import { BlastChart, ChartViewToggle, type ChartView } from "../components/BlastChart";
import { WithAnalysis } from "../components/NeedPair";
import { useUi } from "../components/Shell";
import {
  Badge, Button, cx, Drawer, ErrorState, PageHeader, ProvenanceBadge, Skeleton, StatusPill, Table, Td, type Tone,
} from "../components/ui";
import { fmtTime, fmtValue, short } from "../lib/format";
import { checklist, readAnalysis, type CheckItem, type Insight } from "../lib/insights";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

/** Secondary detail opens in a right-hand drawer (kept in the URL, so it can be linked and survives reload). */
type Panel = "gates" | "changes" | "diagnostics" | "technical" | "history";
const PANELS: Panel[] = ["gates", "changes", "diagnostics", "technical", "history"];

function usePanel(): [Panel | undefined, (p?: Panel) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get("panel");
  const panel = PANELS.includes(raw as Panel) ? (raw as Panel) : undefined;
  const set = useCallback((p?: Panel) => setParams((cur) => {
    const n = new URLSearchParams(cur);
    if (p) n.set("panel", p);
    else n.delete("panel");
    return n;
  }, { replace: true }), [setParams]);
  return [panel, set];
}

export default function Overview() {
  const { openPair } = useUi();
  const { analysis } = useWorkspace();
  const [panel, setPanel] = usePanel();
  const close = useCallback(() => setPanel(undefined), [setPanel]);
  return (
    <>
      <PageHeader module="overview" title="Configuration overview" subtitle="Review a configuration change before you deploy it."
        actions={<>
          <Button variant="ghost" icon={<HistoryIcon className="size-4" />} onClick={() => setPanel("history")}>History</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openPair(analysis.data ? "upload" : "select")}>New analysis</Button>
        </>} />
      <WithAnalysis>{(a) => <Body a={a} open={setPanel} />}</WithAnalysis>
      {panel === "history" && <HistoryDrawer onClose={close} />}
      {panel && panel !== "history" && analysis.data && <DetailDrawer a={analysis.data} panel={panel} onClose={close} />}
    </>
  );
}

const STATUS: Record<Insight["status"], { Icon: typeof CircleCheck; bar: string; bg: string; text: string; label: string }> = {
  pass: { Icon: CircleCheck, bar: "border-l-ok", bg: "bg-ok/[0.05]", text: "text-ok", label: "No blocking findings" },
  advisory: { Icon: AlertTriangle, bar: "border-l-warn", bg: "bg-warn/[0.06]", text: "text-warn", label: "Read the advisory findings" },
  review: { Icon: AlertTriangle, bar: "border-l-warn", bg: "bg-warn/[0.06]", text: "text-warn", label: "Configuration requires review" },
  invalid: { Icon: CircleX, bar: "border-l-bad", bg: "bg-bad/[0.05]", text: "text-bad", label: "Configuration is invalid" },
};

function Body({ a, open }: { a: PairAnalysis; open: (p: Panel) => void }) {
  const { health } = useWorkspace();
  const nav = useNavigate();
  const i = readAnalysis(a);
  const s = STATUS[i.status];
  const [chartView, setChartView] = useState<ChartView>("chart");
  const items = checklist(a, i, health.data?.runtime_experiments);
  const nServices = Object.keys(a.updated.components).length;
  const nBase = Object.keys(a.baseline.components).length;
  const act = (k: CheckItem["key"]) => (k === "runtime" ? nav("/validation") : open(k));

  return (
    <>
      <ConfigToolbar a={a} onDetails={() => open("technical")} />

      <section aria-label={`Analysis result: ${s.label}`} className={cx("flex animate-fade-in flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-l-4 border-line px-5 py-4", s.bar, s.bg)}>
        <s.Icon className={cx("size-5 shrink-0", s.text)} aria-hidden />
        <div className="min-w-0 flex-1 basis-[300px]">
          <h2 className="text-[16px] font-semibold tracking-tight text-fg">{i.headline}</h2>
          <p className="mt-0.5 text-[14px] text-fg-2">{i.summary}</p>
        </div>
        <Button onClick={() => open(i.status === "invalid" ? "diagnostics" : "gates")}>
          {i.status === "pass" ? "View quality gates" : "Review issue"} <ArrowRight className="size-4" />
        </Button>
      </section>

      <section aria-label="Summary" className="grid animate-fade-in grid-cols-2 rounded-xl border border-line bg-surface lg:grid-cols-4">
        <Metric label="Services" value={nServices} hint={nServices === nBase ? "Same as the baseline" : `${nBase} in the baseline`} />
        <Metric label="Modified" value={i.changedComponents.length} tone={i.changedComponents.length ? "info" : "default"} hint={`${a.diff.changes.length} change(s)`} />
        <Metric label="Dependency errors" value={i.errors} tone={i.errors ? "bad" : "ok"} hint={i.warnings ? `${i.warnings} warning(s)` : "No warnings"} />
        <Metric label="Certain restart impact" value={i.maxCertain.updated} tone={i.maxCertain.updated > i.maxCertain.baseline ? "warn" : "default"}
          hint={`Baseline ${i.maxCertain.baseline}`} />
      </section>

      <div className="grid grid-cols-1 gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1.75fr)_minmax(300px,1fr)]">
        <section aria-label="Restart impact" className="min-w-0 animate-fade-in rounded-xl border border-line bg-surface p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-fg">Restart impact <ProvenanceBadge kind="static" /></h2>
              <p className="mt-0.5 text-[13px] text-fg-muted">
                Other services stopped by <code className="font-mono text-[12.5px]">slmctl restart{a.ignore_stateless ? " -s" : ""} &lt;service&gt;</code>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ChartViewToggle value={chartView} onChange={setChartView} />
              <Link to={i.worst ? `/architecture?c=${encodeURIComponent(i.worst.target)}&simulate=1` : "/architecture"}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">Explore <ArrowRight className="size-3.5" /></Link>
            </div>
          </div>
          <BlastChart data={a.blast_radius} view={chartView} />
        </section>

        <section aria-label="Review checklist" className="animate-fade-in self-start rounded-xl border border-line bg-surface p-5">
          <h2 className="text-[15px] font-semibold text-fg">Review checklist</h2>
          <ul className="mt-2 divide-y divide-line">
            {items.map((it) => (
              <li key={it.key}>
                <button onClick={() => act(it.key)} className="group flex w-full items-center gap-3 rounded-lg px-1 py-3.5 text-left transition-colors hover:bg-muted/60">
                  <span className={cx("size-2 shrink-0 rounded-full", DOT[it.tone])} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-fg">{it.title}</span>
                    <span className="block text-[13px] text-fg-muted">{it.detail}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

const DOT: Record<CheckItem["tone"], string> = { bad: "bg-bad", warn: "bg-warn", ok: "bg-ok", info: "bg-info", muted: "bg-fg-subtle" };
const TONE_VALUE: Partial<Record<Tone, string>> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-info" };

function Metric({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint: string; tone?: Tone }) {
  return (
    <div className="min-w-0 border-line px-5 py-4 [&:nth-child(2)]:border-l [&:nth-child(4)]:border-l max-lg:[&:nth-child(n+3)]:border-t lg:[&:nth-child(3)]:border-l">
      <div className="text-[13px] text-fg-muted">{label}</div>
      <div className={cx("mt-1 text-[30px] font-semibold leading-tight tracking-tight tabular-nums", TONE_VALUE[tone] ?? "text-fg")}>{value}</div>
      <div className="truncate text-[12.5px] text-fg-subtle" title={hint}>{hint}</div>
    </div>
  );
}

/** The single configuration toolbar on this page (the top-bar selector is hidden here to avoid a duplicate). */
function ConfigToolbar({ a, onDetails }: { a: PairAnalysis; onDetails: () => void }) {
  const { openPair } = useUi();
  return (
    <div className="flex animate-fade-in flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface px-5 py-3">
      <span className="text-[13px] text-fg-muted">Comparing</span>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="truncate font-mono text-[13.5px] font-medium text-fg" title={`Baseline · sha256 ${a.baseline.sha256}`}>{a.baseline.source}</span>
        <ArrowRight className="size-4 shrink-0 text-fg-subtle" aria-label="to" />
        <span className="truncate font-mono text-[13.5px] font-medium text-fg" title={`Updated · sha256 ${a.updated.sha256}`}>{a.updated.source}</span>
      </span>
      <span className="text-[13px] text-fg-muted">mode <code className="font-mono text-fg-2">restart{a.ignore_stateless ? " -s" : ""}</code></span>
      <span className="ml-auto flex items-center gap-4">
        <button onClick={onDetails} className="text-[13px] text-fg-muted hover:text-fg hover:underline">Technical details</button>
        <button onClick={() => openPair("select")} aria-label="Change configuration pair" className="text-[13px] font-medium text-accent hover:underline">Change files</button>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- drawers

function DetailDrawer({ a, panel, onClose }: { a: PairAnalysis; panel: Exclude<Panel, "history">; onClose: () => void }) {
  const i = readAnalysis(a);
  if (panel === "gates") {
    const passing = a.checks.filter((c) => !c.triggered);
    return (
      <Drawer title="Quality gate details" subtitle={`${i.failing.length} blocking · ${i.advisory.length} advisory · ${passing.length} passing`} onClose={onClose}
        footer={<>
          {i.worst && <Button variant="primary" to={`/simulator?target=${encodeURIComponent(i.worst.target)}`}>Open impact simulator</Button>}
          <Button to="/quality?tab=gates">Configure gates</Button>
        </>}>
        <p className="text-[14px] leading-relaxed text-fg-2">{i.explanation}</p>
        <div className="mt-5 space-y-3">
          {[...i.failing.map((c) => ({ c, blocking: true })), ...i.advisory.map((c) => ({ c, blocking: false }))].map(({ c, blocking }) => (
            <div key={c.id} className={cx("rounded-xl p-4", blocking ? "bg-bad/[0.06]" : "bg-warn/[0.07]")}>
              <div className={cx("text-[13px] font-semibold", blocking ? "text-bad" : "text-warn")}>{blocking ? "Blocking issue" : "Advisory"}</div>
              <div className="mt-0.5 text-[14px] font-medium text-fg">{c.description}</div>
              <div className="mt-0.5 font-mono text-[12px] text-fg-muted">{c.id}</div>
              {c.detail.length > 0 && (
                <ul className="mt-2.5 space-y-1 text-[12.5px] text-fg-2">{c.detail.map((d, k) => <li key={k} className="font-mono">{d}</li>)}</ul>
              )}
            </div>
          ))}
        </div>
        {i.worst && (
          <div className="mt-6">
            <h3 className="text-[14px] font-semibold text-fg">Largest increase</h3>
            <p className="mt-0.5 font-mono text-[13px] text-fg-muted">restart {i.worst.target}</p>
            <div className="mt-3 flex items-center gap-8">
              <Figure value={i.worst.baseline_certain ?? 0} label="Baseline" />
              <ArrowRight className="size-4 text-fg-subtle" aria-hidden />
              <Figure value={i.worst.updated_certain ?? 0} label="Updated" cls="text-warn" />
            </div>
            <p className="mt-2 text-[12.5px] text-fg-muted">Services that will certainly be stopped. Static prediction; not observed on a target.</p>
          </div>
        )}
        <div className="mt-6">
          <h3 className="text-[14px] font-semibold text-fg">Passing</h3>
          <ul className="mt-2 space-y-2.5">
            {passing.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 text-[13px]">
                <span><span className="font-mono text-fg-2">{c.id}</span><span className="block text-fg-muted">{c.description}</span></span>
                <StatusPill status="pass">Passing</StatusPill>
              </li>
            ))}
            {passing.length === 0 && <li className="text-[13px] text-fg-muted">None.</li>}
          </ul>
        </div>
      </Drawer>
    );
  }
  if (panel === "changes") {
    const rank = (s: string) => ({ high: 0, medium: 1, low: 2 })[s] ?? 3;
    return (
      <Drawer title="Configuration changes" subtitle={`${a.diff.changes.length} change(s) in ${i.changedComponents.length} component(s)`} onClose={onClose}
        footer={<Button variant="primary" to="/review">Open configuration review</Button>}>
        {a.diff.changes.length === 0 ? <p className="text-[14px] text-fg-muted">The configurations are semantically identical.</p> : (
          <ul className="space-y-4">
            {[...a.diff.changes].sort((x, y) => rank(x.significance) - rank(y.significance)).map((c, k) => (
              <li key={k} className="border-b border-line pb-4 last:border-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[13.5px] font-medium text-fg">{c.component}</span>
                  <span className="text-[13px] text-fg-muted">{c.kind} {c.field ?? c.scope}</span>
                  <Badge tone={c.significance === "high" ? "bad" : c.significance === "medium" ? "warn" : "muted"} className="ml-auto">{c.significance}</Badge>
                </div>
                <div className="mt-1.5 break-words font-mono text-[12.5px] text-fg-muted">{fmtValue(c.before)} → <span className="text-fg">{fmtValue(c.after)}</span></div>
                <p className="mt-1.5 text-[13px] text-fg-2">{c.note}</p>
              </li>
            ))}
          </ul>
        )}
      </Drawer>
    );
  }
  if (panel === "diagnostics") {
    return (
      <Drawer title="Diagnostics" subtitle={a.updated.source} onClose={onClose} footer={<Button variant="primary" to="/review">Open configuration review</Button>}>
        {a.updated.issues.length === 0 ? <p className="text-[14px] text-fg-muted">The updated configuration has no errors or warnings.</p> : (
          <ul className="space-y-4">
            {a.updated.issues.map((x, k) => (
              <li key={k}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={x.severity === "error" ? "bad" : x.severity === "warning" ? "warn" : "info"}>{x.severity}</Badge>
                  <span className="font-mono text-[12.5px] text-fg-2">{x.code}</span>
                  {x.line ? <span className="text-[12.5px] text-fg-subtle">line {x.line}</span> : null}
                </div>
                <p className="mt-1 text-[13.5px] text-fg-2">{x.message}</p>
              </li>
            ))}
          </ul>
        )}
      </Drawer>
    );
  }
  return (
    <Drawer title="Technical details" subtitle="Fingerprints, mode and assumptions" onClose={onClose}>
      <dl className="space-y-4 text-[13.5px]">
        <Def k="Baseline">{a.baseline.source}<span className="mt-0.5 block break-all font-mono text-[12px] text-fg-muted">sha256 {a.baseline.sha256}</span></Def>
        <Def k="Updated">{a.updated.source}<span className="mt-0.5 block break-all font-mono text-[12px] text-fg-muted">sha256 {a.updated.sha256}</span></Def>
        <Def k="Operation modelled"><code className="font-mono">slmctl restart{a.ignore_stateless ? " -s" : ""} &lt;component&gt;</code></Def>
        <Def k="Provenance">Static prediction from the XML and the QNX SDP 8.0 slm/slmctl documentation.</Def>
        <Def k="Not modelled">Editing XML does not restart anything: slm reads its configuration at startup. One experiment does not prove production safety or real-time behaviour.</Def>
      </dl>
    </Drawer>
  );
}

function Def({ k, children }: { k: string; children: ReactNode }) {
  return <div><dt className="text-[12.5px] text-fg-muted">{k}</dt><dd className="mt-0.5 text-fg-2">{children}</dd></div>;
}

function Figure({ value, label, cls }: { value: number; label: string; cls?: string }) {
  return <div><div className={cx("text-[34px] font-semibold leading-none tabular-nums", cls ?? "text-fg-2")}>{value}</div><div className="mt-1 text-[13px] text-fg-muted">{label}</div></div>;
}

function HistoryDrawer({ onClose }: { onClose: () => void }) {
  const { analysis, setSel } = useWorkspace();
  const h = useAsync(() => api.history(30), [analysis.data?.diff.updated_sha256, analysis.data?.diff.baseline_sha256]);
  return (
    <Drawer title="Analysis history" subtitle="Recent analyses, stored locally in SQLite" onClose={onClose}>
      {h.loading && !h.data ? <Skeleton className="h-40" /> : h.error ? <ErrorState error={h.error} onRetry={h.reload} /> : !h.data?.length ? (
        <p className="text-[14px] text-fg-muted">No analyses recorded yet.</p>
      ) : (
        <Table head={["When", "Pair", "Result", ""]}>
          {h.data.map((e) => (
            <tr key={e.id}>
              <Td className="whitespace-nowrap text-fg-muted">{fmtTime(e.created_at)}</Td>
              <Td><span className="font-mono text-[12.5px]">{e.baseline_name} → {e.updated_name}</span>
                <span className="block text-[12px] text-fg-subtle">restart{e.ignore_stateless ? " -s" : ""} · {short(e.updated_sha, 8)}</span></Td>
              <Td>{e.passed ? <Badge tone="ok">gates pass</Badge> : <Badge tone="warn">needs review</Badge>}</Td>
              <Td><button className="text-[13px] font-medium text-accent hover:underline" onClick={() => { setSel({ baseline: e.baseline_sha, updated: e.updated_sha }); onClose(); }}>Open</button></Td>
            </tr>
          ))}
        </Table>
      )}
    </Drawer>
  );
}
