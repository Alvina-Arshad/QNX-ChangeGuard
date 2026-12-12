"""Compare a static prediction with runtime evidence from one experiment.

Observation of each component uses two independent sources:

1. slm's own view: PIDs from ``slmctl "active -v"`` before and after the operation.
2. The service's own lifecycle log: START/STOP lines it wrote itself (with the signal received).

When both exist and agree, the observation is firm. When they disagree, or
neither is available, the result is *inconclusive*. Nothing is inferred
beyond what was recorded.

A result applies only to the tested configuration, target and environment.
It is not a general statement about QNX.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from .evidence import EvidenceBundle, SlmEntry
from .impact import CURRENT_MODEL, ImpactPrediction, predict

Observed = Literal["restarted", "stopped", "not_restarted", "started", "absent", "inconclusive"]
Verdict = Literal[
    "confirmed", "unexpected", "missed", "resolved_affected", "resolved_unaffected",
    "inconclusive", "missing_observation",
]


class Observation(BaseModel):
    component: str
    pre_pid: int | None = None
    post_pid: int | None = None
    pre_state: str | None = None
    post_state: str | None = None
    slm_view: Observed | None = None
    lifecycle_view: Observed | None = None
    observed: Observed
    events: list[dict] = Field(default_factory=list)
    basis: list[str] = Field(default_factory=list)


class ComponentValidation(BaseModel):
    component: str
    predicted: str
    expected: str
    observed: Observed
    verdict: Verdict
    path: list[dict] = Field(default_factory=list)
    question_ids: list[str] = Field(default_factory=list)
    explanation: str
    observation: Observation


class QuestionResolution(BaseModel):
    question_id: str
    status: Literal["observed_propagates", "observed_does_not_propagate", "contradictory", "not_tested"]
    supporting: list[str] = Field(default_factory=list)
    detail: str


class ValidationResult(BaseModel):
    experiment_id: str
    bundle_fingerprint: str
    model_version: str = CURRENT_MODEL
    provenance: str
    config_sha256: str
    command: str
    target_prerequisites: list[str] = Field(default_factory=list)
    status: Literal["consistent", "discrepancies", "inconclusive"]
    stability: dict[str, str | None]
    counts: dict[str, int]
    components: list[ComponentValidation]
    questions: list[QuestionResolution]
    prediction: ImpactPrediction
    caveats: list[str]


CAVEATS = [
    "This result describes one experiment on one configuration and one target. It is not a general "
    "statement about QNX or SLM.",
    "A passing experiment does not establish production safety or real-time behaviour.",
    "Observation relies on slmctl output and on lifecycle lines written by the demonstration services.",
]


def _entries_by_component(entries: list[SlmEntry] | None) -> dict[str, SlmEntry]:
    return {e.component: e for e in entries or [] if e.component}


def _last_sample_entries(bundle: EvidenceBundle, phase: str) -> list[SlmEntry] | None:
    samples = [s for s in bundle.samples if s.phase == phase and s.entries]
    return samples[-1].entries if samples else None


def observe(bundle: EvidenceBundle, components: list[str]) -> dict[str, Observation]:
    pre = _entries_by_component(bundle.snapshot("pre-active") or _last_sample_entries(bundle, "pre"))
    post = _entries_by_component(bundle.snapshot("post-active") or _last_sample_entries(bundle, "post"))

    op_phase = bundle.phase("operation")
    post_phase = bundle.phase("post")
    window_start = op_phase.begin_ms if op_phase and op_phase.begin_ms is not None else None
    window_end = post_phase.end_ms if post_phase and post_phase.end_ms is not None else None

    result: dict[str, Observation] = {}
    for name in components:
        obs = Observation(component=name, observed="inconclusive")
        b, a = pre.get(name), post.get(name)
        obs.pre_pid, obs.post_pid = (b.pid if b else None), (a.pid if a else None)
        obs.pre_state, obs.post_state = (b.state if b else None), (a.state if a else None)

        # slm view
        if b and b.pid is not None:
            if a and a.pid is not None and a.active is not False:
                obs.slm_view = "restarted" if a.pid != b.pid else "not_restarted"
                obs.basis.append(f"slmctl: PID {b.pid} before, {a.pid} after.")
            else:
                obs.slm_view = "stopped"
                obs.basis.append(f"slmctl: PID {b.pid} before, not active after.")
        elif a and a.pid is not None:
            obs.slm_view = "started"
            obs.basis.append(f"slmctl: not active before, PID {a.pid} after.")

        # lifecycle view (only events inside the operation window)
        evs = [e for e in bundle.service_events if e.component == name
               and (window_start is None or e.ts_ms >= window_start)
               and (window_end is None or e.ts_ms <= window_end)]
        obs.events = [e.model_dump() for e in evs]
        stops = [e for e in evs if e.event == "STOP"]
        starts = [e for e in evs if e.event == "START"]
        if window_start is None:
            obs.basis.append("Operation timestamps missing: lifecycle window unknown.")
        elif stops and starts:
            obs.lifecycle_view = "restarted"
            obs.basis.append(f"lifecycle: STOP ({stops[0].detail}) then START with PID {starts[-1].pid}.")
        elif stops:
            obs.lifecycle_view = "stopped"
            obs.basis.append(f"lifecycle: STOP ({stops[0].detail}), no new START.")
        elif starts:
            obs.lifecycle_view = "started"
            obs.basis.append(f"lifecycle: START with PID {starts[-1].pid}.")
        elif any(e.component == name for e in bundle.service_events):
            obs.lifecycle_view = "not_restarted"
            obs.basis.append("lifecycle: no STOP or START during the operation window.")

        views = [v for v in (obs.slm_view, obs.lifecycle_view) if v]
        if not views:
            obs.observed = "absent" if not b and not a else "inconclusive"
            obs.basis.append("No usable observation for this component.")
        elif len(views) == 2 and views[0] != views[1]:
            obs.observed = "inconclusive"
            obs.basis.append(f"Sources disagree (slmctl: {obs.slm_view}, lifecycle: {obs.lifecycle_view}).")
        else:
            obs.observed = views[0]
            if len(views) == 1:
                obs.basis.append("Single source only.")
        result[name] = obs
    return result


def _affected_word(operation: str) -> str:
    return "stopped" if operation == "stop" else "restarted"


def validate(bundle: EvidenceBundle, model: str = CURRENT_MODEL) -> ValidationResult:
    """Validate one bundle against prediction model ``model`` (the bundle itself is never changed)."""
    cfg = bundle.config()
    if bundle.target_component not in cfg.components:
        raise ValueError(f"Target {bundle.target_component!r} is not in the embedded configuration")
    op = "stop" if bundle.operation == "stop" else "restart"
    pred = predict(cfg, bundle.target_component, op, bundle.ignore_stateless, model=model)
    observations = observe(bundle, sorted(cfg.components))
    affected = _affected_word(op)

    comps: list[ComponentValidation] = []
    for ci in pred.components:
        obs = observations[ci.name]
        o = obs.observed
        was_affected = o in ("restarted", "stopped")
        expected = {"target": affected, "certain": affected, "possible": f"{affected} or not",
                    "unaffected": "not_restarted"}[ci.outcome]
        if o == "absent":
            verdict: Verdict = "missing_observation"
            text = "The component was not observed before or after the operation."
        elif o in ("inconclusive", "started"):
            verdict = "inconclusive"
            text = "The evidence does not show clearly whether the component was affected."
        elif ci.outcome in ("target", "certain"):
            if was_affected:
                verdict, text = "confirmed", f"Predicted {affected} and observed {o}."
            else:
                verdict, text = "missed", f"Predicted {affected} but the component kept running unchanged."
        elif ci.outcome == "possible":
            verdict = "resolved_affected" if was_affected else "resolved_unaffected"
            text = (f"Prediction depended on undocumented behaviour; observed {o} in this experiment "
                    "(this configuration only).")
        else:
            if was_affected:
                verdict, text = "unexpected", f"Predicted unaffected but observed {o}."
            else:
                verdict, text = "confirmed", "Predicted unaffected and observed unchanged."
        comps.append(ComponentValidation(
            component=ci.name, predicted=ci.outcome, expected=expected, observed=o, verdict=verdict,
            path=[e.model_dump() for e in ci.path], question_ids=ci.question_ids, explanation=text,
            observation=obs))

    questions = _resolve_questions(comps, bundle)
    counts: dict[str, int] = {}
    for c in comps:
        counts[c.verdict] = counts.get(c.verdict, 0) + 1

    stability = {p: (bundle.phase(p).result if bundle.phase(p) else None) for p in ("pre", "post")}
    unstable = stability["pre"] != "stable" or stability["post"] != "stable"
    if counts.get("unexpected", 0) or counts.get("missed", 0):
        status: Literal["consistent", "discrepancies", "inconclusive"] = "discrepancies"
    elif unstable or counts.get("inconclusive", 0) or counts.get("missing_observation", 0):
        status = "inconclusive"
    else:
        status = "consistent"

    return ValidationResult(
        experiment_id=bundle.experiment_id, bundle_fingerprint=bundle.fingerprint, model_version=model,
        provenance=bundle.provenance,
        config_sha256=bundle.config_sha256, command=bundle.command,
        target_prerequisites=sorted(d.target for d in cfg.components[bundle.target_component].depends),
        status=status, stability=stability,
        counts=counts, components=comps, questions=questions, prediction=pred, caveats=list(CAVEATS))


def _resolve_questions(comps: list[ComponentValidation], bundle: EvidenceBundle) -> list[QuestionResolution]:
    out = []
    for qid in ("Q-STATELESS-NO-S", "Q-STATELESS-WITH-S", "Q-STATELESS-STOP-S", "Q-DEFAULT-STATE"):
        # Only components whose uncertainty depends on exactly this one question give clean evidence.
        if qid == "Q-STATELESS-STOP-S":
            # Predicted unaffected (v1 reading kept); a firm observation either way answers the question.
            # Model v2 predicted these unaffected (v1 reading kept); model v3 predicts them possible.
            relevant = [c.model_copy(update={"verdict": "resolved_affected" if c.verdict == "unexpected"
                                             else "resolved_unaffected"})
                        for c in comps if c.question_ids == [qid] and c.verdict in ("confirmed", "unexpected")]
            relevant += [c for c in comps if c.question_ids == [qid]
                         and c.verdict in ("resolved_affected", "resolved_unaffected")]
        else:
            relevant = [c for c in comps if c.question_ids == [qid]
                        and c.verdict in ("resolved_affected", "resolved_unaffected")]
        if not relevant:
            out.append(QuestionResolution(question_id=qid, status="not_tested",
                                          detail="This experiment contains no observation that isolates this question."))
            continue
        yes = [c.component for c in relevant if c.verdict == "resolved_affected"]
        no = [c.component for c in relevant if c.verdict == "resolved_unaffected"]
        if yes and no:
            status = "contradictory"
            detail = (f"Within one experiment, {', '.join(yes)} were affected but {', '.join(no)} were not. "
                      "Look for application-level causes before drawing conclusions.")
        elif yes:
            status = "observed_propagates"
            detail = (f"{', '.join(yes)} were {_affected_word(bundle.operation)} even though they reach the target "
                      f"only through edges covered by {qid}.")
        else:
            status = "observed_does_not_propagate"
            detail = f"{', '.join(no)} kept running although they depend on the target only through edges covered by {qid}."
        out.append(QuestionResolution(question_id=qid, status=status, supporting=yes or no,
                                      detail=detail + f" Applies to configuration {bundle.config_sha256[:12]} only."))
    return out
