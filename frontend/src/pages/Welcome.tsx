import { ArrowRight, FlaskConical, GitCompareArrows, Play, ShieldCheck, Upload, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Logo } from "../components/Logo";
import { ONBOARDED_KEY, useGuide, useUi } from "../components/Shell";
import { Button } from "../components/ui";

export default function Welcome() {
  const nav = useNavigate();
  const { start } = useGuide();
  const { openPair } = useUi();
  const enter = () => localStorage.setItem(ONBOARDED_KEY, "1");

  return (
    <div className="relative min-h-full overflow-hidden">
      <div className="dot-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_70%_30%,black,transparent_70%)]" aria-hidden />
      <div className="relative mx-auto flex min-h-full max-w-[1200px] flex-col px-6 py-8 lg:px-10">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Logo className="size-9" />
            <div>
              <div className="text-[15px] font-semibold tracking-tight text-fg">ChangeGuard</div>
              <div className="text-[11.5px] text-fg-muted">for QNX SDP 8.0</div>
            </div>
          </div>
          <button onClick={() => { enter(); nav("/"); }} className="text-[13px] font-medium text-fg-muted hover:text-fg">Skip to workspace</button>
        </header>

        <section className="grid flex-1 items-center gap-10 py-12 lg:grid-cols-[1.05fr_1fr] lg:py-16">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[12px] font-medium text-fg-2 shadow-card">
              <span className="size-1.5 rounded-full bg-accent-mark" /> Developer tooling for QNX System Launch &amp; Monitor
            </div>
            <h1 className="mt-5 text-[44px] font-semibold leading-[1.05] tracking-[-0.025em] text-fg sm:text-[56px]">
              Know the impact.<br /><span className="text-accent">Before you deploy.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[16.5px] leading-relaxed text-fg-muted">
              ChangeGuard compares two versions of a QNX SLM configuration, predicts which services a restart would take
              down and why, and checks those predictions against evidence recorded on a real QNX&nbsp;8.0 target.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" variant="primary" icon={<Play className="size-4" />} onClick={start}>Start guided demo</Button>
              <Button size="lg" icon={<Upload className="size-4" />} onClick={() => { enter(); nav("/"); openPair("upload"); }}>Analyse my configurations</Button>
            </div>
            <p className="mt-4 text-[12.5px] text-fg-subtle">Runs locally. Uploaded XML is parsed, never executed.</p>
          </div>
          <NetworkIllustration />
        </section>

        <section className="grid gap-4 pb-6 md:grid-cols-3" aria-label="What ChangeGuard does">
          <IntroCard n="01" icon={<GitCompareArrows className="size-5" />} title="Analyse the change"
            body="See every component, dependency, priority and recovery setting that changed, with why it matters." />
          <IntroCard n="02" icon={<Zap className="size-5" />} title="Simulate restart impact"
            body="Predict which services an slmctl restart or stop would take down, with the dependency path behind each one." />
          <IntroCard n="03" icon={<FlaskConical className="size-5" />} title="Validate on QNX"
            body="Run the experiment on an isolated SLM instance and compare what was predicted with what was observed." />
        </section>
        <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-5 text-[12px] text-fg-subtle">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5" /> Predictions, synthetic examples and runtime evidence are always labelled separately.</span>
          <button onClick={() => { enter(); nav("/"); }} className="ml-auto inline-flex items-center gap-1 font-medium text-accent hover:underline">
            Open workspace <ArrowRight className="size-3.5" />
          </button>
        </footer>
      </div>
    </div>
  );
}

function IntroCard({ n, icon, title, body }: { n: string; icon: ReactNode; title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-6 shadow-card">
      <div className="flex items-center justify-between">
        <span className="grid size-10 place-items-center rounded-xl bg-accent/10 text-accent">{icon}</span>
        <span className="font-mono text-[12px] text-fg-subtle">{n}</span>
      </div>
      <h2 className="mt-4 text-[15.5px] font-semibold text-fg">{title}</h2>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted">{body}</p>
    </div>
  );
}

/** Decorative only: an abstract service network. It shows no data and is hidden from assistive technology. */
function NetworkIllustration() {
  const N: [number, number, number][] = [
    [70, 70, 0], [70, 210, 0], [210, 140, 1], [340, 60, 2], [340, 220, 2], [460, 140, 3], [210, 290, 1], [460, 280, 3],
  ];
  const E: [number, number, boolean][] = [[2, 0, true], [2, 1, true], [3, 2, true], [4, 2, false], [5, 3, true], [5, 4, false], [6, 1, false], [7, 4, true], [7, 6, false]];
  const hot = new Set([2, 3, 5]);
  return (
    <div className="relative mx-auto w-full max-w-[540px]" aria-hidden>
      <div className="rounded-3xl border border-line bg-surface/80 p-5 shadow-pop">
        <div className="mb-3 flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-muted-strong" /><span className="size-2.5 rounded-full bg-muted-strong" /><span className="size-2.5 rounded-full bg-muted-strong" />
        </div>
        <svg viewBox="0 0 530 340" className="w-full">
          <defs>
            <marker id="wl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="var(--edge-stateless)" />
            </marker>
            <marker id="wl-arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="var(--cg-accent-mark)" />
            </marker>
          </defs>
          {E.map(([a, b, session], i) => {
            const [x1, y1] = N[a];
            const [x2, y2] = N[b];
            const h = hot.has(a) && hot.has(b);
            return (
              <line key={i} x1={x1 - 34} y1={y1} x2={x2 + 36} y2={y2} stroke={h ? "var(--cg-accent-mark)" : "var(--edge-stateless)"}
                strokeWidth={h ? 2.2 : 1.4} strokeDasharray={session ? undefined : "5 4"} markerEnd={`url(#${h ? "wl-arrow-hot" : "wl-arrow"})`}
                className={h ? "[stroke-dasharray:6_4] motion-safe:animate-[dash_1.2s_linear_infinite]" : ""} />
            );
          })}
          {N.map(([x, y], i) => (
            <g key={i}>
              <rect x={x - 34} y={y - 17} width="68" height="34" rx="9" fill="var(--cg-surface)"
                stroke={hot.has(i) ? "var(--cg-accent-mark)" : "var(--cg-line-strong)"} strokeWidth={hot.has(i) ? 1.8 : 1.2} />
              <rect x={x - 24} y={y - 6} width={i % 2 ? 30 : 40} height="5" rx="2.5" fill={hot.has(i) ? "var(--cg-accent-mark)" : "var(--cg-muted-strong)"} />
              <rect x={x - 24} y={y + 3} width="22" height="4" rx="2" fill="var(--cg-muted-strong)" />
              <circle cx={x + 22} cy={y - 7} r="3" fill={hot.has(i) ? "var(--cg-accent-mark)" : "var(--cg-muted-strong)"} />
            </g>
          ))}
        </svg>
      </div>
      <style>{`@keyframes dash { to { stroke-dashoffset: -20; } }`}</style>
    </div>
  );
}
