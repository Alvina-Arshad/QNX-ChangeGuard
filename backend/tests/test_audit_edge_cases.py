"""Edge cases found in the technical audit against the SDP 8.0 slm reference."""

from changeguard.impact import predict
from changeguard.slm.diff import diff_configs
from changeguard.slm.parser import parse_config


def _cfg(body: str):
    return parse_config(f"<SLM:system>{body}</SLM:system>")


def _comp(name, deps=(), extra=""):
    d = "".join(f'<SLM:depend state="{s}">{t}</SLM:depend>' if s else f"<SLM:depend>{t}</SLM:depend>" for t, s in deps)
    return f'<SLM:component name="{name}"><SLM:command>/bin/{name}</SLM:command>{d}{extra}</SLM:component>'


def codes(cfg):
    return {i.code for i in cfg.issues}


def test_repeated_depend_uses_strongest_state_regardless_of_order():
    for order in ((("a", "stateless"), ("a", "session")), (("a", "session"), ("a", "stateless"))):
        cfg = _cfg(_comp("a") + _comp("b", order))
        assert "DUPLICATE_DEPEND" in codes(cfg)
        p = predict(cfg, "a")
        assert p.certain == ["b"] and p.possible == []


def test_repeated_depend_diff_uses_effective_state():
    base = _cfg(_comp("a") + _comp("b", [("a", "session")]))
    upd = _cfg(_comp("a") + _comp("b", [("a", "session"), ("a", "stateless")]))
    assert [c for c in diff_configs(base, upd).changes if c.scope == "dependency"] == []


def test_empty_system_is_an_error():
    assert "NO_COMPONENTS" in codes(_cfg(""))


def test_stop_attributes_are_validated():
    cfg = _cfg(_comp("a", extra='<SLM:stop stop="bogus" child="maybe" timeout="soon">SIGTERM</SLM:stop>'))
    assert {"STOP_MODE_UNKNOWN", "STOP_CHILD_INVALID", "STOP_TIMEOUT_INVALID"} <= codes(cfg)
    ok = _cfg(_comp("a", extra='<SLM:stop stop="signal" child="true" timeout="500">SIGTERM</SLM:stop>'))
    assert not codes(ok) & {"STOP_MODE_UNKNOWN", "STOP_CHILD_INVALID", "STOP_TIMEOUT_INVALID"}


def test_polltime_only_documented_for_pathname_and_exits():
    cfg = _cfg(_comp("a", extra='<SLM:waitfor wait="delay" polltime="10:100">100</SLM:waitfor>'))
    assert "WAITFOR_POLLTIME_IGNORED" in codes(cfg)
    ok = _cfg(_comp("a", extra='<SLM:waitfor wait="pathname" polltime="10:100">/dev/x</SLM:waitfor>'))
    assert "WAITFOR_POLLTIME_IGNORED" not in codes(ok)


def test_stop_operation_is_not_described_as_restart():
    cfg = _cfg(_comp("a") + _comp("b", [("a", "session")]))
    p = predict(cfg, "a", operation="stop")
    b = next(c for c in p.components if c.name == "b")
    assert p.command == 'slmctl "stop a"' and any("does not restart" in n for n in b.notes)


def test_ordering_weakened_check():
    from changeguard.analysis import analyze_pair

    wf = '<SLM:waitfor wait="pathname">/dev/name/local/a</SLM:waitfor>'
    base = _cfg(_comp("a", extra=wf) + _comp("b", [("a", "session")]))
    upd = _cfg(_comp("a") + _comp("b"))
    gate = next(c for c in analyze_pair(base, upd).checks if c.id == "ordering-weakened")
    assert gate.triggered and not gate.enforced and len(gate.detail) == 2
    same = next(c for c in analyze_pair(base, base).checks if c.id == "ordering-weakened")
    assert not same.triggered
