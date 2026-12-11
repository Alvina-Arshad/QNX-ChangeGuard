import { Download, FileText } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { PairAnalysis } from "../api/types";
import { WithAnalysis } from "../components/NeedPair";
import { Button, Card, ErrorState, PageHeader, ProvenanceBadge, Select, Skeleton, Tabs } from "../components/ui";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";
import { GatesTab } from "./Gates";
import { ScenariosTab } from "./Scenarios";

type Tab = "scenarios" | "gates" | "report";

export default function Quality() {
  const [params, setParams] = useSearchParams();
  const t = params.get("tab");
  const tab: Tab = t === "gates" || t === "report" ? t : "scenarios";
  return (
    <>
      <PageHeader module="quality" title="Tests & reports" />
      <Tabs value={tab} onChange={(v) => setParams(v === "scenarios" ? {} : { tab: v }, { replace: true })} tabs={[
        { value: "scenarios", label: "Test scenarios" }, { value: "gates", label: "Quality gates & CI" }, { value: "report", label: "Engineering report" },
      ]} />
      {tab === "scenarios" ? <ScenariosTab /> : tab === "gates" ? <GatesTab /> : <WithAnalysis>{(a) => <Report a={a} />}</WithAnalysis>}
    </>
  );
}

function Report({ a }: { a: PairAnalysis }) {
  const { args } = useWorkspace();
  const [target, setTarget] = useState("");
  const html = useAsync(() => api.reportHtml(args!, target || undefined), [JSON.stringify(args), target], Boolean(args));
  return (
    <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[300px_minmax(0,1fr)]" style={{ ["--fill-min" as string]: "420px" }}>
      <Card fill title="Report contents" icon={<FileText className="size-4" />} actions={<ProvenanceBadge kind="static" />}>
        <ul className="space-y-1.5 text-[13px] text-fg-2">
          {["Configuration changes", "Dependency relationships", "Restart predictions with paths", "Quality gate results",
            "Runtime observations (or “Runtime validation pending”)", "Documentation uncertainties", "Assumptions and references"].map((x) => (
            <li key={x} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-module" />{x}</li>
          ))}
        </ul>
        <div className="mt-4 space-y-3">
          <Select label="Focus component (optional)" value={target} onChange={setTarget}>
            <option value="">All components</option>
            {Object.keys(a.updated.components).sort().map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          {args && (
            <div className="flex flex-wrap gap-2">
              <Button href={api.reportUrl(args, "html", target || undefined)} variant="primary" icon={<Download className="size-3.5" />}>Download HTML</Button>
              <Button href={api.reportUrl(args, "md", target || undefined)} icon={<Download className="size-3.5" />}>Markdown</Button>
            </div>
          )}
        </div>
      </Card>
      <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card" aria-label="Report preview">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-[var(--d-pad)] py-2">
          <span className="text-[14px] font-semibold text-fg">Preview</span>
          <span className="font-mono text-[12px] text-fg-muted">changeguard-report.html</span>
        </div>
        {html.error ? <div className="p-5"><ErrorState error={html.error} onRetry={html.reload} /></div>
          : !html.data ? <div className="p-5"><Skeleton className="h-[420px]" /></div>
          : <iframe title="Engineering report preview" sandbox="" srcDoc={html.data} className="h-[70vh] w-full flex-1 bg-white lg:h-auto lg:min-h-0" />}
      </section>
    </div>
  );
}
