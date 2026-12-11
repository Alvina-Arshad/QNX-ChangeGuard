import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type AnalysisArgs } from "../api/client";
import type { Health, PairAnalysis, StoredConfig } from "../api/types";
import { useAsync, type AsyncState } from "../lib/useAsync";

export interface WorkspaceSel {
  baseline?: string;
  updated?: string;
  ignoreStateless: boolean;
  failOn: string[];
}

interface WorkspaceCtx {
  sel: WorkspaceSel;
  setSel: (patch: Partial<WorkspaceSel>) => void;
  hasPair: boolean;
  args: AnalysisArgs | undefined;
  analysis: AsyncState<PairAnalysis>;
  configs: AsyncState<StoredConfig[]>;
  health: AsyncState<Health>;
  loadDemo: () => Promise<void>;
  /** Load a Test Lab scenario's baseline/updated pair into the workspace. */
  loadExample: (id: string) => Promise<void>;
  demoLoading: boolean;
  demoError?: string;
  refreshAll: () => void;
}

const KEY = "changeguard.workspace.v1";
const DEFAULT: WorkspaceSel = { ignoreStateless: false, failOn: ["invalid", "impact-increase"] };
const Ctx = createContext<WorkspaceCtx | null>(null);

function loadSel(): WorkspaceSel {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [sel, setSelState] = useState<WorkspaceSel>(loadSel);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string>();
  const lastRecorded = useRef<string>("");

  const setSel = useCallback((patch: Partial<WorkspaceSel>) => {
    setSelState((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const hasPair = Boolean(sel.baseline && sel.updated);
  const args = useMemo<AnalysisArgs | undefined>(
    () => (hasPair ? { baseline: sel.baseline!, updated: sel.updated!, ignore_stateless: sel.ignoreStateless, fail_on: sel.failOn } : undefined),
    [hasPair, sel.baseline, sel.updated, sel.ignoreStateless, sel.failOn],
  );

  const configs = useAsync(() => api.listConfigs(), []);
  const health = useAsync(() => api.health(), []);
  const analysis = useAsync(
    () => {
      const pairKey = `${args!.baseline}:${args!.updated}`;
      const record = pairKey !== lastRecorded.current; // record history once per newly selected pair
      lastRecorded.current = pairKey;
      return api.analyze({ ...args!, record });
    },
    [args?.baseline, args?.updated, args?.ignore_stateless, args?.fail_on.join(",")],
    hasPair,
  );

  // A stored selection can point at configs that no longer exist (fresh database): clear it.
  useEffect(() => {
    if (analysis.error && "status" in analysis.error && (analysis.error as { status: number }).status === 404) {
      setSel({ baseline: undefined, updated: undefined });
    }
  }, [analysis.error, setSel]);

  const loadDemo = useCallback(async () => {
    setDemoLoading(true);
    setDemoError(undefined);
    try {
      const d = await api.loadDemo();
      setSel({ baseline: d.baseline.sha256, updated: d.updated.sha256 });
      configs.reload();
      health.reload();
    } catch (e) {
      setDemoError(e instanceof Error ? e.message : String(e));
    } finally {
      setDemoLoading(false);
    }
  }, [setSel, configs, health]);

  const loadExample = useCallback(async (id: string) => {
    setDemoLoading(true);
    setDemoError(undefined);
    try {
      const d = await api.loadScenario(id);
      setSel({ baseline: d.baseline.sha256, updated: d.updated.sha256 });
      configs.reload();
    } catch (e) {
      setDemoError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setDemoLoading(false);
    }
  }, [setSel, configs]);

  const refreshAll = useCallback(() => {
    configs.reload();
    health.reload();
    analysis.reload();
  }, [configs, health, analysis]);

  const value: WorkspaceCtx = { sel, setSel, hasPair, args, analysis, configs, health, loadDemo, loadExample, demoLoading, demoError, refreshAll };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace outside WorkspaceProvider");
  return v;
}
