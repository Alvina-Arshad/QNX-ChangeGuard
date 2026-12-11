import { GitCompareArrows, Sparkles, Upload } from "lucide-react";
import type { ReactNode } from "react";
import type { PairAnalysis } from "../api/types";
import { useWorkspace } from "../state/workspace";
import { useUi } from "./Shell";
import { Button, EmptyState, ErrorState, Skeleton } from "./ui";

/** Renders children only when a baseline/updated pair is selected and analysed. */
export function WithAnalysis({ children }: { children: (a: PairAnalysis) => ReactNode }) {
  const { hasPair, analysis, loadDemo, demoLoading, demoError } = useWorkspace();
  const { openPair } = useUi();
  if (!hasPair) {
    return (
      <EmptyState icon={<GitCompareArrows className="size-6" />} title="No configuration pair selected"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" icon={<Sparkles className="size-3.5" />} onClick={loadDemo} disabled={demoLoading}>
              {demoLoading ? "Loading…" : "Load demonstration pair"}
            </Button>
            <Button icon={<Upload className="size-3.5" />} onClick={() => openPair("upload")}>Upload my configurations</Button>
          </div>
        }>
        Choose the SLM configuration you run today (baseline) and the one you plan to deploy (updated), or start with the
        demonstration subsystem of five medical-equipment services.
        {demoError && <span className="mt-2 block text-bad" role="alert">{demoError}</span>}
      </EmptyState>
    );
  }
  if (analysis.error) return <ErrorState error={analysis.error} onRetry={analysis.reload} />;
  if (!analysis.data) {
    return (
      <div className="space-y-4" role="status" aria-label="Analysing configurations">
        <Skeleton className="h-24" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  return <>{children(analysis.data)}</>;
}
