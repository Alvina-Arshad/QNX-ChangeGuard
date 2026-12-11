import {
  ArrowLeft, BookOpen, Cpu, ExternalLink, FileCode2, FlaskConical, GitCompareArrows, HelpCircle, ListChecks, Send, ShieldCheck, Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api/client";
import type { AssistantAnswer, Citation, Outcome } from "../api/types";
import { Markdown } from "../components/Markdown";
import { useEdgeColors } from "../components/DepGraph";
import { Badge, Button, Callout, Card, cx, ErrorState, PageHeader, Skeleton, Toggle } from "../components/ui";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

interface Turn { q: string; a?: AssistantAnswer; error?: Error }

const CITE: Record<Citation["kind"], { icon: ReactNode; label: string }> = {
  doc: { icon: <BookOpen className="size-3.5" />, label: "QNX documentation" },
  config: { icon: <FileCode2 className="size-3.5" />, label: "Configuration" },
  change: { icon: <GitCompareArrows className="size-3.5" />, label: "Change" },
  prediction: { icon: <Cpu className="size-3.5" />, label: "Prediction" },
  experiment: { icon: <FlaskConical className="size-3.5" />, label: "Runtime experiment" },
  question: { icon: <HelpCircle className="size-3.5" />, label: "Open documentation question" },
};

export default function Assistant() {
  const { sel, hasPair } = useWorkspace();
  const meta = useAsync(() => api.suggestions(), []);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [generative, setGenerative] = useState(false);
  const [consent, setConsent] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const llm = meta.data?.llm;

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setInput("");
    setBusy(true);
    setTurns((t) => [...t, { q: question }]);
    try {
      const a = await api.ask({
        question, baseline: sel.baseline, updated: sel.updated, ignore_stateless: sel.ignoreStateless,
        generative: generative && Boolean(llm?.available), consent: generative && consent,
      });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: e as Error } : x)));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  return (
    <>
      <PageHeader module="assistant" title="Engineering assistant" />
      <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]"
        style={{ ["--fill-min" as string]: "420px" }}>
        <section className="flex h-[75vh] min-h-[480px] min-w-0 flex-col rounded-xl border border-line bg-surface shadow-card lg:h-auto lg:min-h-0" aria-label="Conversation">
          <div className="flex shrink-0 items-center gap-2 border-b border-line px-[var(--d-pad)] py-2 text-[12.5px] text-fg-muted">
            <ShieldCheck className="size-4 text-ok" />
            {hasPair ? "Answers use the configuration pair selected in the workspace." : "No configuration pair selected: answers are limited to documentation facts."}
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-[var(--d-pad)]" aria-live="polite">
            {turns.length === 0 && (
              <div className="mx-auto max-w-lg py-6 text-center">
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-module/12 text-module"><ListChecks className="size-6" /></span>
                <h2 className="mt-4 text-[16px] font-semibold text-fg">Ask about this configuration change</h2>
                <p className="mt-1 text-[13.5px] text-fg-muted">
                  Why a service is affected, why a change matters, what caused a violation, what to investigate next, or where the QNX
                  documentation leaves room for doubt. Each answer lists its sources.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {(meta.data?.suggestions ?? []).slice(0, 3).map((s) => (
                    <button key={s} onClick={() => void ask(s)} className="rounded-full border border-line px-3 py-1.5 text-[12.5px] text-fg-2 hover:border-module/40 hover:bg-muted">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className="space-y-3">
                <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-module/10 px-4 py-2.5 text-[14px] text-fg">{t.q}</div>
                {t.error ? <ErrorState error={t.error} /> : t.a ? <AnswerView a={t.a} onAsk={ask} /> : <Skeleton className="h-32" />}
              </div>
            ))}
            <div ref={end} />
          </div>
          <form onSubmit={submit} className="flex shrink-0 gap-2 border-t border-line p-2.5">
            <label htmlFor="assistant-q" className="sr-only">Question</label>
            <input id="assistant-q" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Why is cg_alert affected when cg_logger restarts?"
              className="min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-[14px] text-fg placeholder:text-fg-subtle focus:border-module focus:outline-none" />
            <Button type="submit" variant="primary" disabled={busy || !input.trim()} icon={<Send className="size-3.5" />}>Ask</Button>
          </form>
        </section>

        <div className="min-h-0 space-y-[var(--d-gap)] overflow-auto rounded-xl" aria-label="Assistant options">
          <Card title="Suggested questions">
            {meta.loading && !meta.data ? <Skeleton className="h-40" /> : meta.error ? <ErrorState error={meta.error} onRetry={meta.reload} /> : (
              <div className="flex flex-col gap-1.5">
                {meta.data?.suggestions.map((s) => (
                  <button key={s} onClick={() => void ask(s)} disabled={busy}
                    className="rounded-lg border border-line px-3 py-1.5 text-left text-[13px] text-fg-2 transition-colors hover:border-module/40 hover:bg-muted disabled:opacity-50">{s}</button>
                ))}
              </div>
            )}
          </Card>
          <Card title="How answers are produced">
            <div className="space-y-3 text-[13px]">
              <div className="rounded-xl border border-line p-3">
                <div className="flex items-center gap-2"><Badge tone="info"><Cpu className="size-3" />Rule-based analysis</Badge><span className="text-[12px] text-fg-muted">always on, offline</span></div>
                <p className="mt-1.5 text-[12.5px] text-fg-muted">Deterministic rules over the parsed XML, the impact predictions, the verified documentation facts and imported evidence. This is not an LLM.</p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <Toggle checked={generative} onChange={setGenerative} label="Rephrase with an LLM (optional)"
                  hint={llm?.available ? `Optional. ${llm.model ?? ""}` : "Unavailable: the operator has not enabled an LLM provider or the SDK is not installed."} />
                <p className="mt-1.5 text-[12.5px] text-fg-muted">
                  {llm?.available ? "Generative AI can only reword the rule-based answer; findings and sources stay the same." : "Not available on this server, so every answer stays rule-based."}
                </p>
                {generative && llm?.available && (
                  <label className="mt-2 flex items-start gap-2 text-[12.5px] text-fg-2">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-[var(--cg-accent)]" />
                    <span>I consent to sending this question and the rule-based answer (which quotes configuration details) to the external provider for this request.</span>
                  </label>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function AnswerView({ a, onAsk }: { a: AssistantAnswer; onAsk: (q: string) => void }) {
  const groups = (Object.keys(CITE) as Citation["kind"][]).map((k) => [k, a.citations.filter((c) => c.kind === k)] as const).filter(([, cs]) => cs.length);
  return (
    <div className="animate-fade-in rounded-xl border border-line p-[var(--d-pad)]">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {a.mode === "generative"
          ? <Badge tone="violet"><Sparkles className="size-3" />Generative AI rephrasing</Badge>
          : <Badge tone="info"><Cpu className="size-3" />Rule-based analysis</Badge>}
        <Badge tone="muted">topic: {a.intent}</Badge>
      </div>
      {a.generative_error && <div className="mb-3"><Callout tone="warn" title="LLM not used">{a.generative_error}. Showing the rule-based answer.</Callout></div>}
      <div className="space-y-2 text-[14px] leading-relaxed text-fg-2"><Markdown text={a.markdown} /></div>
      {a.diagram && <PathDiagram d={a.diagram} />}
      {a.limitations.length > 0 && (
        <div className="mt-4 rounded-xl border border-warn/30 bg-warn/[0.06] px-3.5 py-2.5 text-[12.5px] text-fg-2">
          <div className="mb-0.5 font-medium text-warn">Limits of this answer</div>
          <ul className="space-y-0.5">{a.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
      {groups.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-subtle">Evidence and sources</div>
          <div className="mt-2 space-y-2.5">
            {groups.map(([k, cs]) => (
              <div key={k}>
                <div className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-fg-muted">{CITE[k].icon}{CITE[k].label}</div>
                <ul className="space-y-1 pl-5">
                  {cs.map((c, i) => (
                    <li key={i} className="text-[12.5px] text-fg-muted">
                      <span className="font-mono text-fg-2">{c.ref}</span>{c.line && !c.ref.endsWith(`:${c.line}`) ? <span className="text-fg-subtle"> line {c.line}</span> : null}{" "}
                      {c.detail}
                      {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-0.5 text-accent hover:underline">source <ExternalLink className="size-3" /></a>}
                      {c.excerpt && (
                        <code className="mt-1 block overflow-x-auto whitespace-pre rounded-md border border-line bg-sunken px-2 py-1 font-mono text-[11.5px] text-fg-2"
                          aria-label={`Configuration text at ${c.ref}`}>
                          {c.line ? <span className="mr-2 select-none text-fg-subtle">{c.line}</span> : null}{c.excerpt}
                        </code>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
      {a.follow_ups.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {a.follow_ups.map((f) => (
            <button key={f} onClick={() => onAsk(f)} className="rounded-full border border-line px-3 py-1 text-[12.5px] text-fg-2 hover:border-module/40 hover:bg-muted">{f}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const NODE_TONE: Record<Outcome, string> = {
  target: "border-accent-mark text-fg", certain: "border-bad text-fg", possible: "border-dashed border-warn text-fg", unaffected: "border-line-strong text-fg-muted",
};

/** The supporting dependency paths of an impact answer: target ← dependent ← … for each affected service. */
function PathDiagram({ d }: { d: NonNullable<AssistantAnswer["diagram"]> }) {
  const col = useEdgeColors();
  const byPrereq = new Map<string, typeof d.edges>();
  d.edges.forEach((e) => byPrereq.set(e.prerequisite, [...(byPrereq.get(e.prerequisite) ?? []), e]));
  const chains: { node: string; via?: string }[][] = [];
  const walk = (node: string, chain: { node: string; via?: string }[], seen: Set<string>) => {
    const next = (byPrereq.get(node) ?? []).filter((e) => !seen.has(e.dependent));
    if (!next.length) {
      if (chain.length > 1) chains.push(chain);
      return;
    }
    next.forEach((e) => walk(e.dependent, [...chain, { node: e.dependent, via: e.state }], new Set([...seen, e.dependent])));
  };
  walk(d.target, [{ node: d.target }], new Set([d.target]));
  if (!chains.length) return null;
  return (
    <div className="mt-4 rounded-xl bg-muted p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="font-semibold uppercase tracking-wider text-fg-subtle">Supporting dependency path</span>
        <span className="font-mono text-fg-muted">{d.command}</span>
      </div>
      <div className="space-y-2.5">
        {chains.map((ch, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            {ch.map((s, k) => (
              <span key={k} className="flex items-center gap-1.5">
                {s.via && (
                  <span className="flex items-center gap-1 text-[11px] text-fg-muted">
                    <ArrowLeft className="size-3.5" style={{ color: col[s.via] ?? col.unspecified }} />{s.via}
                  </span>
                )}
                <span className={cx("rounded-lg border-2 bg-surface px-2 py-1 font-mono text-[12px] font-medium", NODE_TONE[d.outcomes[s.node] ?? "unaffected"])}>{s.node}</span>
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11.5px] text-fg-subtle">Each arrow points from a service to what it depends on. Solid border: will stop. Dashed: may stop.</p>
    </div>
  );
}
