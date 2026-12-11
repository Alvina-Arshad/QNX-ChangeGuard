from types import SimpleNamespace

import pytest

from changeguard import llm
from changeguard.analysis import analyze_pair
from changeguard.explain import Context, answer, classify


@pytest.fixture
def ctx(baseline, updated):
    return Context(analysis=analyze_pair(baseline, updated))


@pytest.mark.parametrize("q,intent", [
    ("Why is cg_display affected when cg_logger restarts?", "impact"),
    ("Which changes are significant?", "change"),
    ("Are there any dependency violations?", "violation"),
    ("What should I investigate before deploying?", "investigate"),
    ("Where is the documentation uncertain?", "uncertainty"),
    ("Do the runtime observations match the predictions?", "runtime"),
    ("Tell me a joke", "unknown"),
])
def test_classify(q, intent):
    assert classify(q) == intent


def test_impact_answer_paths(ctx):
    a = answer("Why is cg_display affected when cg_logger restarts?", ctx)
    assert "certainly affected" in a.markdown and "`cg_alert` (session)" in a.markdown
    a = answer("Why is cg_sensor affected when cg_logger restarts?", ctx)
    assert "possibly affected" in a.markdown and any(c.ref == "Q-STATELESS-NO-S" for c in a.citations)
    a = answer("What does restarting cg_sensor affect?", ctx)
    assert "Certain: `cg_alert`, `cg_display`, `cg_processor`" in a.markdown


def test_impact_answer_diagram_matches_prediction(ctx):
    a = answer("Why is cg_display affected when cg_logger restarts?", ctx)
    assert a.diagram is not None and a.diagram.target == "cg_logger"
    assert a.diagram.outcomes["cg_logger"] == "target" and a.diagram.outcomes["cg_display"] == "certain"
    assert {(e.dependent, e.prerequisite) for e in a.diagram.edges} == {("cg_alert", "cg_logger"), ("cg_display", "cg_alert")}
    assert answer("What changed?", ctx).diagram is None


def test_other_answers(ctx):
    assert "5 change(s)" in answer("Which changes are significant?", ctx).markdown
    assert "no errors or warnings" in answer("Any violations?", ctx).markdown
    inv = answer("What should I investigate?", ctx).markdown
    assert "priority" in inv and "Runtime validation is pending" in inv
    assert "Q-DEFAULT-STATE" in answer("Where is the documentation uncertain?", ctx).markdown
    assert answer("Tell me a joke", ctx).limitations
    assert "No configuration" in answer("Which changes?", Context()).markdown


def test_llm_requires_consent_and_operator(ctx, monkeypatch):
    det = answer("Which changes are significant?", ctx)
    with pytest.raises(llm.LlmUnavailable, match="consent"):
        llm.rephrase(det, consent=False)
    monkeypatch.delenv("CHANGEGUARD_LLM", raising=False)
    with pytest.raises(llm.LlmUnavailable, match="not enabled"):
        llm.rephrase(det, consent=True)


def test_llm_with_fake_client(ctx):
    det = answer("Which changes are significant?", ctx)
    sent = {}

    class FakeMessages:
        def create(self, **kw):
            sent.update(kw)
            return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text="Rephrased.")])

    fake = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    out = llm.rephrase(det, consent=True, client=fake)
    assert out.mode == "generative" and out.generated_from == det.markdown
    assert sent["model"] == "claude-opus-5-5" and det.markdown in sent["messages"][0]["content"]

    class Refuse(FakeMessages):
        def create(self, **kw):
            return SimpleNamespace(stop_reason="refusal", content=[])
    with pytest.raises(llm.LlmUnavailable):
        llm.rephrase(det, consent=True, client=SimpleNamespace(beta=SimpleNamespace(messages=Refuse())))


def test_impact_answer_quotes_the_configuration_lines(baseline, updated):
    from conftest import CONFIGS

    text = (CONFIGS / "updated.xml").read_text()
    ctx = Context(analysis=analyze_pair(baseline, updated), source_text=text)
    a = answer("Why is cg_display affected when cg_logger restarts?", ctx)
    quoted = [c for c in a.citations if c.kind == "config" and c.excerpt]
    assert quoted, a.citations
    for c in quoted:  # every excerpt is exactly the cited line of the file
        assert text.splitlines()[c.line - 1].strip() == c.excerpt
    assert any("<SLM:depend" in c.excerpt for c in quoted)


def test_generative_mode_cannot_change_the_engineering_result(baseline, updated):
    """The provider only rewrites prose: citations, diagram and the deterministic text are carried over
    unchanged, and verbatim configuration excerpts are never sent."""
    from conftest import CONFIGS

    ctx = Context(analysis=analyze_pair(baseline, updated), source_text=(CONFIGS / "updated.xml").read_text())
    det = answer("Why is cg_display affected when cg_logger restarts?", ctx)
    sent = {}

    class Fake:
        def create(self, **kw):
            sent.update(kw)
            return SimpleNamespace(stop_reason="end_turn",
                                   content=[SimpleNamespace(type="text", text="cg_display is fine, nothing restarts.")])

    out = llm.rephrase(det, consent=True, client=SimpleNamespace(beta=SimpleNamespace(messages=Fake())))
    assert out.citations == det.citations and out.diagram == det.diagram
    assert out.generated_from == det.markdown and out.mode == "generative"
    prompt = sent["messages"][0]["content"]
    assert not any(c.excerpt and c.excerpt in prompt for c in det.citations if c.excerpt and "<SLM:" in c.excerpt)
