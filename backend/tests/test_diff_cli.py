import json

from changeguard.analysis import analyze_pair
from changeguard.cli import main
from changeguard.slm import diff_configs, parse_config

from conftest import CONFIGS, comp, wrap


def test_demo_diff(baseline, updated):
    d = diff_configs(baseline, updated)
    keys = {(c.component, c.field) for c in d.changes}
    assert keys == {("cg_alert", "depend.state"), ("cg_display", "depend.state"), ("cg_processor", "repair"),
                    ("cg_sensor", "args"), ("cg_sensor", "priority")}
    assert d.summary["dependency_changes"] == 2 and d.summary["new_errors"] == 0


def test_diff_kinds():
    base = parse_config(wrap(comp("a", "<SLM:args>-x</SLM:args>") + comp("gone")
                             + comp("c", '<SLM:depend state="session">a</SLM:depend>')))
    upd = parse_config(wrap(comp("a", "<SLM:priority>10r</SLM:priority>") + comp("new")
                            + comp("c", '<SLM:depend state="stateless">new</SLM:depend>')))
    d = diff_configs(base, upd)
    got = {(c.kind, c.scope, c.component, c.field) for c in d.changes}
    assert ("added", "component", "new", None) in got
    assert ("removed", "component", "gone", None) in got
    assert ("removed", "field", "a", "args") in got
    assert ("added", "field", "a", "priority") in got
    assert ("added", "dependency", "c", "depend") in got
    assert ("removed", "dependency", "c", "depend") in got


def test_module_diff_and_issue_delta():
    base = parse_config(wrap(comp("a") + '<SLM:module name="m"><SLM:member>a</SLM:member></SLM:module>'))
    upd = parse_config(wrap(comp("a", "<SLM:depend state='session'>zz</SLM:depend>")
                            + '<SLM:module name="m"><SLM:member>a*</SLM:member></SLM:module>'))
    d = diff_configs(base, upd)
    assert any(c.scope == "module" and c.kind == "modified" for c in d.changes)
    assert [i.code for i in d.issues.new] == ["MISSING_DEPENDENCY"]
    assert d.summary["new_errors"] == 1


def test_identical_configs(baseline):
    a = analyze_pair(baseline, baseline)
    assert a.diff.changes == [] and a.passed


def test_check_selection(baseline, updated):
    a = analyze_pair(baseline, updated, fail_on=[])
    assert a.passed
    assert {c.id: c.status for c in a.checks}["impact-increase"] == "warn"
    a = analyze_pair(baseline, updated, fail_on=["dependency-change"])
    assert not a.passed


def test_unknown_check(baseline):
    import pytest
    with pytest.raises(ValueError):
        analyze_pair(baseline, baseline, fail_on=["nope"])


def test_cli_exit_codes(tmp_path, capsys):
    b, u = str(CONFIGS / "baseline.xml"), str(CONFIGS / "updated.xml")
    assert main(["check", b]) == 0
    assert main(["review", b, b]) == 0
    assert main(["review", b, u]) == 1
    assert main(["review", b, u, "--fail-on", ""]) == 0
    assert main(["review", b, "/does/not/exist.xml"]) == 2
    assert main(["review", b, u, "--fail-on", "bogus"]) == 2
    assert main(["impact", b, "nope"]) == 2
    bad = tmp_path / "bad.xml"
    bad.write_text("<SLM:system><oops></SLM:system>")
    assert main(["check", str(bad)]) == 1


def test_cli_outputs(tmp_path):
    b, u = str(CONFIGS / "baseline.xml"), str(CONFIGS / "updated.xml")
    out = tmp_path / "r.json"
    main(["review", b, u, "--format", "json", "-o", str(out)])
    data = json.loads(out.read_text())
    assert data["provenance"] == "static" and len(data["diff"]["changes"]) == 5
    md = tmp_path / "r.md"
    main(["review", b, u, "--format", "markdown", "-o", str(md)])
    text = md.read_text()
    assert "## QNX ChangeGuard review" in text and "impact-increase" in text and "does not prove production safety" in text
    imp = tmp_path / "i.json"
    main(["impact", b, "cg_logger", "-s", "--format", "json", "-o", str(imp)])
    assert json.loads(imp.read_text())["command"] == 'slmctl "restart -s cg_logger"'
