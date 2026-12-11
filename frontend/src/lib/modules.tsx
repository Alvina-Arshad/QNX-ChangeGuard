import { Bot, GitPullRequestArrow, LayoutDashboard, Microscope, Network, ShieldCheck, Zap, type LucideIcon } from "lucide-react";

export type ModuleId = "overview" | "review" | "architecture" | "simulator" | "validation" | "assistant" | "quality";

export interface ModuleInfo {
  id: ModuleId;
  path: string;
  label: string;
  icon: LucideIcon;
  /** One line under the page title. */
  summary: string;
  /** Contextual help: what the screen is for, in plain language. */
  help: string[];
  /** Second key of the "g <key>" navigation shortcut. */
  key: string;
  keywords: string;
}

export const MODULES: ModuleInfo[] = [
  {
    id: "overview", path: "/", label: "Overview", icon: LayoutDashboard, key: "o",
    summary: "Review a configuration change with confidence before deployment.",
    help: [
      "Pick the configuration you run today (baseline) and the one you want to deploy (updated).",
      "ChangeGuard compares them, predicts which services a restart would take down, and applies your quality gates.",
      "Everything here is a static prediction from the XML and the QNX documentation. Runtime validation is a separate step.",
    ],
    keywords: "home dashboard summary status gates",
  },
  {
    id: "review", path: "/review", label: "Configuration review", icon: GitPullRequestArrow, key: "r",
    summary: "Every change between the two configuration versions, explained.",
    help: [
      "Like a pull-request review for SLM XML: choose a component on the left to see exactly what changed.",
      "Structured view shows each field side by side with why it matters; XML view shows the raw lines.",
      "Dependency type changes (session ↔ stateless) are the ones most likely to change restart behaviour.",
    ],
    keywords: "diff xml changes fields compare pull request",
  },
  {
    id: "architecture", path: "/architecture", label: "Service architecture", icon: Network, key: "a",
    summary: "How the services depend on each other, and what a restart would take down.",
    help: [
      "Each box is an SLM component; an arrow points from a service to the service it depends on.",
      "Solid lines are session dependencies: restarting the target also stops the dependent. Dashed lines are stateless: the dependent keeps running (per the documentation).",
      "Select a service and choose Simulate restart to highlight every affected service and the path that explains it.",
    ],
    keywords: "graph dependencies topology react flow nodes",
  },
  {
    id: "simulator", path: "/simulator", label: "Impact simulator", icon: Zap, key: "s",
    summary: "Try a restart or a hypothetical dependency edit and compare the blast radius.",
    help: [
      "Choose a service and an slmctl operation, then add hypothetical edits such as changing a dependency type.",
      "Edits apply to an in-memory copy; the stored configuration never changes.",
      "Certain = affected under every documented reading. Conditional = depends on an open documentation question.",
    ],
    keywords: "what if hypothetical restart stop blast radius",
  },
  {
    id: "validation", path: "/validation", label: "Runtime validation", icon: Microscope, key: "v",
    summary: "Compare predictions with evidence recorded on a real QNX 8.0 target.",
    help: [
      "Evidence bundles come from qnx/scripts/run_experiments.sh, run against an isolated slm instance on a QNX target.",
      "ChangeGuard never simulates runtime results: without imported evidence this screen stays pending.",
      "The uncertainty explorer separates documented facts, conditional predictions, open questions and observations.",
    ],
    keywords: "evidence experiment runtime uncertainty qnx target",
  },
  {
    id: "assistant", path: "/assistant", label: "Engineering assistant", icon: Bot, key: "e",
    summary: "Ask why something is affected. Answers cite the documentation, configuration and evidence.",
    help: [
      "Answers are produced by a deterministic, rule-based engine from the analysis results. It is not an LLM.",
      "An optional LLM can rephrase an answer, only if the operator enabled it and you consent per request.",
    ],
    keywords: "chat explain questions help",
  },
  {
    id: "quality", path: "/quality", label: "Tests & reports", icon: ShieldCheck, key: "t",
    summary: "Test scenarios, quality gates, CI integration and the engineering report.",
    help: [
      "Run the built-in scenarios to see the engine's actual results against declared expectations.",
      "Choose which quality gates block a change; the same gates run in the CLI and the GitHub Action.",
      "Preview and download the engineering review report for the selected configuration pair.",
    ],
    keywords: "tests scenarios ci cd github action cli report gates",
  },
];

export const moduleByPath = (pathname: string): ModuleInfo | undefined =>
  MODULES.find((m) => (m.path === "/" ? pathname === "/" : pathname === m.path || pathname.startsWith(m.path + "/")));

export const moduleById = (id: ModuleId): ModuleInfo => MODULES.find((m) => m.id === id)!;
