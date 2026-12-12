import {
  ArrowLeftRight, ChevronRight, ChevronsUpDown, CornerDownLeft, Download, FileUp, Keyboard, Monitor, Moon, PanelLeftClose,
  PanelLeftOpen, Play, Rows3, Rows4, Search, Sparkles, Sun, SunMoon, Upload, X, type LucideIcon,
} from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { short } from "../lib/format";
import { MODULES, moduleByPath } from "../lib/modules";
import { useAsync } from "../lib/useAsync";
import { useWorkspace } from "../state/workspace";
import { DENSITY_OPTIONS, THEME_OPTIONS, useTheme, type ThemePref } from "../theme/theme";
import { Logo } from "./Logo";
import { Badge, Button, cx, Kbd, Tip, Toggle } from "./ui";

// ---------------------------------------------------------------- shell-wide UI state

interface UiCtx {
  openPair: (tab?: "select" | "upload" | "examples") => void;
  openPalette: () => void;
  openShortcuts: () => void;
}
const Ui = createContext<UiCtx | null>(null);
export function useUi(): UiCtx {
  const v = useContext(Ui);
  if (!v) throw new Error("useUi outside Shell");
  return v;
}

export const ONBOARDED_KEY = "changeguard.onboarded";
const SIDEBAR_KEY = "changeguard.sidebar";
const THEME_ICON: Record<ThemePref, LucideIcon> = { hybrid: SunMoon, light: Sun, dark: Moon, system: Monitor };

const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
};

export function Shell({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const nav = useNavigate();
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "collapsed");
  const [pair, setPair] = useState<null | "select" | "upload" | "examples">(null);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const mod = moduleByPath(loc.pathname);
  const bare = loc.pathname === "/welcome";

  useEffect(() => {
    setMobileNav(false);
  }, [loc.pathname]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      localStorage.setItem(SIDEBAR_KEY, c ? "expanded" : "collapsed");
      return !c;
    });
  }, []);

  // Global keyboard shortcuts.
  const gPending = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (Date.now() - gPending.current < 1200) {
        gPending.current = 0;
        const m = MODULES.find((x) => x.key === e.key.toLowerCase());
        if (m) {
          e.preventDefault();
          nav(m.path);
        }
        return;
      }
      if (e.key === "g") gPending.current = Date.now();
      else if (e.key === "?") setShortcuts(true);
      else if (e.key === "[") toggleCollapsed();
      else if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav, toggleCollapsed]);

  const ui = useMemo<UiCtx>(() => ({
    openPair: (tab = "select") => setPair(tab),
    openPalette: () => setPalette(true),
    openShortcuts: () => setShortcuts(true),
  }), []);

  return (
    <Ui.Provider value={ui}>
      <GuideProvider>
        {bare ? (
          <div className="h-dvh overflow-y-auto bg-canvas"><PublicDemoNotice />{children}</div>
        ) : (
          <div className="flex h-dvh overflow-hidden">
            <Sidebar collapsed={collapsed} mobileOpen={mobileNav} onToggle={toggleCollapsed} />
            {mobileNav && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setMobileNav(false)} />}
            <div className="flex min-w-0 flex-1 flex-col" data-module={mod?.id}>
              <TopBar onMenu={() => setMobileNav(true)} />
              <PublicDemoNotice />
              <main className="min-h-0 flex-1 overflow-auto" id="main">
                <div className="ws">{children}</div>
              </main>
            </div>
            <GuidePanel />
          </div>
        )}
        {pair && <PairDialog initialTab={pair} onClose={() => setPair(null)} />}
        {palette && <CommandPalette onClose={() => setPalette(false)} onToggleSidebar={toggleCollapsed} />}
        {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
      </GuideProvider>
    </Ui.Provider>
  );
}

// ---------------------------------------------------------------- sidebar

function Sidebar({ collapsed, mobileOpen, onToggle }: { collapsed: boolean; mobileOpen: boolean; onToggle: () => void }) {
  const { openPalette } = useUi();
  const narrow = collapsed && !mobileOpen;
  return (
    <aside aria-label="Main navigation"
      className={cx(
        "nav-dots fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r border-nav-line bg-nav text-nav-fg transition-[width,transform] duration-200 lg:static lg:translate-x-0",
        narrow ? "w-[60px]" : "w-56",
        mobileOpen ? "translate-x-0" : "-translate-x-full",
      )}>
      <div className={cx("flex items-center gap-2.5 px-4 pb-3 pt-4", narrow && "justify-center px-0")}>
        <Logo className="size-7 shrink-0" />
        {!narrow && (
          <div className="min-w-0">
            <div className="text-[15px] font-semibold tracking-tight">ChangeGuard</div>
            <div className="text-[11px] text-nav-muted">for QNX SDP 8.0</div>
          </div>
        )}
      </div>

      <div className={cx("px-3 pb-3", narrow && "px-2")}>
        <button onClick={openPalette} aria-label="Search and commands"
          className={cx("flex w-full items-center gap-2 rounded-lg border border-nav-line bg-nav-hover px-2.5 py-1.5 text-[13px] text-nav-muted transition-colors hover:text-nav-fg",
            narrow && "justify-center px-0")}>
          <Search className="size-4 shrink-0" />
          {!narrow && <><span className="flex-1 text-left">Search…</span><kbd className="rounded border border-nav-line px-1 font-mono text-[10.5px]">⌘K</kbd></>}
        </button>
      </div>

      <nav className={cx("flex-1 space-y-0.5 overflow-y-auto px-3", narrow && "px-2")}>
        {!narrow && <div className="px-2.5 pb-1.5 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-nav-muted">Workspace</div>}
        {MODULES.map((m) => {
          const link = (
            <NavLink key={m.id} to={m.path} end={m.path === "/"} aria-label={narrow ? m.label : undefined}
              className={({ isActive }) => cx(
                "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] font-medium transition-colors",
                narrow && "justify-center px-0",
                isActive ? "bg-nav-active text-nav-active-fg" : "text-nav-muted hover:bg-nav-hover hover:text-nav-fg",
              )}>
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-current" aria-hidden />}
                  <m.icon className="size-[17px] shrink-0" />
                  {!narrow && <span className="flex-1 truncate">{m.label}</span>}
                  {!narrow && <span data-dot={m.id} className="size-1.5 rounded-full bg-[var(--dot)] opacity-70" aria-hidden />}
                </>
              )}
            </NavLink>
          );
          return narrow ? <Tip key={m.id} label={m.label} side="right">{link}</Tip> : link;
        })}
      </nav>

      <SidebarFooter narrow={narrow} onToggle={onToggle} />
    </aside>
  );
}

/** Shown only when the server runs in the hosted, read-only public demo mode (reported by /api/health). */
function PublicDemoNotice() {
  const { health } = useWorkspace();
  if (!health.data?.public_demo) return null;
  return (
    <div role="note" className="border-b border-line bg-surface px-4 py-1.5 text-center text-[12.5px] text-fg-muted">
      <span className="font-medium text-warn">Public demo.</span> Runtime evidence is the repository's real QNX runs and
      is read-only. Configurations you upload are visible to other visitors and lost when the server restarts: do not
      upload confidential files. For private use, install ChangeGuard locally.
    </div>
  );
}

function SidebarFooter({ narrow, onToggle }: { narrow: boolean; onToggle: () => void }) {
  const { health } = useWorkspace();
  const { pref, setPref, cycle, density, setDensity } = useTheme();
  const h = health.data;
  const apiState = health.error ? "offline" : h ? "online" : "checking";
  const dot = health.error ? "bg-bad" : h ? "bg-ok" : "bg-nav-muted";
  const ThemeIcon = THEME_ICON[pref];
  return (
    <div className={cx("space-y-2.5 border-t border-nav-line px-3 py-3", narrow && "px-2")}>
      {!narrow && (
        <div className="space-y-1 px-1 text-[11.5px]">
          <FootRow label="Analysis API"><span className={cx("size-1.5 rounded-full", dot)} />{apiState}{h ? ` · v${h.version}` : ""}</FootRow>
          <FootRow label="Runtime evidence">{h ? (h.runtime_experiments ? `${h.runtime_experiments} experiment(s)` : "pending") : "…"}</FootRow>
          <FootRow label="Explanations">{h ? (h.llm.available ? "rule-based + optional LLM" : "rule-based") : "…"}</FootRow>
        </div>
      )}
      {narrow ? (
        <div className="flex flex-col items-center gap-1">
          <Tip label={`Theme: ${pref} (click to change)`} side="right">
            <button onClick={cycle} aria-label={`Theme: ${pref}. Change theme`} className="rounded-lg p-2 text-nav-muted hover:bg-nav-hover hover:text-nav-fg"><ThemeIcon className="size-4" /></button>
          </Tip>
          <Tip label={`Density: ${density} (click to change)`} side="right">
            <button onClick={() => setDensity(density === "compact" ? "comfortable" : "compact")} aria-label={`Display density: ${density}. Change density`}
              className="rounded-lg p-2 text-nav-muted hover:bg-nav-hover hover:text-nav-fg">{density === "compact" ? <Rows4 className="size-4" /> : <Rows3 className="size-4" />}</button>
          </Tip>
          <Tip label="Expand sidebar  [" side="right">
            <button onClick={onToggle} aria-label="Expand sidebar" className="rounded-lg p-2 text-nav-muted hover:bg-nav-hover hover:text-nav-fg"><PanelLeftOpen className="size-4" /></button>
          </Tip>
        </div>
      ) : (
        <>
        <div role="radiogroup" aria-label="Display density" className="flex rounded-lg border border-nav-line p-0.5 text-[11.5px]">
          {DENSITY_OPTIONS.map((o) => (
            <button key={o.value} role="radio" aria-checked={density === o.value} onClick={() => setDensity(o.value)}
              className={cx("h-6 flex-1 rounded-md font-medium transition-colors",
                density === o.value ? "bg-nav-active text-nav-active-fg" : "text-nav-muted hover:text-nav-fg")}>
              {o.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <div role="radiogroup" aria-label="Theme" className="flex flex-1 rounded-lg border border-nav-line p-0.5">
            {THEME_OPTIONS.map((o) => {
              const I = THEME_ICON[o.value];
              return (
                <Tip key={o.value} label={o.label}>
                  <button role="radio" aria-checked={pref === o.value} aria-label={`${o.label} theme`} onClick={() => setPref(o.value)}
                    className={cx("grid h-6 w-[38px] place-items-center rounded-md transition-colors",
                      pref === o.value ? "bg-nav-active text-nav-active-fg" : "text-nav-muted hover:text-nav-fg")}>
                    <I className="size-[15px]" />
                  </button>
                </Tip>
              );
            })}
          </div>
          <Tip label="Collapse sidebar  [">
            <button onClick={onToggle} aria-label="Collapse sidebar" className="hidden rounded-lg p-1.5 text-nav-muted hover:bg-nav-hover hover:text-nav-fg lg:block"><PanelLeftClose className="size-4" /></button>
          </Tip>
        </div>
        </>
      )}
    </div>
  );
}

function FootRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-nav-muted">{label}</span>
      <span className="flex items-center gap-1.5 text-nav-fg/90">{children}</span>
    </div>
  );
}

// ---------------------------------------------------------------- top bar

function TopBar({ onMenu }: { onMenu: () => void }) {
  const loc = useLocation();
  const mod = moduleByPath(loc.pathname);
  const { sel, analysis, configs, hasPair } = useWorkspace();
  const { openPair, openShortcuts } = useUi();
  const { start } = useGuide();
  const name = (sha?: string) => configs.data?.find((c) => c.sha256 === sha)?.name ?? short(sha, 8);
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-[1920px] items-center gap-3 px-[var(--d-page-x)]">
        <button className="-ml-1 rounded-md p-1.5 text-fg-2 hover:bg-muted lg:hidden" onClick={onMenu} aria-label="Open navigation">
          <PanelLeftOpen className="size-5" />
        </button>
        <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-[13px] sm:flex">
          <span className="text-fg-muted">Workspace</span>
          <ChevronRight className="size-3.5 text-fg-subtle" />
          <span className="font-medium text-fg">{mod?.label ?? "Not found"}</span>
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2">
          {mod?.id !== "overview" && <button onClick={() => openPair("select")} aria-label="Change configuration pair"
            className="flex min-w-0 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 py-1 text-[13px] shadow-card transition-colors hover:bg-muted">
            {hasPair ? (
              <>
                <span className={cx("size-2 shrink-0 rounded-full", analysis.error ? "bg-bad" : analysis.loading ? "animate-pulse bg-fg-subtle" : analysis.data?.passed ? "bg-ok" : "bg-warn")} aria-hidden />
                <span className="hidden truncate font-mono text-[12.5px] text-fg-2 md:inline">{name(sel.baseline)}</span>
                <ArrowLeftRight className="hidden size-3.5 shrink-0 text-fg-subtle md:inline" />
                <span className="truncate font-mono text-[12.5px] text-fg">{name(sel.updated)}</span>
                {sel.ignoreStateless && <Badge tone="info">-s</Badge>}
              </>
            ) : <span className="text-fg-muted">Select configurations</span>}
            <ChevronsUpDown className="size-3.5 shrink-0 text-fg-subtle" />
          </button>}
          <Button variant="ghost" size="sm" icon={<Play className="size-3.5" />} onClick={start} className="hidden md:inline-flex">Guided demo</Button>
          <Tip label="Keyboard shortcuts  ?" side="bottom-end">
            <button onClick={openShortcuts} aria-label="Keyboard shortcuts" className="hidden rounded-lg p-2 text-fg-muted hover:bg-muted hover:text-fg sm:block"><Keyboard className="size-4" /></button>
          </Tip>
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- dialogs

function Modal({ label, onClose, children, width = "max-w-lg", top }: { label: string; onClose: () => void; children: ReactNode; width?: string; top?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={cx("fixed inset-0 z-50 flex justify-center bg-slate-950/45 p-4", top ? "items-start pt-[12vh]" : "items-center")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}>
      <div role="dialog" aria-modal="true" aria-label={label} className={cx("w-full animate-fade-in rounded-2xl border border-line bg-surface shadow-pop", width)}>
        {children}
      </div>
    </div>
  );
}

function PairDialog({ initialTab, onClose }: { initialTab: "select" | "upload" | "examples"; onClose: () => void }) {
  const { sel, setSel, configs, health, loadDemo, loadExample, demoLoading, demoError } = useWorkspace();
  const [tab, setTab] = useState(initialTab);
  const [files, setFiles] = useState<{ baseline?: File; updated?: File }>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const list = configs.data ?? [];

  const upload = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      const patch: { baseline?: string; updated?: string } = {};
      for (const k of ["baseline", "updated"] as const) {
        const f = files[k];
        if (f) patch[k] = (await api.uploadConfig(f.name, await f.text())).sha256;
      }
      setSel(patch);
      configs.reload();
      health.reload();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const opts = (sha?: string) => (
    <>
      <option value="">Select a configuration…</option>
      {list.map((c) => <option key={c.sha256} value={c.sha256}>{c.name} · {short(c.sha256, 8)} · {c.origin}</option>)}
      {sha && !list.some((c) => c.sha256 === sha) && <option value={sha}>{short(sha)}</option>}
    </>
  );
  const selectCls = "mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 font-mono text-[12.5px] text-fg shadow-card";

  return (
    <Modal label="Configuration pair" onClose={onClose} width="max-w-xl">
      <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-4">
        <div>
          <h2 className="text-[16px] font-semibold text-fg">Configurations to compare</h2>
          <p className="mt-0.5 text-[13px] text-fg-muted">Baseline is what runs today; updated is the change you want to deploy.</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-fg-muted hover:bg-muted"><X className="size-4" /></button>
      </div>
      <div className="px-6 pt-4">
        <div role="tablist" className="inline-flex rounded-lg bg-muted p-0.5 text-[13px]">
          {(["select", "upload", "examples"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cx("rounded-md px-3 py-1 font-medium", tab === t ? "bg-surface text-fg shadow-card" : "text-fg-muted")}>
              {t === "select" ? "Stored configurations" : t === "upload" ? "Upload XML" : "Industry examples"}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-4 px-6 py-5">
        {tab === "examples" ? (
          <ExampleList onPick={async (id) => { await loadExample(id); onClose(); }} busy={demoLoading} />
        ) : tab === "select" ? (
          <>
            <label className="block text-[12.5px] font-medium text-fg-2">Baseline
              <select aria-label="Baseline configuration" className={selectCls} value={sel.baseline ?? ""} onChange={(e) => setSel({ baseline: e.target.value || undefined })}>{opts(sel.baseline)}</select>
            </label>
            <div className="-my-1 flex justify-center">
              <button onClick={() => setSel({ baseline: sel.updated, updated: sel.baseline })} className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-fg-muted hover:bg-muted hover:text-fg">
                <ArrowLeftRight className="size-3.5 rotate-90" /> Swap
              </button>
            </div>
            <label className="block text-[12.5px] font-medium text-fg-2">Updated
              <select aria-label="Updated configuration" className={selectCls} value={sel.updated ?? ""} onChange={(e) => setSel({ updated: e.target.value || undefined })}>{opts(sel.updated)}</select>
            </label>
            {list.length === 0 && !configs.loading && <p className="text-[13px] text-fg-muted">No configurations stored yet. Upload your own or load the demonstration pair.</p>}
          </>
        ) : (
          <>
            <p className="text-[13px] text-fg-muted">Files are parsed with DTDs and external entities rejected, then stored locally. Nothing in them is executed.</p>
            {(["baseline", "updated"] as const).map((k) => (
              <label key={k} className="flex items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-3 hover:bg-muted/60">
                <FileUp className="size-5 shrink-0 text-fg-subtle" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium capitalize text-fg">{k}</span>
                  <span className="block truncate text-[12px] text-fg-muted">{files[k]?.name ?? "Choose an SLM .xml file"}</span>
                </span>
                <input type="file" accept=".xml,text/xml,application/xml" aria-label={`${k} XML file`} className="sr-only"
                  onChange={(e) => setFiles((f) => ({ ...f, [k]: e.target.files?.[0] }))} />
                <span className="rounded-md border border-line-strong px-2 py-1 text-[12px] text-fg-2">Browse</span>
              </label>
            ))}
            {err && <p className="text-[13px] text-bad" role="alert">{err}</p>}
          </>
        )}
        <div className="rounded-xl bg-muted px-4 py-3">
          <Toggle checked={sel.ignoreStateless} onChange={(v) => setSel({ ignoreStateless: v })}
            label={<span>Predict for <code className="font-mono text-fg">slmctl restart -s</code></span>} />
          <p className="mt-1 pl-11 text-[12px] text-fg-muted">The <code className="font-mono">-s</code> option ignores stateless dependencies when stopping components.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-6 py-4">
        <Button variant="ghost" icon={<Sparkles className="size-3.5" />} disabled={demoLoading}
          onClick={async () => {
            await loadDemo();
            onClose();
          }}>{demoLoading ? "Loading…" : "Load demonstration pair"}</Button>
        {demoError && <span className="text-[12px] text-bad" role="alert">{demoError}</span>}
        {tab !== "upload" ? <Button variant="primary" onClick={onClose}>Done</Button> : (
          <Button variant="primary" icon={<Upload className="size-3.5" />} onClick={upload} disabled={busy || (!files.baseline && !files.updated)}>
            {busy ? "Uploading…" : "Upload and analyse"}
          </Button>
        )}
      </div>
    </Modal>
  );
}

/** Synthetic industry examples served by the Test Lab (GET /api/testlab); loading one stores its two XML files. */
function ExampleList({ onPick, busy }: { onPick: (id: string) => Promise<void>; busy: boolean }) {
  const list = useAsync(() => api.testlab(), []);
  const items = (list.data ?? []).filter((s) => s.industry);
  const [err, setErr] = useState<string>();
  if (list.loading && !list.data) return <p className="text-[13px] text-fg-muted">Loading examples…</p>;
  if (list.error) return <p className="text-[13px] text-bad" role="alert">Could not load examples: {list.error.message}</p>;
  if (!items.length) return <p className="text-[13px] text-fg-muted">No industry examples found in examples/scenarios.</p>;
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-fg-muted">Original <span className="font-medium text-fg-2">synthetic</span> configurations, each with a different regression. They are not taken from real products.</p>
      {items.map((s) => (
        <button key={s.id} disabled={busy} onClick={async () => {
          setErr(undefined);
          try { await onPick(s.id); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        }}
          className="flex w-full items-start gap-3 rounded-xl border border-line px-4 py-3 text-left hover:border-line-strong hover:bg-muted/60 disabled:opacity-60">
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{s.industry}</span>
            <span className="block text-[13.5px] font-semibold text-fg">{s.title}</span>
            <span className="mt-0.5 line-clamp-2 block text-[12.5px] text-fg-muted">{s.description}</span>
          </span>
        </button>
      ))}
      {err && <p className="text-[13px] text-bad" role="alert">{err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- command palette

interface Cmd { id: string; label: string; group: string; hint?: string; icon: LucideIcon; run: () => void; keywords?: string }

function CommandPalette({ onClose, onToggleSidebar }: { onClose: () => void; onToggleSidebar: () => void }) {
  const nav = useNavigate();
  const { setPref, setDensity } = useTheme();
  const { loadDemo, analysis, args } = useWorkspace();
  const { openPair, openShortcuts } = useUi();
  const { start } = useGuide();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const cmds = useMemo<Cmd[]>(() => {
    const go = (p: string) => () => nav(p);
    const out: Cmd[] = MODULES.map((m) => ({ id: "nav-" + m.id, label: m.label, group: "Go to", hint: `g ${m.key}`, icon: m.icon, run: go(m.path), keywords: m.keywords }));
    out.push(
      { id: "pair", label: "Change configuration pair", group: "Actions", icon: ArrowLeftRight, run: () => openPair("select") },
      { id: "upload", label: "Upload SLM configurations", group: "Actions", icon: Upload, run: () => openPair("upload") },
      { id: "examples", label: "Open an industry example", group: "Actions", icon: Sparkles, run: () => openPair("examples"), keywords: "medical automotive robotics robot vehicle infusion" },
      { id: "demo", label: "Load demonstration pair", group: "Actions", icon: Sparkles, run: () => void loadDemo() },
      { id: "guide", label: "Start guided demo", group: "Actions", icon: Play, run: start },
      { id: "welcome", label: "Show welcome screen", group: "Actions", icon: SunMoon, run: go("/welcome") },
      { id: "keys", label: "Keyboard shortcuts", group: "Actions", hint: "?", icon: Keyboard, run: openShortcuts },
      { id: "sidebar", label: "Toggle sidebar", group: "Actions", hint: "[", icon: PanelLeftClose, run: onToggleSidebar },
    );
    if (args) {
      out.push({ id: "report", label: "Download engineering report (HTML)", group: "Actions", icon: Download,
        run: () => window.open(api.reportUrl(args, "html"), "_blank", "noopener") });
    }
    THEME_OPTIONS.forEach((o) => out.push({ id: "theme-" + o.value, label: `Theme: ${o.label}`, group: "Appearance", icon: THEME_ICON[o.value], run: () => setPref(o.value) }));
    DENSITY_OPTIONS.forEach((o) => out.push({ id: "density-" + o.value, label: `Density: ${o.label}`, group: "Appearance", icon: o.value === "compact" ? Rows4 : Rows3, run: () => setDensity(o.value), keywords: "spacing display layout" }));
    Object.keys(analysis.data?.updated.components ?? {}).sort().forEach((c) =>
      out.push({ id: "comp-" + c, label: `Inspect ${c}`, group: "Components", icon: Search, run: go(`/architecture?c=${encodeURIComponent(c)}`), keywords: "service component node" }));
    return out;
  }, [nav, openPair, loadDemo, start, openShortcuts, onToggleSidebar, args, setPref, setDensity, analysis.data]);

  const shown = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return cmds.filter((c) => terms.every((t) => `${c.label} ${c.group} ${c.keywords ?? ""}`.toLowerCase().includes(t)));
  }, [cmds, q]);

  useEffect(() => {
    setI(0);
  }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }, [i]);

  const run = (c?: Cmd) => {
    if (!c) return;
    onClose();
    c.run();
  };
  let lastGroup = "";
  return (
    <Modal label="Command palette" onClose={onClose} width="max-w-xl" top>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-4 text-fg-subtle" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search screens, actions and components…" aria-label="Search commands"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setI((x) => Math.min(shown.length - 1, x + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setI((x) => Math.max(0, x - 1));
            } else if (e.key === "Enter") run(shown[i]);
          }}
          className="h-12 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-fg-subtle focus-visible:outline-none" />
        <Kbd>esc</Kbd>
      </div>
      <ul ref={listRef} role="listbox" aria-label="Commands" className="max-h-[50vh] overflow-y-auto p-2">
        {shown.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-fg-muted">No matching commands.</li>}
        {shown.map((c, idx) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <li key={c.id}>
              {header && <div className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">{header}</div>}
              <button data-idx={idx} role="option" aria-selected={idx === i} onMouseMove={() => setI(idx)} onClick={() => run(c)}
                className={cx("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13.5px]", idx === i ? "bg-muted text-fg" : "text-fg-2")}>
                <c.icon className="size-4 shrink-0 text-fg-muted" />
                <span className="flex-1 truncate">{c.label}</span>
                {c.hint && <Kbd>{c.hint}</Kbd>}
                {idx === i && <CornerDownLeft className="size-3.5 text-fg-subtle" />}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const rows: [ReactNode, string][] = [
    [<><Kbd>⌘</Kbd> <Kbd>K</Kbd></>, "Command palette (Ctrl+K on Windows and Linux)"],
    [<Kbd>/</Kbd>, "Search"],
    [<Kbd>[</Kbd>, "Collapse or expand the sidebar"],
    [<Kbd>?</Kbd>, "This list"],
    ...MODULES.map((m): [ReactNode, string] => [<><Kbd>g</Kbd> <Kbd>{m.key}</Kbd></>, `Go to ${m.label.toLowerCase()}`]),
  ];
  return (
    <Modal label="Keyboard shortcuts" onClose={onClose} width="max-w-md">
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-fg">Keyboard shortcuts</h2>
        <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-fg-muted hover:bg-muted"><X className="size-4" /></button>
      </div>
      <ul className="divide-y divide-line px-5 py-2">
        {rows.map(([k, d], i) => <li key={i} className="flex items-center justify-between py-2 text-[13px] text-fg-2"><span>{d}</span><span className="flex gap-1">{k}</span></li>)}
      </ul>
    </Modal>
  );
}

// ---------------------------------------------------------------- guided demonstration

interface GuideStep { route: string; title: string; body: string }
export const GUIDE: GuideStep[] = [
  { route: "/", title: "Overview", body: "ChangeGuard has loaded two versions of an SLM configuration for five synthetic medical-equipment services. The banner explains the review result; the chart shows how many services a restart of each one would take down, before and after the change." },
  { route: "/review", title: "Configuration review", body: "Like a pull-request review: pick a component on the left. Two dependencies changed from stateless to session, the sensor got a higher FIFO priority and the processor gained a recovery back-off. Each change says why it matters." },
  { route: "/architecture", title: "Service architecture", body: "Select cg_logger and choose Simulate restart. Solid edges (session) propagate a restart; dashed edges (stateless) are documented as unaffected. Switch between the baseline and updated architecture." },
  { route: "/simulator", title: "Impact simulator", body: "Pick a service and an slmctl operation, then try a hypothetical edit such as making cg_sensor hold a session dependency on cg_logger. Certain and conditional predictions are kept apart; the stored configuration never changes." },
  { route: "/validation", title: "Runtime validation", body: "Predictions are checked against evidence recorded on a real QNX 8.0 target with an isolated slm instance. Until a bundle is imported this screen says validation is pending. The Uncertainty tab lists what the documentation leaves open." },
  { route: "/assistant", title: "Engineering assistant", body: "Ask why a component is affected or what to investigate. Answers are produced by deterministic rules from the analysis and cite the QNX documentation, configuration lines and experiments." },
  { route: "/quality", title: "Tests & reports", body: "Run the reproducible scenarios, choose which quality gates block a change, copy the CLI or GitHub Actions snippet and download the engineering report." },
];

const GuideCtx = createContext<{ step: number | null; start: () => void; stop: () => void; go: (i: number) => void } | null>(null);

function GuideProvider({ children }: { children: ReactNode }) {
  const [step, setStep] = useState<number | null>(null);
  const nav = useNavigate();
  const { hasPair, loadDemo } = useWorkspace();
  const go = useCallback((i: number) => {
    setStep(i);
    nav(GUIDE[i].route);
  }, [nav]);
  const start = useCallback(() => {
    localStorage.setItem(ONBOARDED_KEY, "1");
    if (!hasPair) void loadDemo();
    go(0);
  }, [hasPair, loadDemo, go]);
  const value = useMemo(() => ({ step, start, stop: () => setStep(null), go }), [step, start, go]);
  return <GuideCtx.Provider value={value}>{children}</GuideCtx.Provider>;
}

export function useGuide() {
  const g = useContext(GuideCtx);
  if (!g) throw new Error("useGuide outside provider");
  return g;
}

function GuidePanel() {
  const { step, stop, go } = useGuide();
  if (step === null) return null;
  const s = GUIDE[step];
  return (
    <div className="fixed bottom-5 right-5 z-40 w-[380px] max-w-[calc(100vw-2.5rem)] animate-fade-in overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" role="dialog" aria-label="Guided demonstration">
      <div className="h-1 bg-muted"><div className="h-full bg-accent-mark transition-[width] duration-300" style={{ width: `${((step + 1) / GUIDE.length) * 100}%` }} /></div>
      <div className="p-5">
        <div className="flex items-center justify-between">
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-accent">Guided demo · {step + 1} of {GUIDE.length}</div>
          <button onClick={stop} aria-label="Exit guided demonstration" className="rounded-md p-1 text-fg-muted hover:bg-muted"><X className="size-4" /></button>
        </div>
        <div className="mt-2 text-[15px] font-semibold text-fg">{s.title}</div>
        <p className="mt-1 text-[13px] leading-relaxed text-fg-2">{s.body}</p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => go(Math.max(0, step - 1))} disabled={step === 0}>Back</Button>
          {step < GUIDE.length - 1 ? <Button size="sm" variant="primary" onClick={() => go(step + 1)}>Next</Button> : <Button size="sm" variant="primary" onClick={stop}>Finish</Button>}
        </div>
      </div>
    </div>
  );
}
