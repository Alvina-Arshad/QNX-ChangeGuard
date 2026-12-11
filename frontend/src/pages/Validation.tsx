import { useSearchParams } from "react-router-dom";
import { PageHeader, Tabs } from "../components/ui";
import { useWorkspace } from "../state/workspace";
import { EvidenceTab } from "./Evidence";
import { UncertaintyTab } from "./Uncertainty";

type Tab = "evidence" | "uncertainty";

export default function Validation() {
  const [params, setParams] = useSearchParams();
  const { health } = useWorkspace();
  const tab: Tab = params.get("tab") === "uncertainty" ? "uncertainty" : "evidence";
  const n = health.data?.runtime_experiments;
  return (
    <>
      <PageHeader module="validation" title="Runtime validation" />
      <Tabs value={tab} onChange={(t) => setParams(t === "evidence" ? {} : { tab: t }, { replace: true })} tabs={[
        { value: "evidence", label: "Predicted vs observed", count: n },
        { value: "uncertainty", label: "Uncertainty explorer" },
      ]} />
      {tab === "evidence" ? <EvidenceTab /> : <UncertaintyTab />}
    </>
  );
}
