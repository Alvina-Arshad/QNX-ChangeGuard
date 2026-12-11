"""Dependency graph of an SLM configuration (NetworkX).

Edge direction: ``dependent -> prerequisite`` (the component that declares
``<SLM:depend>`` points at the component it depends on). Each edge carries the
documented dependency ``state`` (session / stateless / unspecified).
"""

from __future__ import annotations

import networkx as nx

from .slm.model import SlmConfig

MAX_CYCLES = 20
# When a component repeats a depend on the same target, keep the strongest state.
_STRENGTH = {"stateless": 0, "unspecified": 1, "session": 2}


def build_graph(cfg: SlmConfig) -> nx.DiGraph:
    g = nx.DiGraph()
    for comp in cfg.components.values():
        g.add_node(comp.name, missing=False)
    for comp in cfg.components.values():
        for dep in comp.depends:
            if dep.target == comp.name:
                continue
            if dep.target not in g:
                g.add_node(dep.target, missing=True)
            if g.has_edge(comp.name, dep.target):
                old = g.edges[comp.name, dep.target]["state"]
                if _STRENGTH.get(old, 1) >= _STRENGTH.get(dep.state, 1):
                    continue
            g.add_edge(comp.name, dep.target, state=dep.state)
    return g


def find_cycles(cfg: SlmConfig) -> list[list[str]]:
    g = build_graph(cfg)
    g.remove_nodes_from([n for n, d in g.nodes(data=True) if d.get("missing")])
    cycles: list[list[str]] = []
    for cyc in nx.simple_cycles(g):
        # canonical rotation so output is deterministic
        i = cyc.index(min(cyc))
        cycles.append(cyc[i:] + cyc[:i])
        if len(cycles) >= MAX_CYCLES:
            break
    return sorted(cycles)


def start_layers(cfg: SlmConfig) -> list[list[str]] | None:
    """Prerequisites-first start layers, or None when the graph has a cycle."""
    g = build_graph(cfg)
    g.remove_nodes_from([n for n, d in g.nodes(data=True) if d.get("missing")])
    if not nx.is_directed_acyclic_graph(g):
        return None
    return [sorted(layer) for layer in nx.topological_generations(g.reverse(copy=False))]


def graph_payload(cfg: SlmConfig) -> dict:
    """Serializable nodes/edges for the UI, with documented edge semantics."""
    g = build_graph(cfg)
    layers = start_layers(cfg)
    layer_of = {n: i for i, layer in enumerate(layers or []) for n in layer}
    modules_of: dict[str, list[str]] = {}
    for mod in cfg.modules.values():
        for m in mod.resolved_members:
            modules_of.setdefault(m, []).append(mod.name)
    nodes = []
    for name, data in g.nodes(data=True):
        comp = cfg.components.get(name)
        nodes.append({
            "id": name,
            "missing": data.get("missing", False),
            "layer": layer_of.get(name),
            "command": comp.command if comp else None,
            "args": comp.args if comp else None,
            "launch": comp.launch if comp else [],
            "priority": comp.priority.raw if comp and comp.priority else None,
            "repair": comp.repair.mode if comp and comp.repair else None,
            "waitfor": comp.waitfor.model_dump() if comp and comp.waitfor else None,
            "one_shot": comp.is_one_shot if comp else False,
            "builtin": comp.is_builtin if comp else False,
            "modules": modules_of.get(name, []),
            "dependents": sorted(g.predecessors(name)),
            "prerequisites": sorted(g.successors(name)),
            "line": comp.line if comp else None,
        })
    edges = []
    for src, dst, data in g.edges(data=True):
        state = data["state"]
        edges.append({
            "id": f"{src}->{dst}",
            "source": src,
            "target": dst,
            "state": state,
            "explanation": _edge_text(src, dst, state),
        })
    return {"nodes": nodes, "edges": edges, "cycles": find_cycles(cfg), "acyclic": layers is not None}


def _edge_text(dependent: str, prereq: str, state: str) -> str:
    base = f"{dependent} depends on {prereq}: slm starts {dependent} only after {prereq} is running."
    if state == "session":
        return base + f" Session dependency: if {prereq} is stopped or restarted, slm first stops {dependent}."
    if state == "stateless":
        return base + f" Stateless dependency: {dependent} is documented as unaffected when {prereq} stops or restarts."
    return base + " State not specified: the SDP 8.0 docs do not state the default, so both outcomes are considered."
