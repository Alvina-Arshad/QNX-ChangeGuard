// Types mirror the FastAPI responses (backend/changeguard). Only fields the UI uses are declared.

export type Severity = "error" | "warning" | "info";
export type DependState = "session" | "stateless" | "unspecified";
export type Outcome = "target" | "certain" | "possible" | "unaffected";

export interface Issue {
  severity: Severity;
  code: string;
  message: string;
  line: number | null;
  component: string | null;
  unsupported: boolean;
}

export interface ConfigSummary {
  sha256: string;
  name: string;
  valid: boolean;
  parsed: boolean;
  components: number;
  modules: number;
  errors: number;
  warnings: number;
}

export interface StoredConfig {
  sha256: string;
  name: string;
  origin: string;
  created_at: string;
  size: number;
}

export interface Dependency {
  target: string;
  state: DependState;
  raw_state: string | null;
  line: number | null;
}

export interface Component {
  name: string;
  line: number | null;
  command: string | null;
  launch: string[];
  args: string | null;
  depends: Dependency[];
  priority: { raw: string; value: number | null; policy: string | null } | null;
  repair: { mode: string; backoff_s: number | null } | null;
  waitfor: { wait: string; data: string | null; polltime: string | null } | null;
  stop: { signal: string | null; timeout_ms: number | null } | null;
  runmask: string | null;
  user: string | null;
  envvars: string[];
}

export interface SlmConfig {
  source: string;
  sha256: string;
  prefixed: boolean;
  components: Record<string, Component>;
  modules: Record<string, { name: string; members: string[]; resolved_members: string[] }>;
  issues: Issue[];
}

export interface ConfigDetail extends ConfigSummary {
  content: string;
  model: SlmConfig;
}

export interface GraphNode {
  id: string;
  missing: boolean;
  layer: number | null;
  command: string | null;
  args: string | null;
  launch: string[];
  priority: string | null;
  repair: string | null;
  waitfor: { wait: string; data: string | null } | null;
  one_shot: boolean;
  builtin: boolean;
  modules: string[];
  dependents: string[];
  prerequisites: string[];
  line: number | null;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  state: DependState;
  explanation: string;
}

export interface GraphPayload {
  nodes: GraphNode[];
  edges: GraphEdge[];
  cycles: string[][];
  acyclic: boolean;
}

export interface Change {
  kind: "added" | "removed" | "modified";
  scope: "component" | "module" | "dependency" | "field";
  component: string | null;
  field: string | null;
  before: unknown;
  after: unknown;
  significance: "high" | "medium" | "low";
  note: string;
  line_before: number | null;
  line_after: number | null;
}

export interface CheckResult {
  id: string;
  description: string;
  triggered: boolean;
  enforced: boolean;
  detail: string[];
}

export interface BlastRadius {
  target: string;
  baseline_certain: number | null;
  baseline_possible: number | null;
  updated_certain: number | null;
  updated_possible: number | null;
}

export interface PairAnalysis {
  provenance: "static";
  baseline: SlmConfig;
  updated: SlmConfig;
  diff: {
    baseline_sha256: string;
    updated_sha256: string;
    changes: Change[];
    issues: { new: Issue[]; resolved: Issue[]; persisting: Issue[] };
    summary: Record<string, number>;
  };
  baseline_graph: GraphPayload;
  updated_graph: GraphPayload;
  blast_radius: BlastRadius[];
  ignore_stateless: boolean;
  checks: CheckResult[];
  passed: boolean;
}

export interface PathEdge {
  dependent: string;
  prerequisite: string;
  state: DependState;
}

export interface ComponentImpact {
  name: string;
  outcome: Outcome;
  path: PathEdge[];
  conditions: string[];
  question_ids: string[];
  notes: string[];
}

export interface ImpactPrediction {
  provenance: "static";
  model_version: string;
  config_sha256: string;
  config_source: string;
  operation: "restart" | "stop";
  target: string;
  ignore_stateless: boolean;
  command: string;
  components: ComponentImpact[];
  certain: string[];
  possible: string[];
  unaffected: string[];
  assumptions: string[];
}

export type DeltaCategory =
  | "newly_affected" | "escalated" | "still_affected" | "deescalated"
  | "no_longer_affected" | "unaffected" | "added_component" | "removed_component";

export interface ImpactDelta {
  name: string;
  category: DeltaCategory;
  baseline: Outcome | null;
  updated: Outcome | null;
  baseline_path: PathEdge[];
  updated_path: PathEdge[];
}

export interface ImpactComparison {
  command: string;
  target: string;
  baseline: ImpactPrediction | null;
  updated: ImpactPrediction | null;
  deltas: ImpactDelta[];
  note: string | null;
}

export interface Modification {
  op: "add_dependency" | "remove_dependency" | "set_state";
  component: string;
  target: string;
  state: DependState;
}

export interface WhatIfResult {
  provenance: "hypothetical";
  applied: Modification[];
  cycles: string[][];
  original: ImpactPrediction;
  hypothetical: ImpactPrediction;
  deltas: ImpactDelta[];
  graph: GraphPayload;
}

export interface HistoryEntry {
  id: number;
  created_at: string;
  baseline_sha: string;
  updated_sha: string;
  baseline_name: string;
  updated_name: string;
  ignore_stateless: boolean;
  fail_on: string;
  passed: boolean;
  summary: Record<string, unknown>;
}

export interface Health {
  status: string;
  version: string;
  configs: number;
  runtime_experiments: number;
  demo_available: boolean;
  remote_execution: boolean;
  public_demo?: boolean;
  llm: { available: boolean; enabled_by_operator: boolean; sdk_installed: boolean; model: string | null };
}

// ---------------------------------------------------------------- evidence

export interface EvidenceListItem {
  fingerprint: string;
  experiment_id: string;
  provenance: "runtime" | "synthetic";
  config_sha256: string;
  config_name: string;
  command: string;
  imported_at: string;
  status: string;
  counts: Record<string, number>;
}

export interface ServiceEvent {
  ts_ms: number;
  component: string;
  pid: number;
  ppid: number | null;
  event: string;
  detail: string;
}

export interface Phase {
  name: string;
  begin_ms: number | null;
  end_ms: number | null;
  result: string | null;
}

export interface CommandRecord {
  name: string;
  command: string;
  start_ms: number;
  end_ms: number;
  exit_code: number;
  stdout: string;
  stderr: string;
}

export interface EvidenceBundle {
  schema: string;
  provenance: "runtime" | "synthetic";
  experiment_id: string;
  imported_at: string;
  environment: Record<string, string>;
  config_name: string;
  config_sha256: string;
  operation: string;
  target_component: string;
  ignore_stateless: boolean;
  command: string;
  operation_result: CommandRecord | null;
  phases: Phase[];
  commands: CommandRecord[];
  service_events: ServiceEvent[];
  errors: string[];
  import_warnings: string[];
  raw_files: Record<string, string>;
  done_status: string | null;
}

export type Verdict =
  | "confirmed" | "unexpected" | "missed" | "resolved_affected" | "resolved_unaffected"
  | "inconclusive" | "missing_observation";

export interface ComponentValidation {
  component: string;
  predicted: Outcome;
  expected: string;
  observed: string;
  verdict: Verdict;
  path: PathEdge[];
  question_ids: string[];
  explanation: string;
  observation: {
    pre_pid: number | null;
    post_pid: number | null;
    pre_state: string | null;
    post_state: string | null;
    slm_view: string | null;
    lifecycle_view: string | null;
    basis: string[];
    events: ServiceEvent[];
  };
}

export interface QuestionResolution {
  question_id: string;
  status: string;
  supporting: string[];
  detail: string;
}

export interface ValidationResult {
  experiment_id: string;
  bundle_fingerprint: string;
  model_version: string;
  provenance: string;
  config_sha256: string;
  command: string;
  status: "consistent" | "discrepancies" | "inconclusive";
  stability: Record<string, string | null>;
  counts: Record<string, number>;
  components: ComponentValidation[];
  questions: QuestionResolution[];
  caveats: string[];
}

export interface EvidenceDetail {
  bundle: EvidenceBundle;
  validation: ValidationResult | { error: string };
  fingerprint: string;
}

// ---------------------------------------------------------------- model versions / findings

export type ModelId = "1" | "2" | "3";

export interface ModelVersion {
  version: string;
  label: string;
  introduced: string;
  stateless_with_s: string;
  summary: string;
  reason: string;
  evidence: string[];
  scope: string;
  not_extended_to: string | null;
  derived_from?: string[];
  holdout?: string[];
}

export interface FindingRun {
  experiment_id: string;
  fingerprint: string;
  imported_at: string;
  operation: { command: string; exit_code: number | null; start_ms: number | null; end_ms: number | null };
  stability: Record<string, string | null>;
  original: { status: string; counts: Record<string, number> };
  revised: { status: string; counts: Record<string, number> };
  by_model?: Record<string, string>;
  components: { component: string; pre_pid: number | null; post_pid: number | null; observed: string;
    events: { offset_ms: number | null; event: string; pid: number; detail: string }[] }[];
  slmctl_active: Record<string, string>;
  raw_files: string[];
  raw_location: string;
}

export interface FindingComponent {
  component: string;
  path: PathEdge[];
  original_outcome: string;
  revised_outcome: string;
  revised_conditions: string[];
  question_ids: string[];
  observed: Record<string, number>;
  original_verdicts: Record<string, number>;
  revised_verdicts: Record<string, number>;
  changed: boolean;
}

export interface FindingControl {
  series: string;
  command: string;
  runs: number;
  original_statuses: string[];
  revised_statuses: string[];
  observed: Record<string, string[]>;
}

export interface Finding {
  id: string;
  series: string;
  title: string;
  command: string;
  operation: string;
  target: string;
  ignore_stateless: boolean;
  config: { name: string; sha256: string; target_cksum: string | null };
  environment: Record<string, string | null>;
  runs: FindingRun[];
  components: FindingComponent[];
  unexpected_under_original: string[];
  original_model: ModelVersion;
  revised_model: ModelVersion;
  documented: DocFact[];
  questions: { id: string; question: string; status: string }[];
  controls: FindingControl[];
  why_refined: string;
  addressed_by_current_model: boolean;
  explained_by?: string | null;
  role?: "development" | "holdout";
  contradicted_models?: string[];
  statuses_by_model?: Record<string, string[]>;
  limitations: string[];
}

export interface FindingsResponse {
  current_model: string;
  original_model: string;
  models: ModelVersion[];
  findings: Finding[];
}

// ---------------------------------------------------------------- uncertainty

export interface DocFact {
  id: string;
  statement: string;
  source: string;
  title: string;
  url: string;
}

export interface OpenQuestion {
  id: string;
  question: string;
  why_uncertain: string;
  facts: string[];
  how_tested: string;
  experiments_in_plan: string[];
  changeguard_handling: string;
}

export interface QuestionStatus {
  question: OpenQuestion;
  status: "unresolved" | "observed" | "contradictory";
  summary: string;
  observations: { experiment_id: string; config_sha256: string; command: string; status: string; detail: string }[];
}

export interface ConditionalPrediction {
  command: string;
  target: string;
  component: string;
  conditions: string[];
  question_ids: string[];
  path: PathEdge[];
}

export interface UncertaintyExplorer {
  documented: DocFact[];
  conditional: ConditionalPrediction[];
  unresolved: QuestionStatus[];
  observed: QuestionStatus[];
  inconclusive: { kind: string; component: string | null; detail: string; code?: string; line?: number | null; experiment_id?: string }[];
  runtime_experiments: number;
  questions: OpenQuestion[];
}

// ---------------------------------------------------------------- assistant / test lab / ci

export interface Citation {
  kind: "doc" | "config" | "change" | "prediction" | "experiment" | "question";
  ref: string;
  detail: string;
  url: string | null;
  line: number | null;
  /** Verbatim configuration line the citation points at. */
  excerpt?: string | null;
}

export interface AssistantAnswer {
  mode: "deterministic" | "generative";
  intent: string;
  question: string;
  markdown: string;
  citations: Citation[];
  follow_ups: string[];
  limitations: string[];
  generated_from: string | null;
  generative_error?: string;
  /** Supporting dependency paths for impact answers, taken from the prediction. */
  diagram?: { command: string; target: string; outcomes: Record<string, Outcome>; edges: PathEdge[] } | null;
}

export interface ScenarioInfo {
  id: string;
  kind: "configuration" | "validation";
  title: string;
  description: string;
  /** Set on the synthetic industry examples (e.g. "Automotive software"). */
  industry?: string | null;
}

export interface ScenarioResult extends ScenarioInfo {
  provenance: "synthetic";
  passed: boolean;
  expectations: { name: string; expected: string; actual: string; passed: boolean }[];
  baseline_xml: string | null;
  updated_xml: string | null;
  detail: Record<string, unknown>;
}

export interface CheckInfo {
  id: string;
  description: string;
  default: boolean;
}

// ---------------------------------------------------------------- experiment programme (GET /api/experiments)

export type ConditionStatus = "not_run" | "partial" | "complete" | "config_mismatch";
export type Classification = "not_run" | "confirmed" | "conditional_observed" | "unexpected" | "inconclusive";

export interface Stats { n: number; min: number; median: number; max: number }

export interface ConditionRun {
  experiment_id: string;
  fingerprint: string;
  status: Record<string, string>;
  exit_code: number | null;
  command_ms: number | null;
  recovery_ms: number | null;
  stability: Record<string, string | null>;
  done: string | null;
  config_matches_plan: boolean;
  environment: Record<string, string | null | undefined>;
}

export interface ConditionComponent {
  component: string;
  path: PathEdge[];
  predicted: Record<string, Outcome | null>;
  preregistered: Record<string, Outcome | null>;
  question_ids: string[];
  observed: Record<string, number>;
  repeatable: boolean | null;
  verdicts: Record<string, Record<string, number>>;
  classification: Record<string, Classification>;
  rule_expected?: "target" | "affected" | "unaffected" | null;
  rule?: Record<string, number>;
}

export interface ModelAccuracy {
  exact_correct: number; exact_wrong: number; exact_total: number;
  conditional_affected: number; conditional_unaffected: number; inconclusive: number;
}
export interface RuleAccuracy { correct: number; wrong: number; no_expectation: number }
export type AccuracyBlock = Record<string, ModelAccuracy> & { rule: RuleAccuracy };

export interface TimelineEvent { offset_ms: number; component: string; event: string; pid: number; detail: string }

export interface Condition {
  id: string;
  group: string;
  config: string;
  target: string;
  operation: "restart" | "stop";
  ignore_stateless: boolean;
  repeats: number;
  description: string;
  command: string;
  config_sha256: string | null;
  status: ConditionStatus;
  runs: ConditionRun[];
  components: ConditionComponent[];
  edges: PathEdge[];
  role?: "development" | "holdout";
  preregistered: { recorded_at: string; recorded_after_runs: boolean; config_sha256: string; model_versions?: string[] } | null;
  preregistered_matches_config: boolean;
  preregistered_matches_model?: Record<string, boolean | null>;
  accuracy?: AccuracyBlock | null;
  recovery_ms: Stats | null;
  command_ms: Stats | null;
  timeline: { experiment_id: string; events: TimelineEvent[] } | null;
}

export interface Comparison {
  kind: "baseline_vs_updated" | "plain_vs_s" | "stop_vs_restart";
  a: string;
  b: string;
  title: string;
  available: boolean;
  missing: string[];
  differences: number;
  rows: { component: string; a: Record<string, number> | null; b: Record<string, number> | null; a_effect: string; b_effect: string; differs: boolean }[];
}

export interface ExperimentsResponse {
  current_model: string;
  original_model: string;
  summary: { conditions: number; conditions_run: number; runs: number; preregistered: number; configurations?: number; holdout_runs?: number };
  models?: ModelVersion[];
  observed_rule?: { id: string; statement: string; derived_from: string[] };
  accuracy?: { development: AccuracyBlock | null; holdout: AccuracyBlock | null };
  conditions: Condition[];
  comparisons: Comparison[];
  unplanned_runs: string[];
}
