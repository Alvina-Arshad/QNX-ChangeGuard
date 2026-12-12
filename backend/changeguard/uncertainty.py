"""Uncertainty and Evidence Explorer.

Sorts everything ChangeGuard knows into five explicit classes:

documented    statements from the official QNX documentation (references.FACTS)
conditional   predictions that hold only under one reading of the documentation
unresolved    documentation questions with no runtime evidence yet
observed      questions with runtime observations (scoped to the tested configuration)
inconclusive  unsupported constructs and observations that could not be interpreted
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from .impact import predict
from .references import FACTS, fact
from .slm.model import SlmConfig
from .validation import ValidationResult


class OpenQuestion(BaseModel):
    id: str
    question: str
    why_uncertain: str
    facts: list[str]
    how_tested: str
    experiments_in_plan: list[str]
    changeguard_handling: str


QUESTIONS: dict[str, OpenQuestion] = {q.id: q for q in [
    OpenQuestion(
        id="Q-STATELESS-NO-S",
        question="Does slmctl stop/restart WITHOUT -s also stop stateless dependents?",
        why_uncertain="The slm reference says stateless dependents are unaffected, yet slmctl offers -s to "
                      "'ignore any stateless dependencies when stopping', which implies they are otherwise considered.",
        facts=["F-STATELESS", "F-S-FLAG", "F-RESTART-SEQ"],
        how_tested="Restart cg_logger (stateless dependents only) with and without -s and compare the dependents' PIDs "
                   "(E1); repeat on the updated configuration (E3), on mixed session/stateless chains (E5a) and with "
                   "stop instead of restart (E6a, E6c); holdout robot cell (E9a, E9c).",
        experiments_in_plan=["E1", "E3", "E5a", "E6a", "E6c", "E9a", "E9c"],
        changeguard_handling="Stateless dependents of a plain restart are reported as 'possible', with this condition.",
    ),
    OpenQuestion(
        id="Q-STATELESS-WITH-S",
        question="Does slmctl restart -s stop and restart stateless dependents?",
        why_uncertain="slmctl documents -s as 'ignore any stateless dependencies when stopping components'. Model v1 "
                      "read this as 'leave stateless dependents alone'. Experiment E2 (baseline.xml, one QNX 8.0 "
                      "target) observed the opposite: all stateless dependents were stopped and restarted. The "
                      "wording also fits 'ignore the stateless marking', so the documentation does not settle it.",
        facts=["F-S-FLAG", "F-STATELESS", "F-RESTART-SEQ"],
        how_tested="Restart a server with stateless dependents using -s and compare the dependents' PIDs (E2); "
                   "repeat on the updated configuration (E4) and on mixed session/stateless chains (E5b); "
                   "holdout robot cell (E9b).",
        experiments_in_plan=["E2", "E4", "E5b", "E9b"],
        changeguard_handling="Models v2 and v3: stateless dependents of restart -s are 'possible' with this "
                             "condition. Model v1 (original) predicted them unaffected; it is kept for comparison.",
    ),
    OpenQuestion(
        id="Q-STATELESS-STOP-S",
        question="Does slmctl stop -s stop stateless dependents?",
        why_uncertain="The restart -s observation (E2) is not evidence about stop -s. The two operations are "
                      "documented separately and could treat stateless dependents differently. E6b and E6d "
                      "(baseline.xml, mixed.xml, one QNX 8.0 target) then observed stop -s stopping them.",
        facts=["F-S-FLAG", "F-STATELESS"],
        how_tested="E6b: stop -s cg_logger on baseline.xml, with E6a (plain stop) as control, and E6d/E6c on "
                   "mixed.xml; check whether the stateless dependents keep their PIDs. Holdout: E9d.",
        experiments_in_plan=["E6a", "E6b", "E6c", "E6d", "E9d"],
        changeguard_handling="Model v3: stateless dependents of stop -s are 'possible' with this condition. Model v2 "
                             "kept the v1 reading (unaffected) and is kept for comparison, as is v1.",
    ),
    OpenQuestion(
        id="Q-DEFAULT-STATE",
        question="How does SLM treat <SLM:depend> without a state attribute?",
        why_uncertain="The slm reference documents state=\"session|stateless\" but does not state a default.",
        facts=["F-SESSION", "F-STATELESS"],
        how_tested="probe-default-state.xml: restart -s cg_processor; only the default decides whether cg_display restarts.",
        experiments_in_plan=["E7"],
        changeguard_handling="Unspecified dependencies are reported as 'possible' and flagged DEPEND_STATE_UNSPECIFIED.",
    ),
    OpenQuestion(
        id="Q-ISOLATED-INSTANCE",
        question="Can a second slm instance run with its own control path (slm -n)?",
        why_uncertain="-n selects the access point, but running several instances side by side is not described.",
        facts=["F-N-PATH"],
        how_tested="Every experiment starts slm -n /dev/slm-changeguard and records whether the path appears.",
        experiments_in_plan=["E1", "E2", "E3", "E4", "E5a", "E5b", "E6a", "E6b", "E6c", "E6d", "E7", "E8", "E9a", "E9b", "E9c", "E9d"],
        changeguard_handling="The demo never uses /dev/slm; experiments abort if the isolated path cannot be created.",
    ),
    OpenQuestion(
        id="Q-EXIT-CODES",
        question="What exit codes do slm and slmctl return?",
        why_uncertain="Exit codes are not documented for either utility.",
        facts=["F-VERBOSE"],
        how_tested="Every command's exit code is recorded verbatim in the evidence bundle.",
        experiments_in_plan=["E1", "E2", "E3", "E4", "E5a", "E5b", "E6a", "E6b", "E6c", "E6d", "E7", "E8", "E9a", "E9b", "E9c", "E9d"],
        changeguard_handling="Exit codes are displayed as observed values, never interpreted as success/failure by assumption.",
    ),
    OpenQuestion(
        id="Q-STOP-WORDING",
        question="Does slmctl stop stop the component's dependents or its prerequisites?",
        why_uncertain="slmctl says stop 'first stops any dependencies'; the depend and restart descriptions imply dependents.",
        facts=["F-SESSION", "F-RESTART-SEQ"],
        how_tested="E8: stop -s cg_processor; check whether prerequisite cg_sensor keeps its PID. E6c/E6d also "
                   "show whether stopping cg_hub touches anything other than its dependents (cg_control is independent).",
        experiments_in_plan=["E8", "E6c", "E6d"],
        changeguard_handling="ChangeGuard models dependents being stopped (consistent with the depend reference).",
    ),
    OpenQuestion(
        id="Q-PREFIX",
        question="Does slm accept element names without the SLM: prefix?",
        why_uncertain="The docs say all element names start with 'SLM:' but do not say unprefixed names are rejected.",
        facts=["F-PREFIX"],
        how_tested="Not in the experiment plan.",
        experiments_in_plan=[],
        changeguard_handling="Unprefixed elements are parsed and flagged UNPREFIXED_ELEMENTS.",
    ),
]}


class QuestionStatus(BaseModel):
    question: OpenQuestion
    status: str  # unresolved | observed | contradictory
    summary: str
    observations: list[dict] = Field(default_factory=list)


def question_status(validations: list[ValidationResult], bundles_meta: list[dict]) -> list[QuestionStatus]:
    """Aggregate runtime validations (synthetic ones are ignored) into per-question status."""
    runtime = [v for v in validations if v.provenance == "runtime"]
    out: list[QuestionStatus] = []
    for q in QUESTIONS.values():
        obs: list[dict] = []
        for v in runtime:
            for r in v.questions:
                if r.question_id == q.id and r.status != "not_tested":
                    obs.append({"experiment_id": v.experiment_id, "config_sha256": v.config_sha256,
                                "command": v.command, "status": r.status, "detail": r.detail})
        if q.id == "Q-ISOLATED-INSTANCE":
            for m in bundles_meta:
                if m.get("provenance") == "runtime" and m.get("slm_start"):
                    obs.append({"experiment_id": m["experiment_id"], "config_sha256": m["config_sha256"],
                                "command": "slm -n /dev/slm-changeguard", "status": m["slm_start"],
                                "detail": f"Isolated control path start phase result: {m['slm_start']}."})
        if q.id == "Q-EXIT-CODES":
            for m in bundles_meta:
                if m.get("provenance") == "runtime" and m.get("operation_exit") is not None:
                    obs.append({"experiment_id": m["experiment_id"], "config_sha256": m["config_sha256"],
                                "command": m["command"], "status": f"exit={m['operation_exit']}",
                                "detail": "Exit code recorded verbatim."})
        if q.id == "Q-STOP-WORDING":
            for v in runtime:
                if v.prediction.operation != "stop" or not v.target_prerequisites:
                    continue
                by = {c.component: c.observed for c in v.components}
                kept = [p for p in v.target_prerequisites if by.get(p) == "not_restarted"]
                hit = [p for p in v.target_prerequisites if by.get(p) in ("stopped", "restarted")]
                if hit:
                    st = "prerequisites_affected"
                elif len(kept) == len(v.target_prerequisites):
                    st = "prerequisites_kept_running"
                else:
                    st = "inconclusive"
                obs.append({"experiment_id": v.experiment_id, "config_sha256": v.config_sha256,
                            "command": v.command, "status": st,
                            "detail": f"Prerequisites of {v.prediction.target}: kept running {kept or 'none'}, "
                                      f"stopped/restarted {hit or 'none'}."})
        statuses = {o["status"] for o in obs}
        if not obs:
            status, summary = "unresolved", "No runtime evidence yet. Runtime validation pending."
        elif q.id in ("Q-STATELESS-NO-S", "Q-STATELESS-WITH-S", "Q-STATELESS-STOP-S", "Q-DEFAULT-STATE",
                      "Q-STOP-WORDING") and len(statuses) > 1:
            status = "contradictory"
            summary = f"Experiments disagree ({', '.join(sorted(statuses))}). Investigate before relying on either reading."
        else:
            status = "observed"
            configs = sorted({o["config_sha256"][:12] for o in obs})
            summary = (f"Observed in {len(obs)} experiment(s) on configuration(s) {', '.join(configs)}. "
                       "Applies to the tested configuration and target only.")
        out.append(QuestionStatus(question=q, status=status, summary=summary, observations=obs))
    return out


def conditional_predictions(cfg: SlmConfig) -> list[dict]:
    """Every (target, operation, -s) whose outcome depends on an open question."""
    rows = []
    if not cfg.parsed:
        return rows
    for name in sorted(cfg.components):
        for s in (False, True):
            p = predict(cfg, name, "restart", s)
            for c in p.components:
                if c.outcome == "possible":
                    rows.append({"command": p.command, "target": name, "component": c.name,
                                 "conditions": c.conditions, "question_ids": c.question_ids,
                                 "path": [e.model_dump() for e in c.path]})
    return rows


def explorer(cfg: SlmConfig | None, validations: list[ValidationResult], bundles_meta: list[dict]) -> dict:
    qs = question_status(validations, bundles_meta)
    inconclusive = []
    for v in validations:
        if v.provenance != "runtime":
            continue
        for c in v.components:
            if c.verdict in ("inconclusive", "missing_observation"):
                inconclusive.append({"kind": "observation", "experiment_id": v.experiment_id,
                                     "component": c.component, "detail": "; ".join(c.observation.basis)})
    if cfg is not None:
        for i in cfg.issues:
            if i.unsupported:
                inconclusive.append({"kind": "unsupported", "component": i.component, "detail": i.message,
                                     "code": i.code, "line": i.line})
    return {
        "documented": [fact(fid) for fid in FACTS],
        "conditional": conditional_predictions(cfg) if cfg is not None else [],
        "unresolved": [q.model_dump() for q in qs if q.status == "unresolved"],
        "observed": [q.model_dump() for q in qs if q.status != "unresolved"],
        "inconclusive": inconclusive,
        "runtime_experiments": sum(1 for v in validations if v.provenance == "runtime"),
    }
