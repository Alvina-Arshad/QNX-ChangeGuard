"""Official sources and the documented facts ChangeGuard relies on.

Statements are short paraphrases of the QNX SDP 8.0 documentation (read on
2026-12-11). Every explanation, report and UI claim cites these ids, so a reader
can check the original page.
"""

from __future__ import annotations

from pydantic import BaseModel

SOURCES: dict[str, dict[str, str]] = {
    "slm": {
        "title": "slm: System Launch and Monitor (QNX SDP 8.0 Utilities Reference)",
        "url": "https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slm.html",
    },
    "slmctl": {
        "title": "slmctl: SLM control (QNX SDP 8.0 Utilities Reference)",
        "url": "https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slmctl.html",
    },
    "name_attach": {
        "title": "name_attach() (QNX SDP 8.0 C Library Reference)",
        "url": "https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_attach.html",
    },
    "qsti_qemu": {
        "title": "QNX Everywhere: QSTI for QEMU, getting started",
        "url": "https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/getting_started.html",
    },
    "toolkit": {
        "title": "QNX Toolkit for VS Code: quickstart",
        "url": "https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxtoolkit.user_guide/topic/quickstart_guide.html",
    },
}


class DocFact(BaseModel):
    id: str
    statement: str
    source: str

    @property
    def url(self) -> str:
        return SOURCES[self.source]["url"]


FACTS: dict[str, DocFact] = {f.id: f for f in [
    DocFact(id="F-SESSION", source="slm",
            statement="state=\"session\": if a component must be stopped or restarted, SLM first stops the "
                      "components that depend on it."),
    DocFact(id="F-STATELESS", source="slm",
            statement="state=\"stateless\": if a component must be stopped or restarted, components that depend "
                      "on it are unaffected."),
    DocFact(id="F-START-ORDER", source="slm",
            statement="SLM does not start a component until all its prerequisites are running and any waitfor "
                      "conditions are met."),
    DocFact(id="F-CYCLE", source="slm", statement="Circular dependencies cause an SLM error."),
    DocFact(id="F-PREFIX", source="slm",
            statement="The root element is system and all element names start with 'SLM:'."),
    DocFact(id="F-COMMAND", source="slm", statement="SLM:command is the only mandatory element of a component."),
    DocFact(id="F-REPAIR", source="slm",
            statement="SLM:repair selects default, none, stop (stop dependents) or restart; backoff= delays "
                      "restarts, increasing by that amount per failed attempt."),
    DocFact(id="F-WAITFOR", source="slm",
            statement="SLM:waitfor wait= none|delay|pathname|exits|blocks controls when a component counts as "
                      "ready; delay and polltime are in milliseconds."),
    DocFact(id="F-PRIORITY", source="slm",
            statement="SLM:priority takes a number with an optional policy letter: f (FIFO), r (round-robin), "
                      "o (other)."),
    DocFact(id="F-ENTITY", source="slm",
            statement="Configuration files can be reused with <!ENTITY name SYSTEM 'file'> declarations."),
    DocFact(id="F-RESTART-SEQ", source="slmctl",
            statement="restart stops the component's dependents, stops the component, starts it, then starts "
                      "the dependents that can be started."),
    DocFact(id="F-S-FLAG", source="slmctl",
            statement="-s: ignore any stateless dependencies when stopping components (stop and restart)."),
    DocFact(id="F-ROOT", source="slmctl", statement="Only the superuser (UID 0) can run slmctl commands."),
    DocFact(id="F-N-PATH", source="slmctl",
            statement="-n subsystem_path selects the access point; it should match slm -n (default /dev/slm)."),
    DocFact(id="F-VERBOSE", source="slmctl",
            statement="Query commands print one component per line; with -v they print the command, "
                      "ACTIVE/INACTIVE, the state and optionally the PID."),
    DocFact(id="F-NAME-ATTACH", source="name_attach",
            statement="name_attach() registers a name under /dev/name/local/ that clients open with name_open()."),
]}


def fact(fid: str) -> dict:
    f = FACTS[fid]
    return {"id": f.id, "statement": f.statement, "source": f.source, "title": SOURCES[f.source]["title"],
            "url": f.url}


def all_references() -> dict:
    return {"sources": SOURCES, "facts": [fact(fid) for fid in FACTS]}
