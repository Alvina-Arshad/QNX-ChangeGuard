import pytest

from changeguard.graph import build_graph, find_cycles, graph_payload, start_layers
from changeguard.impact import compare, predict
from changeguard.slm import parse_config

from conftest import comp, wrap


def test_edge_direction_and_layers(baseline):
    g = build_graph(baseline)
    assert g.has_edge("cg_processor", "cg_sensor")
    assert g.edges["cg_processor", "cg_sensor"]["state"] == "session"
    assert start_layers(baseline) == [["cg_logger"], ["cg_sensor"], ["cg_processor"], ["cg_alert"], ["cg_display"]]


def test_graph_payload(baseline):
    p = graph_payload(baseline)
    assert p["acyclic"] and p["cycles"] == []
    node = next(n for n in p["nodes"] if n["id"] == "cg_processor")
    assert node["dependents"] == ["cg_alert", "cg_display"]
    assert node["prerequisites"] == ["cg_logger", "cg_sensor"]
    assert node["modules"] == ["changeguard_demo"]
    edge = next(e for e in p["edges"] if e["id"] == "cg_processor->cg_sensor")
    assert "Session dependency" in edge["explanation"]


def test_missing_targets_become_phantom_nodes():
    cfg = parse_config(wrap(comp("a", '<SLM:depend state="session">ghost</SLM:depend>')))
    p = graph_payload(cfg)
    assert any(n["id"] == "ghost" and n["missing"] for n in p["nodes"])


def test_cycle_layers_none():
    cfg = parse_config(wrap(comp("a", '<SLM:depend state="session">b</SLM:depend>')
                            + comp("b", '<SLM:depend state="session">a</SLM:depend>')))
    assert find_cycles(cfg) == [["a", "b"]]
    assert start_layers(cfg) is None


def test_session_chain_is_certain(baseline):
    p = predict(baseline, "cg_sensor")
    assert p.certain == ["cg_alert", "cg_processor"]
    assert p.possible == ["cg_display"]  # display -> processor is stateless
    alert = next(c for c in p.components if c.name == "cg_alert")
    assert [(e.dependent, e.prerequisite, e.state) for e in alert.path] == [
        ("cg_processor", "cg_sensor", "session"), ("cg_alert", "cg_processor", "session")]
    assert p.command == 'slmctl "restart cg_sensor"'


def test_ignore_stateless_removes_possible(baseline):
    # Original reading (model v1), kept reproducible. Model v2 is covered in test_model_versions.py.
    p = predict(baseline, "cg_logger", ignore_stateless=True, model="1")
    assert p.certain == [] and p.possible == [] and p.model_version == "1"
    assert p.command == 'slmctl "restart -s cg_logger"'
    p = predict(baseline, "cg_logger")
    assert p.certain == [] and p.possible == ["cg_alert", "cg_display", "cg_processor", "cg_sensor"]
    assert all(c.conditions for c in p.components if c.outcome == "possible")


def test_unspecified_state_is_possible_even_with_s():
    cfg = parse_config(wrap(comp("srv") + comp("cli", "<SLM:depend>srv</SLM:depend>")))
    p = predict(cfg, "srv", ignore_stateless=True)
    assert p.possible == ["cli"]
    assert "without a state attribute" in p.components[0].conditions[0]


def test_stop_and_notes():
    cfg = parse_config(wrap(
        comp("srv")
        + comp("cli", '<SLM:depend state="session">srv</SLM:depend><SLM:waitfor wait="exits">0</SLM:waitfor>')
        + '<SLM:component name="mk"><SLM:command launch="builtin">mkdir</SLM:command>'
          '<SLM:depend state="session">srv</SLM:depend></SLM:component>'))
    p = predict(cfg, "srv", operation="stop")
    cli = next(c for c in p.components if c.name == "cli")
    assert cli.outcome == "certain"
    assert any("does not restart" in n for n in cli.notes) and any("exits" in n for n in cli.notes)
    mk = next(c for c in p.components if c.name == "mk")
    assert any("Builtin" in n for n in mk.notes)


def test_cycle_does_not_hang():
    cfg = parse_config(wrap(comp("a", '<SLM:depend state="session">b</SLM:depend>')
                            + comp("b", '<SLM:depend state="session">a</SLM:depend>')))
    assert predict(cfg, "a").certain == ["b"]


def test_unknown_target():
    with pytest.raises(KeyError):
        predict(parse_config(wrap(comp("a"))), "zzz")


def test_compare_demo(baseline, updated):
    c = compare(baseline, updated, "cg_logger")
    cats = {d.name: d.category for d in c.deltas}
    assert cats["cg_alert"] == "escalated" and cats["cg_display"] == "escalated"
    assert cats["cg_processor"] == "still_affected"
    c = compare(baseline, updated, "cg_logger", ignore_stateless=True, model="1")
    cats = {d.name: d.category for d in c.deltas}
    assert cats == {"cg_alert": "newly_affected", "cg_display": "newly_affected", "cg_logger": "still_affected",
                    "cg_processor": "unaffected", "cg_sensor": "unaffected"}
    alert = next(d for d in c.deltas if d.name == "cg_alert")
    assert alert.updated_path[0].state == "session" and alert.baseline_path == []


def test_compare_target_only_in_one_config():
    base = parse_config(wrap(comp("a")))
    upd = parse_config(wrap(comp("a", '<SLM:depend state="session">n</SLM:depend>') + comp("n")))
    c = compare(base, upd, "n")
    assert c.baseline is None and "new" in c.note
    assert {d.name: d.category for d in c.deltas} == {"a": "newly_affected", "n": "added_component"}
    with pytest.raises(KeyError):
        compare(base, upd, "zzz")
