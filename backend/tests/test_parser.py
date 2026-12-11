import pytest

from changeguard.slm import parse_config
from changeguard.slm import safe_xml

from conftest import comp, wrap


def codes(cfg, severity=None):
    return [i.code for i in cfg.issues if severity is None or i.severity.value == severity]


def test_demo_configs_are_valid(baseline, updated):
    for cfg in (baseline, updated):
        assert cfg.valid, cfg.issues
        assert set(cfg.components) == {"cg_logger", "cg_sensor", "cg_processor", "cg_alert", "cg_display"}
        assert sorted(cfg.modules["changeguard_demo"].resolved_members) == sorted(cfg.components)
    assert baseline.sha256 != updated.sha256


def test_component_fields_parsed(baseline):
    p = baseline.components["cg_processor"]
    assert p.command == "/data/changeguard/bin/cg_processor"
    assert p.args_list == ["-n", "cg_processor", "-s", "cg_sensor"]
    assert p.priority.value == 15 and p.priority.policy == "RR"
    assert p.waitfor.wait == "pathname" and p.waitfor.data == "/dev/name/local/cg_processor"
    assert p.waitfor.polltime == "100:5000"
    assert p.repair.mode == "restart"
    assert [(d.target, d.state) for d in p.depends] == [("cg_sensor", "session"), ("cg_logger", "stateless")]
    assert p.line is not None


def test_all_documented_component_children():
    xml = wrap(comp("a", """
      <SLM:args>-v "two words"</SLM:args><SLM:cd>/tmp</SLM:cd><SLM:debug>-vvv</SLM:debug>
      <SLM:envvar clear="none">A=1</SLM:envvar><SLM:groups>1,2</SLM:groups><SLM:priority>12f</SLM:priority>
      <SLM:repair backoff="3">restart</SLM:repair><SLM:rlimit>nofile:10:20</SLM:rlimit><SLM:runmask>0x5</SLM:runmask>
      <SLM:stderr iomode="a">/tmp/e</SLM:stderr><SLM:stdin>/dev/null</SLM:stdin><SLM:stdout>/tmp/o</SLM:stdout>
      <SLM:stop stop="signal" child="true" timeout="500">TERM</SLM:stop><SLM:type>demo_t</SLM:type>
      <SLM:user>0:0</SLM:user><SLM:waitfor wait="delay">200</SLM:waitfor><SLM:ability>public_channel</SLM:ability>
    """))
    cfg = parse_config(xml)
    assert cfg.valid, cfg.issues
    a = cfg.components["a"]
    assert a.args_list == ["-v", "two words"]
    assert a.repair.backoff_s == 3
    assert a.stop.timeout_ms == 500 and a.stop.child == "true"
    assert a.runmask == "0x5" and a.priority.policy == "FIFO"
    assert a.envvars == ["A=1"] and a.abilities == ["public_channel"]
    assert not [i for i in cfg.issues if i.unsupported]


@pytest.mark.parametrize("inner,code", [
    ("<SLM:repair>sometimes</SLM:repair>", "REPAIR_INVALID"),
    ('<SLM:repair backoff="x">restart</SLM:repair>', "REPAIR_BACKOFF_INVALID"),
    ('<SLM:waitfor wait="forever"/>', "WAITFOR_INVALID"),
    ('<SLM:waitfor wait="delay">soon</SLM:waitfor>', "WAITFOR_DELAY_INVALID"),
    ('<SLM:waitfor wait="pathname"></SLM:waitfor>', "WAITFOR_PATH_MISSING"),
    ('<SLM:depend state="sticky">b</SLM:depend>', "DEPEND_STATE_INVALID"),
    ("<SLM:depend>nobody</SLM:depend>", "MISSING_DEPENDENCY"),
    ("<SLM:depend state=\"session\">a</SLM:depend>", "SELF_DEPENDENCY"),
    ("<SLM:runmask>cpu0</SLM:runmask>", "RUNMASK_INVALID"),
])
def test_component_errors(inner, code):
    cfg = parse_config(wrap(comp("a", inner) + comp("b")))
    assert code in codes(cfg, "error")
    assert not cfg.valid


@pytest.mark.parametrize("inner,code", [
    ("<SLM:priority>high</SLM:priority>", "PRIORITY_FORMAT"),
    ("<SLM:depend>b</SLM:depend>", "DEPEND_STATE_UNSPECIFIED"),
    ('<SLM:waitfor wait="pathname" polltime="100">/p</SLM:waitfor>', "WAITFOR_POLLTIME_FORMAT"),
    ("<SLM:args>a 'b</SLM:args>", "ARGS_QUOTING"),
    ("<SLM:cd>/a</SLM:cd><SLM:cd>/b</SLM:cd>", "REPEATED_ELEMENT"),
])
def test_component_warnings(inner, code):
    cfg = parse_config(wrap(comp("a", inner) + comp("b")))
    assert code in codes(cfg, "warning")


def test_missing_command_and_name():
    cfg = parse_config(wrap(comp("a", command="") + '<SLM:component><SLM:command>/x</SLM:command></SLM:component>'))
    assert {"COMMAND_MISSING", "COMPONENT_NO_NAME"} <= set(codes(cfg, "error"))


def test_launch_options():
    cfg = parse_config(wrap(
        comp("s", "", command="") .replace("<SLM:component name=\"s\">", '<SLM:component name="s"><SLM:command launch="session">/bin/sh</SLM:command>')
        + '<SLM:component name="b"><SLM:command launch="builtin">format_disk</SLM:command></SLM:component>'
        + '<SLM:component name="c"><SLM:command launch="critical pathname turbo">/x</SLM:command></SLM:component>'
        + '<SLM:component name="m"><SLM:command launch="builtin">mkdir</SLM:command><SLM:args>/tmp/x 0755</SLM:args></SLM:component>'
    ))
    errs, warns, infos = codes(cfg, "error"), codes(cfg, "warning"), codes(cfg, "info")
    assert "SESSION_WITHOUT_TTY" in errs
    assert "UNKNOWN_BUILTIN" in errs
    assert "UNKNOWN_LAUNCH_OPTION" in warns
    assert "CRITICAL_COMPONENT" in infos
    assert cfg.components["c"].launch == ["critical", "pathname", "turbo"]
    assert cfg.components["m"].is_builtin


def test_duplicates():
    cfg = parse_config(wrap(comp("a") + comp("a") + '<SLM:module name="m"/><SLM:module name="m"/>'))
    assert {"DUPLICATE_COMPONENT", "DUPLICATE_MODULE"} <= set(codes(cfg, "error"))


def test_module_wildcards_and_rules():
    cfg = parse_config(wrap(
        comp("devb-a") + comp("devb-b") + comp("net")
        + '<SLM:module name="disks"><SLM:member>devb-*</SLM:member><SLM:member>nope</SLM:member>'
          '<SLM:depend state="session">net</SLM:depend></SLM:module>'
    ))
    assert cfg.modules["disks"].resolved_members == ["devb-a", "devb-b"]
    assert "MODULE_MEMBER_UNMATCHED" in codes(cfg, "warning")
    assert "MODULE_DEPEND" in codes(cfg, "error")


def test_depend_on_module_is_flagged_unsupported():
    cfg = parse_config(wrap(comp("a", '<SLM:depend state="session">grp</SLM:depend>') + comp("b")
                            + '<SLM:module name="grp"><SLM:member>b</SLM:member></SLM:module>'))
    issue = next(i for i in cfg.issues if i.code == "DEPEND_ON_MODULE")
    assert issue.unsupported


def test_known_misconception_elements():
    cfg = parse_config(wrap(comp("a", "<SLM:restart>yes</SLM:restart><SLM:sched>fifo</SLM:sched>") + "<SLM:service/>"))
    msgs = [i.message for i in cfg.issues if i.code == "UNSUPPORTED_ELEMENT"]
    assert len(msgs) == 3
    assert any("SLM:repair" in m for m in msgs)
    assert any("SLM:priority" in m for m in msgs)


def test_unprefixed_and_other_prefix():
    cfg = parse_config("<system><component name='a'><command>/x</command></component></system>")
    assert cfg.valid and "UNPREFIXED_ELEMENTS" in codes(cfg, "warning")
    assert cfg.prefixed is False
    cfg = parse_config("<slm:system><slm:component name='a'><slm:command>/x</slm:command></slm:component></slm:system>")
    assert "NONSTANDARD_PREFIX" in codes(cfg, "warning")


def test_root_must_be_system():
    cfg = parse_config("<SLM:config/>")
    assert codes(cfg) == ["ROOT_NOT_SYSTEM"]


def test_cycle_detection():
    cfg = parse_config(wrap(
        comp("a", '<SLM:depend state="session">b</SLM:depend>')
        + comp("b", '<SLM:depend state="stateless">c</SLM:depend>')
        + comp("c", '<SLM:depend state="session">a</SLM:depend>')
    ))
    cyc = [i for i in cfg.issues if i.code == "CIRCULAR_DEPENDENCY"]
    assert len(cyc) == 1 and "a → b → c → a" in cyc[0].message


# ------------------------------------------------------------------ security

def test_external_entity_refused_and_not_read(tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("TOPSECRET")
    xml = f"""<?xml version="1.0"?>
<!DOCTYPE SLM_system [<!ENTITY inc SYSTEM "{secret.as_uri()}">]>
<SLM:system>&inc;</SLM:system>"""
    cfg = parse_config(xml)
    assert codes(cfg) == ["XML_ENTITY_FORBIDDEN"]
    assert "TOPSECRET" not in cfg.model_dump_json()
    assert not cfg.parsed


def test_billion_laughs_refused():
    xml = """<?xml version="1.0"?>
<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]>
<SLM:system><SLM:component name="&lol2;"><SLM:command>/x</SLM:command></SLM:component></SLM:system>"""
    assert codes(parse_config(xml)) == ["XML_ENTITY_FORBIDDEN"]


def test_external_dtd_refused():
    xml = '<?xml version="1.0"?><!DOCTYPE SLM_system SYSTEM "http://example.invalid/slm.dtd"><SLM:system/>'
    assert codes(parse_config(xml)) == ["XML_EXTERNAL_REFERENCE_FORBIDDEN"]


def test_undefined_entity_refused():
    assert codes(parse_config("<SLM:system>&nope;</SLM:system>")) == ["XML_ENTITY_FORBIDDEN"]


def test_malformed_xml_reports_line():
    cfg = parse_config("<SLM:system>\n<SLM:component name='a'>\n</SLM:system>")
    issue = cfg.issues[0]
    assert issue.code == "XML_SYNTAX" and issue.line == 3


def test_size_and_depth_limits(monkeypatch):
    monkeypatch.setattr(safe_xml, "MAX_BYTES", 50)
    assert codes(parse_config(wrap(comp("a") * 5))) == ["XML_TOO_LARGE"]
    monkeypatch.setattr(safe_xml, "MAX_BYTES", 2_000_000)
    deep = "<SLM:system>" + "<x>" * 40 + "</x>" * 40 + "</SLM:system>"
    assert codes(parse_config(deep)) == ["XML_TOO_DEEP"]


def test_empty_document():
    assert codes(parse_config("")) == ["XML_SYNTAX"]
