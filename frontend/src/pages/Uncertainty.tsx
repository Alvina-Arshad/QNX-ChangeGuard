import { BookOpen, CircleHelp, ExternalLink, FlaskConical, GitBranch, ShieldQuestion } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { DocFact, QuestionStatus, UncertaintyExplorer } from "../api/types";
import {
  Badge, Card, cx, ErrorState, Mono, ProvenanceBadge, Skeleton, Table, Td, type Tone,
} from "../components/ui";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

type Klass = "documented" | "conditional" | "unresolved" | "observed" | "inconclusive";
const KLASS: Record<Klass, { label: string; tone: Tone; icon: ReactNode; blurb: string }> = {
  documented: { label: "Documented behaviour", tone: "default", icon: <BookOpen className="size-4" />, blurb: "Statements taken from the QNX SDP 8.0 documentation, with links." },
  conditional: { label: "Conditional predictions", tone: "warn", icon: <GitBranch className="size-4" />, blurb: "Outcomes that hold only under one reading of the documentation." },
  unresolved: { label: "Unresolved questions", tone: "violet", icon: <CircleHelp className="size-4" />, blurb: "Points the documentation leaves open, with no runtime evidence yet." },
  observed: { label: "Experimentally observed", tone: "ok", icon: <FlaskConical className="size-4" />, blurb: "Questions with runtime observations, scoped to the tested configuration." },
  inconclusive: { label: "Unsupported / inconclusive", tone: "bad", icon: <ShieldQuestion className="size-4" />, blurb: "Constructs ChangeGuard does not model, and observations that could not be interpreted." },
};

/** Uncertainty Explorer tab of the Runtime validation screen. */
export function UncertaintyTab() {
  const { sel } = useWorkspace();
  const u = useAsync(() => api.uncertainty(sel.updated), [sel.updated]);
  return (
    <>
      <p className="max-w-5xl text-[13px] text-fg-muted">
        ChangeGuard does not treat QNX behaviour as fully specified. Every claim belongs to exactly one knowledge class, and only
        runtime experiments move a question from unresolved to observed.
      </p>
      {u.loading && !u.data ? <Skeleton className="h-64" /> : u.error ? <ErrorState error={u.error} onRetry={u.reload} /> : u.data ? <Body u={u.data} /> : null}
    </>
  );
}

function Body({ u }: { u: UncertaintyExplorer }) {
  const [k, setK] = useState<Klass>(u.unresolved.length ? "unresolved" : "observed");
  const counts: Record<Klass, number> = {
    documented: u.documented.length, conditional: u.conditional.length, unresolved: u.unresolved.length,
    observed: u.observed.length, inconclusive: u.inconclusive.length,
  };
  const facts = Object.fromEntries(u.documented.map((f) => [f.id, f]));
  return (
    <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[270px_minmax(0,1fr)]" style={{ ["--fill-min" as string]: "380px" }}>
      <div className="grid min-h-0 grid-cols-1 content-start gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-1" role="tablist" aria-label="Knowledge classes" aria-orientation="vertical">
        {(Object.keys(KLASS) as Klass[]).map((key) => (
          <button key={key} role="tab" aria-selected={k === key} aria-controls="uncertainty-panel" onClick={() => setK(key)}
            className={cx("rounded-xl border bg-surface px-3 py-2.5 text-left shadow-card transition-colors",
              k === key ? "border-module ring-2 ring-module/15" : "border-line hover:border-line-strong")}>
            <div className="flex items-center justify-between gap-2">
              <Badge tone={KLASS[key].tone}>{KLASS[key].icon}{KLASS[key].label}</Badge>
              <span className="text-[18px] font-semibold tabular-nums text-fg">{counts[key]}</span>
            </div>
            <p className="mt-1 text-[12px] leading-snug text-fg-muted">{KLASS[key].blurb}</p>
          </button>
        ))}
      </div>
      <div id="uncertainty-panel" role="tabpanel" aria-label={KLASS[k].label} tabIndex={0} className="min-h-0 min-w-0 space-y-[var(--d-gap)] overflow-auto rounded-xl">
      {u.runtime_experiments === 0 && (
        <div className="rounded-xl border border-warn/30 bg-warn/[0.06] px-4 py-2.5 text-[13px] text-fg-2">
          <span className="font-semibold text-fg">Runtime validation pending.</span> No QNX experiment has been imported, so no question can move to <em>observed</em> yet.
        </div>
      )}

      {k === "documented" && (
        <Card title="Documented behaviour" actions={<ProvenanceBadge kind="documented" />}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{u.documented.map((f) => <Fact key={f.id} f={f} />)}</div>
        </Card>
      )}
      {k === "conditional" && (
        <Card title="Conditional predictions" subtitle="For the updated configuration in the workspace" actions={<ProvenanceBadge kind="static" />}>
          {u.conditional.length === 0 ? <p className="text-sm text-fg-muted">No prediction in the selected configuration depends on an open question, or no updated configuration is selected.</p> : (
            <Table head={["Operation", "Possibly affected", "Path", "Depends on"]} dense>
              {u.conditional.map((c, i) => (
                <tr key={i}>
                  <Td mono className="text-fg">{c.command}</Td>
                  <Td mono>{c.component}</Td>
                  <Td mono className="text-fg-muted">{[c.target, ...c.path.map((e) => `${e.dependent}[${e.state}]`)].join(" ⇐ ")}</Td>
                  <Td className="space-x-1">{c.question_ids.map((q) => <Badge key={q} tone="violet">{q}</Badge>)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      {k === "unresolved" && <QuestionList items={u.unresolved} facts={facts} empty="Every open question has runtime observations." />}
      {k === "observed" && <QuestionList items={u.observed} facts={facts} empty="No question has runtime observations yet. Runtime validation pending." />}
      {k === "inconclusive" && (
        <Card title="Unsupported constructs and inconclusive observations">
          {u.inconclusive.length === 0 ? <p className="text-sm text-fg-muted">Nothing unsupported in the selected configuration, and no inconclusive runtime observations.</p> : (
            <Table head={["Kind", "Where", "Detail"]} dense>
              {u.inconclusive.map((x, i) => (
                <tr key={i}>
                  <Td><Badge tone={x.kind === "unsupported" ? "warn" : "bad"}>{x.kind}</Badge></Td>
                  <Td mono>{x.experiment_id ?? ""}{x.component ? ` ${x.component}` : ""}{x.line ? ` line ${x.line}` : ""}</Td>
                  <Td className="text-fg-muted">{x.code && <Mono>{x.code}</Mono>} {x.detail}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      </div>
    </div>
  );
}

function Fact({ f }: { f: DocFact }) {
  return (
    <div className="rounded-xl border border-line p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-fg-muted">{f.id}</span>
        <a href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
          {f.source} <ExternalLink className="size-3" />
        </a>
      </div>
      <p className="mt-1 text-[13px] text-fg-2">{f.statement}</p>
    </div>
  );
}

function QuestionList({ items, facts, empty }: { items: QuestionStatus[]; facts: Record<string, DocFact>; empty: string }) {
  if (!items.length) return <Card><p className="text-sm text-fg-muted">{empty}</p></Card>;
  return (
    <div className="grid grid-cols-1 gap-[var(--d-gap)] 2xl:grid-cols-2">
      {items.map((q) => (
        <Card key={q.question.id} title={<span className="font-mono text-xs text-fg-muted">{q.question.id}</span>}
          actions={<Badge tone={q.status === "observed" ? "ok" : q.status === "contradictory" ? "bad" : "violet"}>{q.status}</Badge>}>
          <h3 className="text-[15px] font-semibold text-fg">{q.question.question}</h3>
          <dl className="mt-3 space-y-2.5 text-[13px]">
            <Item label="Why it is uncertain">{q.question.why_uncertain}</Item>
            <Item label="Documentation">
              <ul className="space-y-1">{q.question.facts.map((id) => facts[id] && (
                <li key={id}><a className="text-accent hover:underline" href={facts[id].url} target="_blank" rel="noreferrer">{id}</a> <span className="text-fg-muted">{facts[id].statement}</span></li>
              ))}</ul>
            </Item>
            <Item label="How ChangeGuard handles it">{q.question.changeguard_handling}</Item>
            <Item label="Experiment design">{q.question.how_tested} {q.question.experiments_in_plan.length > 0 && <span className="text-fg-subtle">(plan: {q.question.experiments_in_plan.join(", ")})</span>}</Item>
            <Item label="Status">{q.summary}</Item>
          </dl>
          {q.observations.length > 0 && (
            <div className="mt-3"><Table head={["Experiment", "Config", "Result", "Detail"]} dense>
              {q.observations.map((o, i) => (
                <tr key={i}><Td mono>{o.experiment_id}</Td><Td mono>{o.config_sha256.slice(0, 10)}</Td>
                  <Td><Badge tone="ok">{o.status.replace(/_/g, " ")}</Badge></Td><Td className="text-fg-muted">{o.detail}</Td></tr>
              ))}
            </Table></div>
          )}
        </Card>
      ))}
    </div>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 text-fg-2">{children}</dd>
    </div>
  );
}
