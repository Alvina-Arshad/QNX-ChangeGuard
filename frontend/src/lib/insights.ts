import type { BlastRadius, PairAnalysis } from "../api/types";

/** Plain-language reading of an analysis. Everything is derived from the API result; nothing is assumed. */
export interface Insight {
  /** advisory = every enforced gate passes, but at least one advisory check triggered. */
  status: "pass" | "advisory" | "review" | "invalid";
  headline: string;
  /** One short sentence for the result banner. */
  summary: string;
  explanation: string;
  failing: PairAnalysis["checks"];
  advisory: PairAnalysis["checks"];
  worst?: BlastRadius & { delta: number };
  changedComponents: string[];
  errors: number;
  warnings: number;
  maxCertain: { updated: number; baseline: number; target?: string };
  conditional: number;
}

const n = (v: number | null) => v ?? 0;
const plural = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;

export function readAnalysis(a: PairAnalysis): Insight {
  const failing = a.checks.filter((c) => c.triggered && c.enforced);
  const advisory = a.checks.filter((c) => c.triggered && !c.enforced);
  const errors = a.updated.issues.filter((i) => i.severity === "error").length;
  const warnings = a.updated.issues.filter((i) => i.severity === "warning").length;
  const changedComponents = [...new Set(a.diff.changes.map((c) => c.component).filter((x): x is string => !!x))].sort();

  const increases = a.blast_radius
    .filter((r) => r.baseline_certain !== null && r.updated_certain !== null)
    .map((r) => ({ ...r, delta: n(r.updated_certain) - n(r.baseline_certain) }))
    .sort((x, y) => y.delta - x.delta || n(y.updated_certain) - n(x.updated_certain));
  const worst = increases[0] && increases[0].delta > 0 ? increases[0] : undefined;

  const topU = [...a.blast_radius].sort((x, y) => n(y.updated_certain) - n(x.updated_certain))[0];
  const maxCertain = {
    updated: Math.max(0, ...a.blast_radius.map((r) => n(r.updated_certain))),
    baseline: Math.max(0, ...a.blast_radius.map((r) => n(r.baseline_certain))),
    target: topU && n(topU.updated_certain) > 0 ? topU.target : undefined,
  };
  const conditional = a.blast_radius.reduce((s, r) => s + n(r.updated_possible), 0);

  let status: Insight["status"] = a.passed ? "pass" : "review";
  let headline: string;
  let explanation: string;
  let summary: string | undefined;
  if (failing.some((c) => c.id === "invalid" || c.id === "new-errors")) {
    status = "invalid";
    headline = "The updated configuration has errors";
    explanation = `${plural(errors, "error")} in ${a.updated.source}. SLM may refuse to load it; fix these before reviewing restart impact.`;
  } else if (failing.some((c) => c.id === "impact-increase")) {
    headline = "Restart impact has increased";
    summary = worst
      ? `Restarting ${worst.target} would now certainly stop ${plural(n(worst.updated_certain), "other service")} (before: ${n(worst.baseline_certain)}).`
      : undefined;
    explanation = worst
      ? `Restarting ${worst.target} would now certainly stop ${plural(n(worst.updated_certain), "other service")} (before: ${n(worst.baseline_certain)} certain, ${n(worst.baseline_possible)} conditional). `
        + `${plural(a.diff.summary.dependency_changes ?? 0, "dependency", "dependencies")} changed type.`
      : "At least one component's predicted restart impact grew.";
  } else if (failing.length) {
    headline = "Configuration requires review";
    explanation = failing.map((c) => c.description).join(". ") + ".";
  } else {
    if (advisory.length) status = "advisory";
    headline = advisory.length ? "Passes the enforced gates, with advisory findings" : "No enforced quality gate is triggered";
    explanation = a.diff.changes.length
      ? `${plural(a.diff.changes.length, "change")} analysed. This is a static prediction from the XML and the QNX documentation, not a runtime guarantee.`
      : "The two configurations are semantically identical.";
    if (advisory.length) {
      explanation += ` ${plural(advisory.length, "advisory check")} still triggered (${advisory.map((c) => c.id).join(", ")}): not enforced, but worth reading.`;
    }
  }
  if (!summary) {
    const parts = [failing.length && plural(failing.length, "blocking check"), advisory.length && plural(advisory.length, "advisory check")].filter(Boolean);
    summary = status === "invalid" ? `${plural(errors, "error")} in ${a.updated.source} must be fixed first.`
      : parts.length ? `${parts.join(" and ")} ${parts.length === 1 && (failing.length + advisory.length) === 1 ? "needs" : "need"} your attention.`
      : a.diff.changes.length ? `${plural(a.diff.changes.length, "change")} analysed; no quality gate is triggered.`
      : "The two configurations are semantically identical.";
  }
  return { status, headline, summary, explanation, failing, advisory, worst, changedComponents, errors, warnings, maxCertain, conditional };
}

export interface NextStep { title: string; detail: string; to: string; tone: "bad" | "warn" | "info" | "ok" }

export function nextSteps(a: PairAnalysis, i: Insight, runtimeExperiments: number | undefined): NextStep[] {
  const out: NextStep[] = [];
  if (i.errors) out.push({ title: `Fix ${plural(i.errors, "configuration error")}`, detail: "See the diagnostics in the configuration review.", to: "/review", tone: "bad" });
  if (i.worst) {
    out.push({
      title: "Review the increased restart impact",
      detail: `Restart of ${i.worst.target} now certainly stops ${n(i.worst.updated_certain)} (was ${n(i.worst.baseline_certain)}).`,
      to: `/architecture?c=${encodeURIComponent(i.worst.target)}&simulate=1`, tone: "warn",
    });
  }
  const weakened = a.checks.find((c) => c.id === "ordering-weakened" && c.triggered);
  if (weakened) {
    out.push({
      title: "Check the weakened startup ordering",
      detail: weakened.detail[0] ?? "A dependency or readiness condition was removed.",
      to: "/review", tone: "warn",
    });
  }
  const deps = a.diff.summary.dependency_changes ?? 0;
  if (deps) out.push({ title: `Inspect ${plural(deps, "changed dependency", "changed dependencies")}`, detail: "Session versus stateless decides what a restart takes down.", to: "/review", tone: "info" });
  if (i.conditional) out.push({ title: "Check the conditional predictions", detail: `${plural(i.conditional, "prediction")} depend on behaviour the documentation leaves open.`, to: "/validation?tab=uncertainty", tone: "warn" });
  if (runtimeExperiments === 0) out.push({ title: "Validate on a QNX 8.0 target", detail: "No runtime evidence is imported yet; predictions are unverified.", to: "/validation", tone: "info" });
  out.push({ title: "Share the engineering report", detail: "Changes, predictions, gates, assumptions and references.", to: "/quality?tab=report", tone: "ok" });
  return out;
}

/** A short review checklist (at most three items), derived from the analysis and the runtime evidence count. */
export interface CheckItem {
  key: "gates" | "changes" | "diagnostics" | "runtime";
  title: string;
  detail: string;
  tone: "bad" | "warn" | "info" | "ok" | "muted";
}

export function checklist(a: PairAnalysis, i: Insight, runtimeExperiments: number | undefined): CheckItem[] {
  const blocking = i.failing.length, adv = i.advisory.length;
  const gates: CheckItem = {
    key: "gates", title: "Quality gates",
    detail: blocking || adv ? [blocking && `${blocking} blocking`, adv && `${adv} advisory`].filter(Boolean).join(" · ") : "All enforced gates pass",
    tone: blocking ? "bad" : adv ? "warn" : "ok",
  };
  const comps = i.changedComponents.length;
  const second: CheckItem = i.errors
    ? { key: "diagnostics", title: "Diagnostics", detail: `${plural(i.errors, "error")}, ${plural(i.warnings, "warning")}`, tone: "bad" }
    : { key: "changes", title: "Configuration changes", detail: a.diff.changes.length ? `${plural(a.diff.changes.length, "change")} in ${plural(comps, "component")}` : "No semantic changes", tone: a.diff.changes.length ? "info" : "muted" };
  const runtime: CheckItem = runtimeExperiments === undefined
    ? { key: "runtime", title: "Runtime validation", detail: "Checking…", tone: "muted" }
    : runtimeExperiments === 0
      ? { key: "runtime", title: "Runtime validation", detail: "Pending: no QNX evidence imported yet", tone: "muted" }
      : { key: "runtime", title: "Runtime validation", detail: `${plural(runtimeExperiments, "experiment")} imported; compare with the predictions`, tone: "info" };
  return [gates, second, runtime];
}
