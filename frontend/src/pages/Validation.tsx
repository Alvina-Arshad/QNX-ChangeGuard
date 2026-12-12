import { useSearchParams } from "react-router-dom";
import { PageHeader, Tabs } from "../components/ui";
import { useWorkspace } from "../state/workspace";
import { EvidenceTab } from "./Evidence";
import { ExperimentsTab } from "./Experiments";
import { FindingsTab } from "./Findings";
import { UncertaintyTab } from "./Uncertainty";

type Tab = "evidence" | "experiments" | "findings" | "uncertainty";

export default function Validation() {
  const [params, setParams] = useSearchParams();
  const { health } = useWorkspace();
  const raw = params.get("tab");
  const tab: Tab = raw === "uncertainty" || raw === "findings" || raw === "experiments" ? raw : "evidence";
  const n = health.data?.runtime_experiments;
  return (
    <>
      <PageHeader module="validation" title="Runtime validation" />
      <Tabs value={tab} onChange={(t) => setParams(t === "evidence" ? {} : { tab: t }, { replace: true })} tabs={[
        { value: "evidence", label: "Predicted vs observed", count: n },
        { value: "experiments", label: "Experiment matrix" },
        { value: "findings", label: "Experimental findings" },
        { value: "uncertainty", label: "Uncertainty explorer" },
      ]} />
      {tab === "evidence" ? <EvidenceTab />
        : tab === "experiments" ? <ExperimentsTab onOpenRun={(fp, model) => setParams({ fp, model }, { replace: false })} />
        : tab === "findings" ? <FindingsTab onOpenRun={(fp) => setParams({ fp, model: "1" }, { replace: false })} />
        : <UncertaintyTab />}
    </>
  );
}
