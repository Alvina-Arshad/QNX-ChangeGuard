import { Check, Copy, Terminal, Workflow } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client";
import { WithAnalysis } from "../components/NeedPair";
import { Badge, Card, ErrorState, StatusPill, Table, Td, Toggle } from "../components/ui";
import { basename } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";

/** Gates & CI tab of Tests & reports: the gate result is computed live by the same engine the CLI and Action run. */
export function GatesTab() {
  return <WithAnalysis>{(a) => <Body passed={a.passed} checks={a.checks} names={[a.baseline.source, a.updated.source]} />}</WithAnalysis>;
}

function Body({ passed, checks, names }: {
  passed: boolean; checks: { id: string; description: string; triggered: boolean; enforced: boolean; detail: string[] }[];
  names: string[];
}) {
  const { sel, setSel, analysis } = useWorkspace();
  const info = useAsync(() => api.checks(), []);
  const toggle = (id: string, on: boolean) =>
    setSel({ failOn: on ? [...sel.failOn, id] : sel.failOn.filter((x) => x !== id) });

  const [b, u] = names.map((n) => basename(n) || "config.xml");
  const failOn = sel.failOn.join(",");
  const cli = [
    `changeguard review ${b} ${u} \\`,
    `  --fail-on "${failOn}"${sel.ignoreStateless ? " \\\n  --ignore-stateless" : ""} \\`,
    `  --format markdown`,
  ].join("\n");
  const yaml = `name: SLM configuration review
on:
  pull_request:
    paths: ["**/*.xml"]
jobs:
  changeguard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - name: Extract baseline from the target branch
        run: git show origin/\${{ github.base_ref }}:path/to/${b} > /tmp/baseline.xml
      - uses: <owner>/QNX-ChangeGuard@main
        with:
          baseline: /tmp/baseline.xml
          updated: path/to/${u}
          fail-on: "${failOn}"
          ignore-stateless: "${sel.ignoreStateless}"`;

  return (
    <div className="ws-fill ws-row grid grid-cols-1 gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" style={{ ["--fill-min" as string]: "400px" }}>
      <Card fill title="Quality gates" subtitle="Enabled checks fail the review when triggered"
        actions={analysis.loading ? <span className="text-[12px] text-fg-muted">Re-evaluating…</span> : <StatusPill status={passed ? "pass" : "fail"}>{passed ? "Review passes" : "Review fails"}</StatusPill>}>
        {info.error ? <ErrorState error={info.error} onRetry={info.reload} /> : (
          <Table head={["Gate", "Enforced", "Result for current pair"]} dense>
            {checks.map((c) => (
              <tr key={c.id}>
                <Td>
                  <div className="font-mono text-[12px] text-fg-2">{c.id}</div>
                  <div className="text-xs text-fg-muted">{c.description}</div>
                  {c.triggered && c.detail.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-fg-muted">{c.detail.slice(0, 4).map((d, i) => <li key={i}>{d}</li>)}</ul>}
                </Td>
                <Td><Toggle checked={sel.failOn.includes(c.id)} onChange={(on) => toggle(c.id, on)} label={<span className="sr-only">Enforce {c.id}</span>} /></Td>
                <Td>{c.triggered ? <Badge tone={c.enforced ? "bad" : "warn"}>{c.enforced ? "triggered · blocks" : "triggered · advisory"}</Badge> : <Badge tone="ok"><Check className="size-3" />clear</Badge>}</Td>
              </tr>
            ))}
          </Table>
        )}
        <div className="mt-3"><Toggle checked={sel.ignoreStateless} onChange={(v) => setSel({ ignoreStateless: v })} label="Predict restarts with slmctl restart -s" hint="Changes how the impact-increase gate is evaluated" /></div>
      </Card>

      <div className="min-h-0 min-w-0 space-y-[var(--d-gap)] overflow-auto rounded-xl" role="region" aria-label="CLI and CI integration" tabIndex={0}>
        <Card title={<span className="inline-flex items-center gap-2"><Terminal className="size-4 text-fg-muted" />CLI</span>} subtitle="Exit 0 = pass, 1 = a gate failed, 2 = usage error">
          <Snippet text={cli} />
        </Card>
        <Card title={<span className="inline-flex items-center gap-2"><Workflow className="size-4 text-fg-muted" />GitHub Actions</span>}
          subtitle="Uses the composite action in this repository (action.yml). Replace the paths and the owner.">
          <Snippet text={yaml} />
        </Card>
      </div>
    </div>
  );
}

function Snippet({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="relative">
      <pre className="term overflow-x-auto rounded-lg p-3 pr-24 font-mono text-[12px] leading-relaxed">{text}</pre>
      <button onClick={copy} aria-label="Copy to clipboard" className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11.5px] text-term-fg hover:bg-white/10">
        {copied ? <><Check className="size-3.5 text-[#34d399]" />Copied</> : <><Copy className="size-3.5" />Copy</>}
      </button>
    </div>
  );
}
