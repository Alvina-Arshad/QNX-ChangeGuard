"""Evidence-grounded engineering assistant.

Deterministic first: every answer is assembled from the parsed configuration,
the diff, the impact simulator, the uncertainty registry and imported runtime
validations, and every claim carries a citation (documentation fact, config
line, change or experiment). Questions outside these sources get an explicit
"cannot answer from the available evidence".

An LLM (optional, see ``llm.py``) may only *rephrase* a deterministic answer,
and only with explicit consent. It never adds findings.
"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field

from .analysis import PairAnalysis
from .impact import predict
from .references import fact
from .slm.model import SlmConfig
from .uncertainty import QUESTIONS
from .validation import ValidationResult

Intent = Literal["impact", "change", "violation", "investigate", "uncertainty", "runtime", "overview", "unknown"]


class Citation(BaseModel):
    kind: Literal["doc", "config", "change", "prediction", "experiment", "question"]
    ref: str
    detail: str
    url: str | None = None
    line: int | None = None
    # The verbatim configuration line the citation points at (config/change citations only).
    excerpt: str | None = None


class DiagramEdge(BaseModel):
    dependent: str
    prerequisite: str
    state: str


class Diagram(BaseModel):
    """The dependency paths that support an impact answer (drawn by the UI). Taken from the prediction as-is."""
    command: str
    target: str
    outcomes: dict[str, str]  # component -> target | certain | possible | unaffected, for every node in `edges`
    edges: list[DiagramEdge]


class Answer(BaseModel):
    mode: Literal["deterministic", "generative"] = "deterministic"
    intent: Intent
    question: str
    markdown: str
    citations: list[Citation] = Field(default_factory=list)
    follow_ups: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    generated_from: str | None = None  # for generative answers: the deterministic answer used
    diagram: Diagram | None = None


INTENT_WORDS: list[tuple[Intent, tuple[str, ...]]] = [
    ("runtime", ("runtime", "observed", "observation", "experiment", "evidence", "differ", "discrepan", "mismatch",
                 "measured", "actual")),
    ("uncertainty", ("uncertain", "ambigu", "undocumented", "documentation", "unclear", "unknown", "assumption",
                     "open question")),
    ("violation", ("violation", "error", "invalid", "cycle", "circular", "missing", "broken", "fail")),
    ("investigate", ("investigate", "should i", "should we", "next step", "check", "review", "risk", "recommend")),
    ("impact", ("affected", "affect", "restart", "blast", "impact", "stop", "why does", "propagat", "depend")),
    ("change", ("change", "significan", "diff", "modified", "added", "removed", "what changed")),
    ("overview", ("summary", "summarise", "summarize", "overview", "what is", "explain this")),
]


def classify(question: str) -> Intent:
    q = question.lower()
    for intent, words in INTENT_WORDS:
        if any(w in q for w in words):
            return intent
    return "unknown"


def _mentioned(question: str, cfg: SlmConfig | None) -> list[str]:
    if cfg is None:
        return []
    found = []
    for m in re.finditer(r"[A-Za-z0-9_.\-]+", question):
        tok = m.group(0)
        if tok in cfg.components and tok not in found:
            found.append(tok)
    return found


def _doc(fid: str) -> Citation:
    f = fact(fid)
    return Citation(kind="doc", ref=fid, detail=f["statement"], url=f["url"])


def _path_text(target: str, path: list) -> str:
    parts = [f"`{target}`"]
    for e in path:
        d = e if isinstance(e, dict) else e.model_dump()
        parts.append(f"`{d['dependent']}` ({d['state']})")
    return " ⇐ ".join(parts)


class Context(BaseModel):
    analysis: PairAnalysis | None = None
    config: SlmConfig | None = None  # single config when no pair is loaded
    validations: list[ValidationResult] = Field(default_factory=list)
    ignore_stateless: bool = False
    # Raw text of the configuration the answer is about (updated config of a pair), for verbatim excerpts.
    source_text: str | None = None


def _excerpt(ctx: Context, line: int | None) -> str | None:
    """The configuration line exactly as written (trimmed), so every claim can be checked against the file."""
    if not ctx.source_text or not line:
        return None
    lines = ctx.source_text.splitlines()
    return lines[line - 1].strip()[:240] if 0 < line <= len(lines) else None


def _edge_citations(ctx: Context, cfg: SlmConfig, path: list) -> list[Citation]:
    """One citation per SLM:depend element on a dependency path, with its line and verbatim text."""
    out: list[Citation] = []
    for e in path:
        comp = cfg.components.get(e.dependent)
        dep = next((d for d in (comp.depends if comp else []) if d.target == e.prerequisite), None)
        if dep and dep.line:
            out.append(Citation(kind="config", ref=f"{cfg.source}:{dep.line}",
                                detail=f"{e.dependent} depends on {e.prerequisite} ({e.state})",
                                line=dep.line, excerpt=_excerpt(ctx, dep.line)))
    return out


def answer(question: str, ctx: Context) -> Answer:
    question = question.strip()[:1000]
    cfg = ctx.analysis.updated if ctx.analysis else ctx.config
    intent = classify(question)
    names = _mentioned(question, cfg)
    if not question:
        return _fallback("", "unknown")
    if cfg is None:
        return Answer(intent=intent, question=question,
                      markdown="No configuration is loaded. Load the demo pair or upload configurations first.",
                      limitations=["No configuration available."])
    handler = {
        "impact": _impact, "change": _change, "violation": _violation, "investigate": _investigate,
        "uncertainty": _uncertainty, "runtime": _runtime, "overview": _overview,
    }.get(intent)
    if handler is None:
        return _fallback(question, intent)
    return handler(question, ctx, cfg, names)


def _fallback(question: str, intent: Intent) -> Answer:
    return Answer(
        intent=intent, question=question,
        markdown="I can only answer from the loaded configurations, their analysis, the QNX documentation facts "
                 "ChangeGuard tracks, and imported runtime evidence. Try one of the suggested questions.",
        follow_ups=SUGGESTIONS, limitations=["Question did not match a supported topic."])


SUGGESTIONS = [
    "Why is cg_display affected when cg_logger restarts?",
    "Which changes are significant?",
    "What should I investigate before deploying?",
    "Where is the documentation uncertain?",
    "Do the runtime observations match the predictions?",
    "Are there any dependency violations?",
]


# ---------------------------------------------------------------- handlers

def _impact(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    q = question.lower()
    s = ctx.ignore_stateless or " -s" in q or "ignore stateless" in q
    op = "stop" if re.search(r"\bstop", q) and "restart" not in q else "restart"
    if not names:
        return Answer(intent="impact", question=question,
                      markdown="Name a component, e.g. *Why is cg_display affected when cg_logger restarts?*",
                      follow_ups=[f"What does restarting {n} affect?" for n in list(cfg.components)[:3]])
    if len(names) >= 2:
        # target = the name that follows restart/stop most closely
        pos = {n: question.find(n) for n in names}
        verb = max(q.rfind("restart"), q.rfind("stop"))
        target = min(names, key=lambda n: abs(pos[n] - verb) if verb >= 0 else pos[n])
        subject = next(n for n in names if n != target)
    else:
        target, subject = names[0], None

    p = predict(cfg, target, op, s)
    cites = [_doc("F-RESTART-SEQ" if op == "restart" else "F-SESSION"), _doc("F-SESSION"), _doc("F-STATELESS")]
    if s:
        cites.append(_doc("F-S-FLAG"))
    lines = [f"**Static prediction for `{p.command}`** on `{cfg.source}` (`{cfg.sha256[:12]}`)."]
    if subject:
        ci = next(c for c in p.components if c.name == subject)
        cites += _edge_citations(ctx, cfg, ci.path)
        if ci.outcome == "certain":
            lines.append(f"`{subject}` is **certainly affected** via {_path_text(target, ci.path)}. Every edge on "
                         "this path is a session dependency, so slm stops the dependent before the prerequisite.")
        elif ci.outcome == "possible":
            lines.append(f"`{subject}` is **possibly affected** via {_path_text(target, ci.path)}.")
            lines += [f"- {c}" for c in ci.conditions]
            for qid in ci.question_ids:
                cites.append(Citation(kind="question", ref=qid, detail=QUESTIONS[qid].question))
        elif ci.outcome == "target":
            lines.append(f"`{subject}` is the target of the operation.")
        else:
            lines.append(f"`{subject}` is **not affected**: no dependency path from `{subject}` to `{target}` "
                         "propagates a stop under any documented reading.")
            chain = [d for d in cfg.components[subject].depends]
            if chain:
                lines.append("Its own dependencies: " + ", ".join(f"`{d.target}` ({d.state})" for d in chain) + ".")
        for n in ci.notes:
            lines.append(f"> Note: {n}")
        comp = cfg.components.get(subject)
        if comp and comp.line:
            cites.append(Citation(kind="config", ref=f"{cfg.source}:{comp.line}", detail=f"component {subject}",
                                  line=comp.line, excerpt=_excerpt(ctx, comp.line)))
    else:
        lines.append(f"- Certain: {', '.join(f'`{n}`' for n in p.certain) or 'none'}")
        lines.append(f"- Possible: {', '.join(f'`{n}`' for n in p.possible) or 'none'}")
        lines.append(f"- Unaffected: {', '.join(f'`{n}`' for n in p.unaffected) or 'none'}")
        for c in p.components:
            if c.outcome in ("certain", "possible"):
                lines.append(f"  - `{c.name}`: {_path_text(target, c.path)}")
        seen: set[str] = set()
        for c in p.components:
            for cit in _edge_citations(ctx, cfg, c.path):
                if cit.ref not in seen:
                    seen.add(cit.ref)
                    cites.append(cit)
    cites.append(Citation(kind="prediction", ref=p.command, detail=f"certain={p.certain} possible={p.possible}"))
    shown = [c for c in p.components if (c.name == subject if subject else c.outcome in ("certain", "possible"))]
    edges: dict[tuple[str, str], DiagramEdge] = {}
    for c in shown:
        for e in c.path:
            edges[(e.dependent, e.prerequisite)] = DiagramEdge(dependent=e.dependent, prerequisite=e.prerequisite, state=e.state)
    nodes = {target} | {n for k in edges for n in k}
    outcome = {c.name: c.outcome for c in p.components}
    diagram = Diagram(command=p.command, target=target, outcomes={n: outcome.get(n, "unaffected") for n in sorted(nodes)},
                      edges=list(edges.values())) if edges else None
    return Answer(intent="impact", question=question, markdown="\n".join(lines), citations=cites, diagram=diagram,
                  limitations=["Static prediction; application crash/reconnect behaviour is not modelled."],
                  follow_ups=[f"What does restarting {target} with -s affect?" if not s else
                              f"What does restarting {target} affect?",
                              "Do the runtime observations match the predictions?"])


def _change(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    if not ctx.analysis:
        return Answer(intent="change", question=question, markdown="Load a baseline and an updated configuration "
                      "to discuss changes.", limitations=["Only one configuration loaded."])
    changes = ctx.analysis.diff.changes
    if names:
        changes = [c for c in changes if c.component in names]
    if not changes:
        return Answer(intent="change", question=question, markdown="No semantic changes found"
                      + (f" for {', '.join(names)}." if names else "."))
    order = {"high": 0, "medium": 1, "low": 2}
    changes = sorted(changes, key=lambda c: order[c.significance])
    lines = [f"**{len(changes)} change(s)**, most significant first:"]
    cites: list[Citation] = []
    for c in changes[:12]:
        lines.append(f"- **{c.significance}**: `{c.component}` {c.field or c.scope} ({c.kind}). {c.note}")
        cites.append(Citation(kind="change", ref=f"{c.component}.{c.field or c.scope}",
                              detail=f"{c.before} → {c.after}", line=c.line_after,
                              excerpt=_excerpt(ctx, c.line_after) if c.after is not None else None))
    increased = [r for r in ctx.analysis.blast_radius if r.increased]
    if increased:
        lines.append("")
        lines.append("Restart blast radius increased for: " + ", ".join(f"`{r.target}`" for r in increased) + ".")
    if any(c.scope == "dependency" for c in changes):
        cites += [_doc("F-SESSION"), _doc("F-STATELESS")]
    if any(c.field == "priority" for c in changes):
        cites.append(_doc("F-PRIORITY"))
    if any(c.field == "repair" for c in changes):
        cites.append(_doc("F-REPAIR"))
    return Answer(intent="change", question=question, markdown="\n".join(lines), citations=cites,
                  limitations=["Significance is a rule-based rating, not a measured risk."],
                  follow_ups=["What should I investigate before deploying?"])


def _violation(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    issues = [i for i in cfg.issues if i.severity.value in ("error", "warning")]
    if names:
        issues = [i for i in issues if i.component in names]
    if not issues:
        return Answer(intent="violation", question=question,
                      markdown=f"`{cfg.source}` has no errors or warnings" + (f" for {', '.join(names)}." if names else "."))
    lines, cites = [f"`{cfg.source}` has {sum(i.severity.value == 'error' for i in issues)} error(s) and "
                    f"{sum(i.severity.value == 'warning' for i in issues)} warning(s):"], []
    doc_for = {"CIRCULAR_DEPENDENCY": "F-CYCLE", "MISSING_DEPENDENCY": "F-START-ORDER", "COMMAND_MISSING": "F-COMMAND",
               "UNPREFIXED_ELEMENTS": "F-PREFIX", "XML_ENTITY_FORBIDDEN": "F-ENTITY", "REPAIR_INVALID": "F-REPAIR",
               "WAITFOR_INVALID": "F-WAITFOR", "PRIORITY_FORMAT": "F-PRIORITY"}
    new = {(i.code, i.message) for i in ctx.analysis.diff.issues.new} if ctx.analysis else set()
    for i in issues[:15]:
        tag = " *(new in this change)*" if (i.code, i.message) in new else ""
        loc = f" (line {i.line})" if i.line else ""
        lines.append(f"- **{i.severity.value}** `{i.code}`{loc}{tag}: {i.message}")
        if i.line:
            cites.append(Citation(kind="config", ref=f"{cfg.source}:{i.line}", detail=i.code, line=i.line,
                                  excerpt=_excerpt(ctx, i.line)))
        if i.code in doc_for:
            cites.append(_doc(doc_for[i.code]))
    return Answer(intent="violation", question=question, markdown="\n".join(lines), citations=cites,
                  follow_ups=["What should I investigate before deploying?"])


def _investigate(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    items: list[str] = []
    cites: list[Citation] = []
    for i in cfg.errors:
        items.append(f"Fix `{i.code}`{f' at line {i.line}' if i.line else ''}: {i.message}")
    if ctx.analysis:
        for r in ctx.analysis.blast_radius:
            if r.increased:
                items.append(f"Restarting `{r.target}` now affects {r.updated_certain} certain + {r.updated_possible} "
                             f"possible dependents (was {r.baseline_certain} + {r.baseline_possible}). Confirm the "
                             "dependents tolerate this, or restore the earlier dependency state.")
        for c in ctx.analysis.diff.changes:
            if c.field == "priority":
                items.append(f"`{c.component}` priority {c.before.get('raw') if c.before else None} → "
                             f"{c.after.get('raw') if c.after else None}: re-check scheduling and latency on target "
                             "hardware. Static analysis says nothing about timing.")
                cites.append(_doc("F-PRIORITY"))
            if c.field == "repair":
                items.append(f"`{c.component}` recovery changed ({c.before} → {c.after}): verify fault-injection "
                             "behaviour.")
                cites.append(_doc("F-REPAIR"))
    possible = {(c["component"], tuple(c["question_ids"])) for c in _conditional_rows(cfg)}
    qids = sorted({q for _, qs in possible for q in qs})
    for qid in qids:
        validated = any(r.question_id == qid and r.status != "not_tested" and v.provenance == "runtime"
                        for v in ctx.validations for r in v.questions)
        if not validated:
            items.append(f"Predictions depend on open question {qid} ({QUESTIONS[qid].question}). Run "
                         f"experiment(s) {', '.join(QUESTIONS[qid].experiments_in_plan)} on a QNX target.")
            cites.append(Citation(kind="question", ref=qid, detail=QUESTIONS[qid].question))
    for v in ctx.validations:
        if v.status != "consistent":
            items.append(f"Experiment `{v.experiment_id}` is {v.status}: review it in the Runtime Evidence Lab.")
            cites.append(Citation(kind="experiment", ref=v.experiment_id, detail=v.status))
    if not ctx.validations:
        items.append("No runtime evidence has been imported. Runtime validation is pending.")
    md = "**Suggested investigation, derived from the analysis:**\n" + "\n".join(f"{n}. {t}" for n, t in
                                                                               enumerate(items, 1))
    return Answer(intent="investigate", question=question, markdown=md, citations=cites,
                  limitations=["Recommendations are rule-based and cover only what ChangeGuard models."])


def _conditional_rows(cfg: SlmConfig) -> list[dict]:
    from .uncertainty import conditional_predictions
    return conditional_predictions(cfg)


def _uncertainty(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    lines = ["The SDP 8.0 documentation leaves these points open. ChangeGuard reports them and does not "
             "guess an answer:"]
    cites: list[Citation] = []
    for q in QUESTIONS.values():
        observed = [r for v in ctx.validations if v.provenance == "runtime" for r in v.questions
                    if r.question_id == q.id and r.status != "not_tested"]
        status = f"observed in {len(observed)} experiment(s)" if observed else "unresolved"
        lines.append(f"- **{q.id}** ({status}): {q.question} *Why:* {q.why_uncertain} "
                     f"*Handling:* {q.changeguard_handling}")
        cites += [_doc(f) for f in q.facts[:2]]
    affected = _conditional_rows(cfg)
    if affected:
        lines.append(f"\nIn `{cfg.source}`, {len(affected)} predicted outcome(s) depend on these questions.")
    return Answer(intent="uncertainty", question=question, markdown="\n".join(lines),
                  citations=list({c.ref: c for c in cites}.values()),
                  follow_ups=["Do the runtime observations match the predictions?"])


def _runtime(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    runtime = [v for v in ctx.validations if v.provenance == "runtime"]
    if not runtime:
        return Answer(intent="runtime", question=question,
                      markdown="**Runtime validation pending.** No QNX runtime evidence has been imported, so there "
                               "is nothing to compare. Run `qnx/scripts/run_experiments.sh` against a QNX 8.0 "
                               "target and import the bundles.",
                      limitations=["No runtime evidence."])
    lines, cites = [], []
    for v in runtime:
        lines.append(f"**{v.experiment_id}**: `{v.command}`: **{v.status}** "
                     f"({', '.join(f'{k}={n}' for k, n in sorted(v.counts.items()))})")
        cites.append(Citation(kind="experiment", ref=v.experiment_id, detail=f"config {v.config_sha256[:12]}"))
        for c in v.components:
            if names and c.component not in names:
                continue
            if c.verdict in ("unexpected", "missed", "inconclusive", "missing_observation") or names:
                lines.append(f"- `{c.component}`: predicted {c.predicted}, observed {c.observed} → "
                             f"**{c.verdict}**. {c.explanation} Basis: {' '.join(c.observation.basis)}")
                if c.verdict == "unexpected":
                    lines.append("  Possible causes to check: an application-level crash (look for a missing STOP "
                                 "line with signal 15), a repair policy restart, or SLM semantics not captured by "
                                 "the model.")
                if c.verdict == "missed":
                    lines.append("  Possible causes to check: dependency not declared as expected, the operation "
                                 "failed (see its exit code), or the observation window closed too early.")
        for r in v.questions:
            if r.status != "not_tested":
                lines.append(f"- {r.question_id}: {r.status}. {r.detail}")
    lines.append("\n_Each result applies to the tested configuration and target only._")
    return Answer(intent="runtime", question=question, markdown="\n".join(lines), citations=cites)


def _overview(question: str, ctx: Context, cfg: SlmConfig, names: list[str]) -> Answer:
    if names:
        c = cfg.components[names[0]]
        deps = ", ".join(f"`{d.target}` ({d.state})" for d in c.depends) or "none"
        users = [n for n, o in cfg.components.items() if any(d.target == c.name for d in o.depends)]
        md = (f"`{c.name}` runs `{c.command}` {c.args or ''}. Priority {c.priority.raw if c.priority else 'default'}, "
              f"repair {c.repair.mode if c.repair else 'default'}, waitfor "
              f"{c.waitfor.wait + ' ' + (c.waitfor.data or '') if c.waitfor else 'none'}. Depends on {deps}. "
              f"Used by {', '.join(f'`{u}`' for u in users) or 'nothing'}.")
        return Answer(intent="overview", question=question, markdown=md,
                      citations=[Citation(kind="config", ref=f"{cfg.source}:{c.line}", detail=c.name, line=c.line)])
    a = ctx.analysis
    md = f"`{cfg.source}`: {len(cfg.components)} components, {len(cfg.modules)} modules, {len(cfg.errors)} errors."
    if a:
        md += (f" Compared with `{a.baseline.source}`: {len(a.diff.changes)} changes; review "
               f"{'passes' if a.passed else 'fails'} ({', '.join(c.id for c in a.checks if c.status == 'fail') or 'no failing checks'}).")
    md += f" Runtime experiments imported: {sum(v.provenance == 'runtime' for v in ctx.validations)}."
    return Answer(intent="overview", question=question, markdown=md, follow_ups=SUGGESTIONS[:3])
