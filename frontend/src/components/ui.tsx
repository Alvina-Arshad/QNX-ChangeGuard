import { AlertTriangle, CircleCheck, CircleDashed, CircleX, HelpCircle, Info, Loader2, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { moduleById, type ModuleId } from "../lib/modules";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// ---------------------------------------------------------------- layout

/**
 * Page title block. With `module`, shows the module's icon chip in its accent colour and a contextual-help
 * popover with the module's plain-language explanation.
 */
export function PageHeader({ title, subtitle, eyebrow, actions, module }: {
  title: string; subtitle?: ReactNode; eyebrow?: string; actions?: ReactNode; module?: ModuleId;
}) {
  const m = module ? moduleById(module) : undefined;
  const Icon = m?.icon;
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-[1_1_320px] items-center gap-3">
        {Icon && (
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-module/12 text-module ring-1 ring-module/20" aria-hidden>
            <Icon className="size-[18px]" />
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-subtle">{eyebrow}</div>}
          <div className="flex items-center gap-2">
            <h1 className="text-[length:var(--d-h1)] font-semibold leading-tight tracking-tight text-fg">{title}</h1>
            {m && <HelpPopover title={m.label} items={m.help} />}
          </div>
          {(subtitle ?? m?.summary) && <p className="mt-1 max-w-4xl text-[14px] leading-snug text-fg-muted">{subtitle ?? m?.summary}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function HelpPopover({ title, items }: { title: string; items: string[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-controls={id} aria-label={`What is ${title}?`} onClick={() => setOpen((o) => !o)}
        className="rounded-full p-1 text-fg-subtle transition-colors hover:bg-muted hover:text-fg-2">
        <HelpCircle className="size-4" />
      </button>
      {open && (
        <div id={id} role="dialog" aria-label={`About ${title}`}
          className="absolute left-0 top-8 z-40 w-[340px] animate-fade-in rounded-xl border border-line bg-surface p-4 text-[13px] shadow-pop">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-fg">About {title}</span>
            <button onClick={() => setOpen(false)} aria-label="Close help" className="rounded p-0.5 text-fg-subtle hover:bg-muted"><X className="size-3.5" /></button>
          </div>
          <ul className="space-y-2 text-fg-2">{items.map((t, i) => <li key={i} className="flex gap-2"><span className="mt-1.5 size-1 shrink-0 rounded-full bg-module" />{t}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

/**
 * Content surface. With `fill`, the card is a flex column whose body takes the remaining height and scrolls on
 * its own (use inside a height-constrained parent, such as a .ws-fill row).
 */
export function Card({ title, subtitle, actions, children, className, bodyClass, id, icon, fill }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
  bodyClass?: string; id?: string; icon?: ReactNode; fill?: boolean;
}) {
  return (
    <section id={id} className={cx("animate-fade-in rounded-xl border border-line bg-surface shadow-card", fill && "flex min-h-0 min-w-0 flex-col", className)}>
      {(title || actions) && (
        <div className="flex shrink-0 items-start justify-between gap-3 px-[var(--d-pad)] pt-[calc(var(--d-pad)-2px)]">
          <div className="flex min-w-0 items-start gap-2">
            {icon && <span className="mt-0.5 text-fg-subtle">{icon}</span>}
            <div className="min-w-0">
              {title && <h2 className="text-[14px] font-semibold tracking-tight text-fg">{title}</h2>}
              {subtitle && <p className="mt-0.5 text-[12.5px] text-fg-muted">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cx("px-[var(--d-pad)] pb-[var(--d-pad)] pt-2.5", !(title || actions) && "pt-[var(--d-pad)]", fill && "relative min-h-0 flex-1 overflow-auto", bodyClass)}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default", icon }: {
  label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; icon?: ReactNode;
}) {
  return (
    <div className="min-w-0 animate-fade-in rounded-xl border border-line bg-surface px-[var(--d-pad)] py-[calc(var(--d-pad)-3px)] shadow-card">
      <div className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-fg-muted">
        {label}
        {icon && <span className={TONE_TEXT[tone]}>{icon}</span>}
      </div>
      <div className={cx("mt-1.5 text-[length:var(--d-stat)] font-semibold leading-none tracking-tight tabular-nums", tone === "default" ? "text-fg" : TONE_TEXT[tone])}>{value}</div>
      {hint && <div className="mt-1.5 truncate text-[12px] leading-snug text-fg-muted" title={typeof hint === "string" ? hint : undefined}>{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- badges

export type Tone = "default" | "ok" | "warn" | "bad" | "info" | "violet" | "muted";
export const TONE_BADGE: Record<Tone, string> = {
  default: "border-line-strong bg-muted text-fg-2",
  ok: "border-ok/25 bg-ok/10 text-ok",
  warn: "border-warn/25 bg-warn/10 text-warn",
  bad: "border-bad/25 bg-bad/10 text-bad",
  info: "border-info/25 bg-info/10 text-info",
  violet: "border-hypo/25 bg-hypo/10 text-hypo",
  muted: "border-line bg-transparent text-fg-muted",
};
export const TONE_TEXT: Record<Tone, string> = {
  default: "text-fg-2", ok: "text-ok", warn: "text-warn", bad: "text-bad",
  info: "text-info", violet: "text-hypo", muted: "text-fg-subtle",
};

export function Badge({ tone = "default", children, title, className }: { tone?: Tone; children: ReactNode; title?: string; className?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none", TONE_BADGE[tone], className)}>
      {children}
    </span>
  );
}

export type Provenance = "static" | "runtime" | "synthetic" | "hypothetical" | "documented";
const PROV: Record<Provenance, { tone: Tone; label: string; title: string }> = {
  static: { tone: "info", label: "Static prediction", title: "Derived from the configuration and the SLM documentation; not observed on a target." },
  runtime: { tone: "ok", label: "Runtime evidence", title: "Observed on a QNX target by cg_experiment.sh." },
  synthetic: { tone: "warn", label: "Synthetic", title: "Generated example for testing ChangeGuard. Not QNX evidence." },
  hypothetical: { tone: "violet", label: "Hypothetical", title: "What-if modification; the stored configuration is unchanged." },
  documented: { tone: "default", label: "Documented", title: "Statement from the official QNX SDP 8.0 documentation." },
};
export function ProvenanceBadge({ kind }: { kind: Provenance }) {
  const p = PROV[kind];
  return <Badge tone={p.tone} title={p.title}><span className="size-1.5 rounded-full bg-current" />{p.label}</Badge>;
}

export const OUTCOME_TONE: Record<string, Tone> = {
  target: "info", certain: "bad", possible: "warn", unaffected: "muted",
};
export const OUTCOME_LABEL: Record<string, string> = {
  target: "Restarted", certain: "Will go down", possible: "May go down", unaffected: "Keeps running",
};
export function OutcomeBadge({ outcome, operation }: { outcome: string; operation?: "restart" | "stop" | string }) {
  const label = outcome === "target" && operation === "stop" ? "Stopped" : OUTCOME_LABEL[outcome] ?? outcome;
  return <Badge tone={OUTCOME_TONE[outcome] ?? "default"}>{label}</Badge>;
}

export const VERDICT: Record<string, { tone: Tone; label: string }> = {
  confirmed: { tone: "ok", label: "Confirmed" },
  unexpected: { tone: "bad", label: "Unexpected" },
  missed: { tone: "bad", label: "Missed" },
  resolved_affected: { tone: "violet", label: "Resolved: affected" },
  resolved_unaffected: { tone: "violet", label: "Resolved: unaffected" },
  inconclusive: { tone: "warn", label: "Inconclusive" },
  missing_observation: { tone: "warn", label: "Missing observation" },
};

export function StatusPill({ status, children }: { status: "pass" | "fail" | "warn" | "pending" | "info"; children: ReactNode }) {
  const map = {
    pass: { tone: "ok" as Tone, Icon: CircleCheck },
    fail: { tone: "bad" as Tone, Icon: CircleX },
    warn: { tone: "warn" as Tone, Icon: AlertTriangle },
    pending: { tone: "muted" as Tone, Icon: CircleDashed },
    info: { tone: "info" as Tone, Icon: Info },
  }[status];
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold", TONE_BADGE[map.tone])}>
      <map.Icon className="size-3.5" aria-hidden />
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- controls

export function Button({ children, onClick, variant = "secondary", disabled, type = "button", icon, title, size = "md", href, to, className }: {
  children?: ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "ghost" | "danger"; disabled?: boolean;
  type?: "button" | "submit"; icon?: ReactNode; title?: string; size?: "sm" | "md" | "lg"; href?: string; to?: string; className?: string;
}) {
  const v = {
    primary: "bg-accent-solid text-on-accent hover:bg-accent-hover border-transparent font-semibold shadow-card",
    secondary: "bg-surface text-fg-2 hover:bg-muted border-line-strong shadow-card",
    ghost: "bg-transparent text-fg-2 hover:bg-muted border-transparent",
    danger: "bg-bad/10 text-bad hover:bg-bad/15 border-bad/30",
  }[variant];
  const sz = { sm: "px-2.5 py-1 text-xs", md: "px-3.5 py-2 text-[13px]", lg: "px-5 py-2.5 text-[14px]" }[size];
  const cls = cx("inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50", sz, v, className);
  if (href) return <a href={href} download title={title} className={cls}>{icon}{children}</a>;
  if (to) return <Link to={to} title={title} className={cls}>{icon}{children}</Link>;
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={cls}>
      {icon}
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: string }) {
  return (
    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[13px] text-fg-2" title={hint}>
      <span className="relative inline-flex">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-5 w-9 rounded-full bg-muted-strong transition-colors peer-checked:bg-accent-solid peer-focus-visible:outline-2 peer-focus-visible:outline-accent" />
        <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
      </span>
      {label}
    </label>
  );
}

export function Select({ value, onChange, children, label, className, ariaLabel }: {
  value: string; onChange: (v: string) => void; children: ReactNode; label?: string; className?: string; ariaLabel?: string;
}) {
  return (
    <label className={cx("flex flex-col gap-1.5 text-[12px] font-medium text-fg-muted", className)}>
      {label}
      <select value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-[13px] text-fg shadow-card hover:border-fg-subtle">
        {children}
      </select>
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, ariaLabel }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-line bg-muted p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cx("rounded-md px-3 py-1 text-[12.5px] font-medium transition-colors",
            value === o.value ? "bg-surface text-fg shadow-card" : "text-fg-muted hover:text-fg-2")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Underlined section tabs (used to group related screens). */
export function Tabs<T extends string>({ value, onChange, tabs, className, idBase }: {
  value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number; tone?: Tone }[]; className?: string;
  /** When set, tabs get ids `${idBase}-tab-${value}` and point at a panel with id `${idBase}-panel`. */
  idBase?: string;
}) {
  const move = (e: ReactKeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = tabs[(i + d + tabs.length) % tabs.length];
    onChange(n.value);
    const el = (e.currentTarget.parentElement?.children[(i + d + tabs.length) % tabs.length] as HTMLElement | undefined);
    el?.focus();
  };
  return (
    <div role="tablist" className={cx("flex shrink-0 gap-1 overflow-x-auto border-b border-line", className)}>
      {tabs.map((t, i) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)} onKeyDown={(e) => move(e, i)}
          tabIndex={value === t.value ? 0 : -1}
          id={idBase ? `${idBase}-tab-${t.value}` : undefined} aria-controls={idBase ? `${idBase}-panel` : undefined}
          className={cx("-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
            value === t.value ? "border-module text-fg" : "border-transparent text-fg-muted hover:text-fg-2")}>
          {t.label}
          {t.count !== undefined && <span className={cx("rounded-full px-1.5 text-[11px] tabular-nums", t.tone && t.tone !== "default" ? TONE_BADGE[t.tone] + " border" : "bg-muted text-fg-muted")}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Consistent tooltip for icon buttons and terse labels (shown on hover and keyboard focus). */
export function Tip({ label, children, side = "top" }: { label: ReactNode; children: ReactNode; side?: "top" | "bottom" | "bottom-end" | "right" }) {
  const pos = {
    top: "bottom-full left-1/2 mb-1.5 -translate-x-1/2", bottom: "top-full left-1/2 mt-1.5 -translate-x-1/2",
    "bottom-end": "top-full right-0 mt-1.5", right: "left-full top-1/2 ml-2 -translate-y-1/2",
  }[side];
  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span role="tooltip" className={cx("pointer-events-none absolute z-50 hidden animate-fade-in whitespace-nowrap rounded-md bg-fg px-2 py-1 text-[11.5px] font-medium text-surface shadow-pop group-hover/tip:block group-focus-within/tip:block", pos)}>
        {label}
      </span>
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex min-w-5 items-center justify-center rounded border border-line-strong bg-muted px-1 font-mono text-[10.5px] text-fg-muted">{children}</kbd>;
}

// ---------------------------------------------------------------- states

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-8 text-sm text-fg-muted">
      <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> {label}
    </div>
  );
}

/** Placeholder blocks while data loads. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-lg bg-muted", className)} aria-hidden />;
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-bad/30 bg-bad/5 p-4 text-sm">
      <CircleX className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="font-medium text-fg">Something went wrong</div>
        <div className="mt-0.5 break-words text-fg-2">{error.message}</div>
      </div>
      {onRetry && <Button size="sm" onClick={onRetry} icon={<RefreshCw className="size-3.5" />}>Retry</Button>}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface/50 px-6 py-10 text-center">
      {icon && <div className="mb-1 grid size-12 place-items-center rounded-xl bg-muted text-fg-muted">{icon}</div>}
      <div className="text-[15px] font-semibold text-fg">{title}</div>
      {children && <div className="max-w-md text-[13.5px] text-fg-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Callout({ tone = "info", title, children, icon }: { tone?: Tone; title?: ReactNode; children: ReactNode; icon?: ReactNode }) {
  return (
    <div className={cx("flex gap-3 rounded-xl border px-4 py-3 text-[13px]", TONE_BADGE[tone])}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">
        {title && <div className="mb-0.5 font-semibold">{title}</div>}
        <div className="text-fg-2">{children}</div>
      </div>
    </div>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cx("rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-fg", className)}>{children}</code>;
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,max-content)_1fr] gap-x-4 gap-y-2 text-[13px]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-fg-muted">{k}</dt>
          <dd className="min-w-0 break-words text-fg-2">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Table({ head, children, dense }: { head: ReactNode[]; children: ReactNode; dense?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx("w-full border-collapse text-left", dense ? "text-xs" : "text-[13px]")}>
        <thead className="sticky top-0 z-[1] bg-surface">
          <tr className="border-b border-line text-[11px] uppercase tracking-wider text-fg-muted">
            {head.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-[calc(var(--d-row)+1px)] font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className, mono }: { children?: ReactNode; className?: string; mono?: boolean }) {
  return <td className={cx("px-3 py-[var(--d-row)] align-top", mono && "font-mono text-[12px]", className)}>{children}</td>;
}

/**
 * Right-hand drawer for secondary detail (progressive disclosure). Esc or the backdrop closes it; focus moves to
 * the close button on open and returns to the previously focused element on close.
 */
export function Drawer({ title, subtitle, onClose, children, footer }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30" onMouseDown={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="flex h-full w-full max-w-[480px] animate-fade-in flex-col border-l border-line bg-surface shadow-pop">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-6 py-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[18px] font-semibold tracking-tight text-fg">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-fg-muted">{subtitle}</p>}
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close panel" className="rounded-lg p-1.5 text-fg-muted hover:bg-muted hover:text-fg"><X className="size-4" /></button>
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}
