"""Parse and validate QNX SDP 8.0 SLM configuration files.

Reference: QNX SDP 8.0 Utilities Reference, ``slm``
https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slm.html

The parser never executes, opens or resolves anything named in the document.
"""

from __future__ import annotations

import fnmatch
import hashlib
import re
import shlex

from .model import (
    Component,
    Dependency,
    Issue,
    Module,
    Priority,
    Repair,
    Severity,
    SlmConfig,
    StopSpec,
    WaitFor,
)
from .safe_xml import Node, XmlSecurityError, XmlSyntaxError, parse_xml

# Elements documented as children of SLM:component in SDP 8.0
COMPONENT_CHILDREN = {
    "ability", "args", "cd", "command", "debug", "depend", "envvar", "groups",
    "priority", "repair", "rlimit", "runmask", "stderr", "stdin", "stdout",
    "stop", "tty", "type", "user", "waitfor",
}
SINGLE_VALUED = COMPONENT_CHILDREN - {"ability", "depend", "envvar"}
LAUNCH_OPTIONS = {"builtin", "critical", "pathname", "session"}
BUILTINS = {
    "chmod", "no_op", "link", "mkdir", "pathmgr_symlink", "pathmgr_unlink",
    "remove", "symlink", "system", "unlink",
}
REPAIR_MODES = {"default", "none", "stop", "restart"}
WAIT_MODES = {"none", "delay", "pathname", "exits", "blocks"}
DEPEND_STATES = {"session", "stateless"}
PRIORITY_RE = re.compile(r"^(\d+)([froFRO]?)$")
POLICIES = {"f": "FIFO", "r": "RR", "o": "OTHER"}
POLLTIME_RE = re.compile(r"^\d+:\d+$")

# Element names people commonly guess that do NOT exist in the SDP 8.0 SLM schema
KNOWN_MISCONCEPTIONS = {
    "restart": "There is no SLM:restart element in SDP 8.0; recovery is configured with SLM:repair "
               "and the slm -r/-R/-b options.",
    "sched": "There is no SLM:sched element; scheduling policy is part of SLM:priority (e.g. 10r).",
    "dependency": "Use SLM:depend for dependencies.",
    "env": "Use SLM:envvar for environment variables.",
}


def _split(tag: str) -> tuple[str | None, str]:
    if ":" in tag:
        prefix, local = tag.split(":", 1)
        return prefix, local
    return None, tag


class _Ctx:
    def __init__(self) -> None:
        self.issues: list[Issue] = []
        self.prefix_seen: set[str | None] = set()

    def add(self, severity: Severity, code: str, message: str, line=None, component=None, unsupported=False):
        self.issues.append(
            Issue(severity=severity, code=code, message=message, line=line, component=component, unsupported=unsupported)
        )

    def local(self, node: Node) -> str:
        prefix, local = _split(node.tag)
        self.prefix_seen.add(prefix)
        return local


def parse_config(data: bytes | str, source: str = "<memory>") -> SlmConfig:
    raw = data.encode("utf-8") if isinstance(data, str) else data
    cfg = SlmConfig(source=source, sha256=hashlib.sha256(raw).hexdigest())
    ctx = _Ctx()

    try:
        doc = parse_xml(raw)
    except XmlSecurityError as exc:
        ctx.add(Severity.ERROR, exc.code, str(exc), exc.line)
        cfg.issues = ctx.issues
        return cfg
    except XmlSyntaxError as exc:
        ctx.add(Severity.ERROR, "XML_SYNTAX", str(exc), exc.line)
        cfg.issues = ctx.issues
        return cfg

    root = doc.root
    root_local = ctx.local(root)
    if root_local != "system":
        ctx.add(Severity.ERROR, "ROOT_NOT_SYSTEM", f"Root element is <{root.tag}>, expected <SLM:system>.", root.line)
        cfg.issues = ctx.issues
        return cfg

    for child in root.children:
        local = ctx.local(child)
        if local == "component":
            comp = _parse_component(child, ctx)
            if comp is None:
                continue
            if comp.name in cfg.components:
                ctx.add(Severity.ERROR, "DUPLICATE_COMPONENT", f"Component '{comp.name}' is defined more than once.",
                        child.line, comp.name)
                continue
            cfg.components[comp.name] = comp
        elif local == "module":
            mod = _parse_module(child, ctx)
            if mod is None:
                continue
            if mod.name in cfg.modules:
                ctx.add(Severity.ERROR, "DUPLICATE_MODULE", f"Module '{mod.name}' is defined more than once.", child.line)
                continue
            cfg.modules[mod.name] = mod
        else:
            _unsupported(child, local, ctx, None, "SLM:system")

    if not cfg.components:
        ctx.add(Severity.ERROR, "NO_COMPONENTS",
                "The configuration defines no SLM:component, so there is nothing for slm to launch.", root.line)
    _check_prefixes(ctx, cfg)
    _cross_validate(cfg, ctx)
    cfg.issues = ctx.issues
    return cfg


def _check_prefixes(ctx: _Ctx, cfg: SlmConfig) -> None:
    if None in ctx.prefix_seen:
        cfg.prefixed = False
        ctx.add(Severity.WARNING, "UNPREFIXED_ELEMENTS",
                "Some elements lack the 'SLM:' prefix. The SDP 8.0 documentation states that all element names "
                "start with 'SLM:'; whether slm accepts unprefixed names is not documented.")
    others = {p for p in ctx.prefix_seen if p not in (None, "SLM")}
    if others:
        ctx.add(Severity.WARNING, "NONSTANDARD_PREFIX",
                f"Unexpected element prefix(es) {sorted(others)}; the documented prefix is 'SLM:' (case-sensitive "
                "handling by slm is not documented).")


def _unsupported(node: Node, local: str, ctx: _Ctx, component: str | None, parent: str) -> None:
    hint = KNOWN_MISCONCEPTIONS.get(local)
    msg = f"<{node.tag}> is not a documented child of {parent} in SDP 8.0."
    if hint:
        msg += " " + hint
    ctx.add(Severity.WARNING, "UNSUPPORTED_ELEMENT", msg, node.line, component, unsupported=True)


def _int(value: str | None) -> int | None:
    if value is None:
        return None
    try:
        return int(value, 0)
    except ValueError:
        return None


def _parse_component(node: Node, ctx: _Ctx) -> Component | None:
    name = (node.attrs.get("name") or "").strip()
    if not name:
        ctx.add(Severity.ERROR, "COMPONENT_NO_NAME", "SLM:component without a name attribute.", node.line)
        return None
    comp = Component(name=name, line=node.line)
    seen: dict[str, int] = {}

    for child in node.children:
        local = ctx.local(child)
        text = child.text
        if local not in COMPONENT_CHILDREN:
            _unsupported(child, local, ctx, name, "SLM:component")
            continue
        seen[local] = seen.get(local, 0) + 1
        if local in SINGLE_VALUED and seen[local] > 1:
            ctx.add(Severity.WARNING, "REPEATED_ELEMENT",
                    f"<{child.tag}> appears more than once; only one is expected.", child.line, name)

        if local == "command":
            comp.command = text or None
            comp.launch = (child.attrs.get("launch") or "").split()
            for opt in comp.launch:
                if opt not in LAUNCH_OPTIONS:
                    ctx.add(Severity.WARNING, "UNKNOWN_LAUNCH_OPTION",
                            f"launch option '{opt}' is not documented (expected {sorted(LAUNCH_OPTIONS)}).",
                            child.line, name)
        elif local == "args":
            comp.args = text
            try:
                comp.args_list = shlex.split(text)
            except ValueError:
                comp.args_list = text.split()
                ctx.add(Severity.WARNING, "ARGS_QUOTING", "Unbalanced quotes in SLM:args.", child.line, name)
        elif local == "depend":
            raw_state = child.attrs.get("state")
            if raw_state is None:
                state = "unspecified"
                ctx.add(Severity.WARNING, "DEPEND_STATE_UNSPECIFIED",
                        f"Dependency on '{text}' has no state attribute. The SDP 8.0 docs do not state the default; "
                        "ChangeGuard predicts both session and stateless outcomes.", child.line, name)
            elif raw_state in DEPEND_STATES:
                state = raw_state
            else:
                state = "unspecified"
                ctx.add(Severity.ERROR, "DEPEND_STATE_INVALID",
                        f"Dependency state '{raw_state}' is invalid (expected session or stateless).", child.line, name)
            if not text:
                ctx.add(Severity.ERROR, "DEPEND_EMPTY", "Empty SLM:depend element.", child.line, name)
            elif any(d.target == text for d in comp.depends):
                prev = next(d for d in comp.depends if d.target == text)
                ctx.add(Severity.WARNING, "DUPLICATE_DEPEND",
                        f"'{name}' declares its dependency on '{text}' more than once "
                        f"(states: {prev.state}, {state}). How slm combines repeated depends is not documented; "
                        "ChangeGuard uses the strongest state (session > unspecified > stateless).",
                        child.line, name)
                comp.depends.append(Dependency(target=text, state=state, raw_state=raw_state, line=child.line))
            else:
                comp.depends.append(Dependency(target=text, state=state, raw_state=raw_state, line=child.line))
        elif local == "priority":
            m = PRIORITY_RE.match(text)
            if m:
                comp.priority = Priority(raw=text, value=int(m.group(1)),
                                         policy=POLICIES.get(m.group(2).lower(), "inherit"))
            else:
                comp.priority = Priority(raw=text)
                ctx.add(Severity.WARNING, "PRIORITY_FORMAT",
                        f"Priority '{text}' does not match '<number>[f|r|o]'.", child.line, name)
        elif local == "repair":
            backoff = child.attrs.get("backoff")
            comp.repair = Repair(mode=text or "default", backoff_s=_int(backoff))
            if (text or "default") not in REPAIR_MODES:
                ctx.add(Severity.ERROR, "REPAIR_INVALID",
                        f"Repair mode '{text}' is invalid (expected {sorted(REPAIR_MODES)}).", child.line, name)
            if backoff is not None and _int(backoff) is None:
                ctx.add(Severity.ERROR, "REPAIR_BACKOFF_INVALID", f"backoff='{backoff}' is not an integer.", child.line, name)
        elif local == "waitfor":
            wait = child.attrs.get("wait", "none")
            comp.waitfor = WaitFor(wait=wait, data=text or None, polltime=child.attrs.get("polltime"))
            if wait not in WAIT_MODES:
                ctx.add(Severity.ERROR, "WAITFOR_INVALID",
                        f"waitfor wait='{wait}' is invalid (expected {sorted(WAIT_MODES)}).", child.line, name)
            elif wait == "delay" and _int(text) is None:
                ctx.add(Severity.ERROR, "WAITFOR_DELAY_INVALID", "wait='delay' requires milliseconds.", child.line, name)
            elif wait == "pathname" and not text:
                ctx.add(Severity.ERROR, "WAITFOR_PATH_MISSING", "wait='pathname' requires a path.", child.line, name)
            pt = child.attrs.get("polltime")
            if pt is not None and not POLLTIME_RE.match(pt):
                ctx.add(Severity.WARNING, "WAITFOR_POLLTIME_FORMAT",
                        f"polltime='{pt}' should be 'poll_ms:timeout_ms'.", child.line, name)
            elif pt is not None and wait not in ("pathname", "exits"):
                ctx.add(Severity.INFO, "WAITFOR_POLLTIME_IGNORED",
                        f"polltime is documented for wait='pathname' and wait='exits' only, not wait='{wait}'.",
                        child.line, name)
        elif local == "stop":
            comp.stop = StopSpec(signal=text or None, stop=child.attrs.get("stop"), child=child.attrs.get("child"),
                                 timeout_ms=_int(child.attrs.get("timeout")))
            if child.attrs.get("stop") not in (None, "none", "signal"):
                ctx.add(Severity.WARNING, "STOP_MODE_UNKNOWN",
                        f"stop='{child.attrs['stop']}' is not documented (expected none or signal).", child.line, name)
            if child.attrs.get("child") not in (None, "true", "false"):
                ctx.add(Severity.WARNING, "STOP_CHILD_INVALID",
                        f"child='{child.attrs['child']}' should be true or false.", child.line, name)
            if child.attrs.get("timeout") is not None and comp.stop.timeout_ms is None:
                ctx.add(Severity.ERROR, "STOP_TIMEOUT_INVALID",
                        f"timeout='{child.attrs['timeout']}' is not a number of milliseconds.", child.line, name)
        elif local == "envvar":
            comp.envvars.append(text)
        elif local == "ability":
            comp.abilities.append(text)
        elif local == "runmask":
            comp.runmask = text
            if _int(text) is None:
                ctx.add(Severity.ERROR, "RUNMASK_INVALID", f"runmask '{text}' is not an integer.", child.line, name)
        else:
            setattr(comp, local, text or None)

    if not comp.command:
        ctx.add(Severity.ERROR, "COMMAND_MISSING",
                f"Component '{name}' has no SLM:command (the only mandatory element).", node.line, name)
    if "session" in comp.launch and not comp.tty:
        ctx.add(Severity.ERROR, "SESSION_WITHOUT_TTY",
                "launch='session' requires an SLM:tty element.", node.line, name)
    if comp.is_builtin and comp.command and comp.command not in BUILTINS:
        ctx.add(Severity.ERROR, "UNKNOWN_BUILTIN",
                f"Builtin '{comp.command}' is not one of the documented built-ins.", node.line, name)
    if "critical" in comp.launch:
        ctx.add(Severity.INFO, "CRITICAL_COMPONENT",
                "launch='critical': if this process dies the system crashes (POSIX_SPAWN_CRITICAL).", node.line, name)
    return comp


def _parse_module(node: Node, ctx: _Ctx) -> Module | None:
    name = (node.attrs.get("name") or "").strip()
    if not name:
        ctx.add(Severity.ERROR, "MODULE_NO_NAME", "SLM:module without a name attribute.", node.line)
        return None
    mod = Module(name=name, line=node.line)
    for child in node.children:
        local = ctx.local(child)
        if local == "member":
            if child.text:
                mod.members.append(child.text)
        elif local == "depend":
            ctx.add(Severity.ERROR, "MODULE_DEPEND",
                    "Modules cannot contain SLM:depend elements (SDP 8.0 slm reference).", child.line)
        else:
            _unsupported(child, local, ctx, None, "SLM:module")
    return mod


def _cross_validate(cfg: SlmConfig, ctx: _Ctx) -> None:
    names = set(cfg.components)
    for comp in cfg.components.values():
        for dep in comp.depends:
            if dep.target == comp.name:
                ctx.add(Severity.ERROR, "SELF_DEPENDENCY", f"'{comp.name}' depends on itself.", dep.line, comp.name)
            elif dep.target not in names:
                if dep.target in cfg.modules:
                    ctx.add(Severity.WARNING, "DEPEND_ON_MODULE",
                            f"'{comp.name}' depends on module '{dep.target}'; the docs define depend targets as "
                            "components, so this is not modelled.", dep.line, comp.name, unsupported=True)
                else:
                    ctx.add(Severity.ERROR, "MISSING_DEPENDENCY",
                            f"'{comp.name}' depends on '{dep.target}', which is not defined.", dep.line, comp.name)
    for mod in cfg.modules.values():
        resolved: list[str] = []
        for pattern in mod.members:
            hits = [n for n in cfg.components if fnmatch.fnmatchcase(n, pattern)]
            if not hits:
                ctx.add(Severity.WARNING, "MODULE_MEMBER_UNMATCHED",
                        f"Module '{mod.name}' member '{pattern}' matches no component.", mod.line)
            resolved.extend(h for h in hits if h not in resolved)
        mod.resolved_members = resolved

    from ..graph import find_cycles  # local import to avoid a cycle at import time

    for cycle in find_cycles(cfg):
        path = " → ".join(cycle + [cycle[0]])
        ctx.add(Severity.ERROR, "CIRCULAR_DEPENDENCY",
                f"Circular dependency: {path}. SLM reports circular dependencies as an error.", None, cycle[0])
