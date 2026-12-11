"""Hardened, line-aware XML tree builder for QNX SLM configuration files.

Why not xml.etree / defusedxml.ElementTree?
QNX SLM files use the ``SLM:`` element prefix *without* declaring an XML
namespace (see the SDP 8.0 ``slm`` utility reference).  Namespace-aware parsers
reject such documents with "unbound prefix".  We therefore drive expat directly
with namespace processing disabled and apply the same protections defusedxml
applies (no entity declarations, no external entities, no external DTDs), plus
size and depth limits.  Line numbers are preserved for diagnostics.

Nothing in this module ever executes, opens or fetches anything referenced by
the document.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from xml.parsers import expat

from defusedxml import DTDForbidden, EntitiesForbidden, ExternalReferenceForbidden

MAX_BYTES = 2 * 1024 * 1024
MAX_DEPTH = 32


class XmlSecurityError(ValueError):
    """Document uses a construct we refuse to process (entities, external refs, limits)."""

    def __init__(self, code: str, message: str, line: int | None = None):
        super().__init__(message)
        self.code = code
        self.line = line


class XmlSyntaxError(ValueError):
    def __init__(self, message: str, line: int | None = None, column: int | None = None):
        super().__init__(message)
        self.line = line
        self.column = column


@dataclass
class Node:
    tag: str
    attrs: dict[str, str]
    line: int
    children: list["Node"] = field(default_factory=list)
    text_parts: list[str] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "".join(self.text_parts).strip()


@dataclass
class ParsedDocument:
    root: Node
    doctype: str | None
    has_internal_subset: bool


def parse_xml(data: bytes | str) -> ParsedDocument:
    if isinstance(data, str):
        data = data.encode("utf-8")
    if len(data) > MAX_BYTES:
        raise XmlSecurityError("XML_TOO_LARGE", f"Document exceeds {MAX_BYTES} bytes")

    parser = expat.ParserCreate()  # namespace processing OFF on purpose
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)

    stack: list[Node] = []
    result: dict[str, object] = {"root": None, "doctype": None, "internal": False}

    def start(tag, attrs):
        if len(stack) >= MAX_DEPTH:
            raise XmlSecurityError("XML_TOO_DEEP", f"Nesting deeper than {MAX_DEPTH}", parser.CurrentLineNumber)
        node = Node(tag=tag, attrs=dict(attrs), line=parser.CurrentLineNumber)
        if stack:
            stack[-1].children.append(node)
        elif result["root"] is None:
            result["root"] = node
        stack.append(node)

    def end(_tag):
        stack.pop()

    def chars(text):
        if stack:
            stack[-1].text_parts.append(text)

    def doctype(name, sysid, pubid, has_internal_subset):
        result["doctype"] = name
        result["internal"] = bool(has_internal_subset)
        if sysid or pubid:
            raise ExternalReferenceForbidden(name, None, sysid, pubid)

    def entity_decl(name, is_parameter_entity, value, base, sysid, pubid, notation_name):
        raise EntitiesForbidden(name, value, base, sysid, pubid, notation_name)

    def unparsed_entity_decl(name, base, sysid, pubid, notation_name):
        raise EntitiesForbidden(name, None, base, sysid, pubid, notation_name)

    def external_entity_ref(context, base, sysid, pubid):
        raise ExternalReferenceForbidden(context, base, sysid, pubid)

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = chars
    parser.StartDoctypeDeclHandler = doctype
    parser.EntityDeclHandler = entity_decl
    parser.UnparsedEntityDeclHandler = unparsed_entity_decl
    parser.ExternalEntityRefHandler = external_entity_ref

    try:
        parser.Parse(data, True)
    except EntitiesForbidden as exc:
        raise XmlSecurityError(
            "XML_ENTITY_FORBIDDEN",
            f"Entity declaration '{exc.name}' refused. SLM supports file inclusion via "
            "<!ENTITY name SYSTEM 'file'>, but ChangeGuard never expands entities. "
            "Flatten the configuration before analysis.",
            parser.CurrentLineNumber,
        ) from None
    except ExternalReferenceForbidden:
        raise XmlSecurityError(
            "XML_EXTERNAL_REFERENCE_FORBIDDEN",
            "External DTD or entity reference refused.",
            parser.CurrentLineNumber,
        ) from None
    except DTDForbidden:  # pragma: no cover - not raised by our handlers, kept for completeness
        raise XmlSecurityError("XML_DTD_FORBIDDEN", "DTD refused.", parser.CurrentLineNumber) from None
    except expat.ExpatError as exc:
        msg = expat.ErrorString(exc.code)
        if "undefined entity" in msg:
            raise XmlSecurityError(
                "XML_ENTITY_FORBIDDEN",
                "Reference to an undefined entity (entity expansion is not supported).",
                exc.lineno,
            ) from None
        raise XmlSyntaxError(f"Malformed XML: {msg}", exc.lineno, exc.offset) from None

    if result["root"] is None:
        raise XmlSyntaxError("Document has no root element")
    return ParsedDocument(root=result["root"], doctype=result["doctype"], has_internal_subset=result["internal"])
