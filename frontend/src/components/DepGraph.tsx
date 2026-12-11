import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Panel, Position, ReactFlow,
  type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minimize2, Server } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { GraphPayload, ImpactPrediction, Outcome } from "../api/types";
import { basename } from "../lib/format";
import { useTheme, useThemeColors } from "../theme/theme";
import { cx } from "./ui";

type CgNodeData = {
  label: string;
  command: string | null;
  priority: string | null;
  missing: boolean;
  oneShot: boolean;
  builtin: boolean;
  outcome?: Outcome;
  selected: boolean;
  dimmed: boolean;
  changed?: boolean;
  dependents: number;
};
type CgNode = Node<CgNodeData, "cg">;

const OUTCOME_STYLE: Record<Outcome, string> = {
  target: "border-accent-mark bg-surface ring-4 ring-accent-mark/15",
  certain: "border-bad bg-surface ring-4 ring-bad/12",
  possible: "border-warn border-dashed bg-surface ring-4 ring-warn/12",
  unaffected: "border-line-strong bg-surface",
};
const OUTCOME_CHIP: Record<Outcome, [string, string]> = {
  target: ["bg-accent/12 text-accent", "restarted"],
  certain: ["bg-bad/12 text-bad", "will stop"],
  possible: ["bg-warn/15 text-warn", "may stop"],
  unaffected: ["bg-muted text-fg-muted", "keeps running"],
};

function CgNodeView({ data }: NodeProps<CgNode>) {
  const o = data.outcome;
  return (
    <div
      className={cx(
        "w-[188px] rounded-xl border px-3 py-2.5 text-left shadow-card transition-all duration-300",
        data.missing ? "border-dashed border-bad/60 bg-surface" : o ? OUTCOME_STYLE[o] : "border-line-strong bg-surface",
        data.selected && !o && "border-accent-mark ring-4 ring-accent-mark/15",
        data.dimmed && "opacity-35",
      )}
    >
      <Handle type="source" position={Position.Top} className="!size-2 !border-2 !border-surface !bg-fg-subtle" />
      <div className="flex items-center gap-2">
        <span className={cx("grid size-6 shrink-0 place-items-center rounded-md",
          o === "certain" ? "bg-bad/12 text-bad" : o === "possible" ? "bg-warn/15 text-warn" : o === "target" || data.selected ? "bg-accent/12 text-accent" : "bg-muted text-fg-muted")}>
          <Server className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-semibold text-fg">{data.label}</span>
        {data.changed && <span title="Changed in the updated configuration" className="size-2 shrink-0 rounded-full bg-warn" />}
      </div>
      <div className="mt-1 truncate pl-8 font-mono text-[10.5px] text-fg-muted">
        {data.missing ? "referenced, not defined" : basename(data.command) || "—"}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1 pl-8">
        {o && <span className={cx("rounded px-1.5 text-[10px] font-semibold leading-4", OUTCOME_CHIP[o][0])}>{OUTCOME_CHIP[o][1]}</span>}
        {data.priority && <Tag>prio {data.priority}</Tag>}
        {data.oneShot && <Tag>one-shot</Tag>}
        {data.builtin && <Tag>builtin</Tag>}
        {!o && <Tag>{data.dependents} dependent{data.dependents === 1 ? "" : "s"}</Tag>}
      </div>
      <Handle type="target" position={Position.Bottom} className="!size-2 !border-2 !border-surface !bg-fg-subtle" />
    </div>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="rounded border border-line bg-sunken px-1 text-[10px] leading-4 text-fg-muted">{children}</span>;
}

const nodeTypes = { cg: CgNodeView };

export const EDGE_DASH: Record<string, string | undefined> = { session: undefined, stateless: "6 4", unspecified: "2 4" };
const EDGE_VAR: Record<string, string> = { session: "--edge-session", stateless: "--edge-stateless", unspecified: "--edge-unspecified" };
const COLOR_VARS = ["--edge-session", "--edge-stateless", "--edge-unspecified", "--cg-path", "--grid-dot", "--cg-bad", "--cg-warn", "--cg-accent-mark", "--cg-muted-strong", "--cg-canvas"] as const;
type ColorVar = (typeof COLOR_VARS)[number];

/** Edge colour for a dependency state in the current theme (for legends and inline text). */
export function useEdgeColors(): Record<string, string> {
  const c = useThemeColors(COLOR_VARS);
  return { session: c["--edge-session"], stateless: c["--edge-stateless"], unspecified: c["--edge-unspecified"] };
}

export interface DepGraphProps {
  graph: GraphPayload;
  impact?: ImpactPrediction;
  selected?: string;
  onSelect?: (id: string | undefined) => void;
  changed?: Set<string>;
  height?: number | string;
  showLabels?: boolean;
  minimap?: boolean;
  /** Optional overlay rendered in the canvas's top-left corner. */
  overlay?: ReactNode;
}

export function DepGraph({ graph, impact, selected, onSelect, changed, height = 520, showLabels = true, minimap = true, overlay }: DepGraphProps) {
  const { resolved } = useTheme();
  const col = useThemeColors(COLOR_VARS);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const { nodes, edges } = useMemo(() => {
    const outcome = new Map(impact?.components.map((c) => [c.name, c.outcome]) ?? []);
    const pathEdges = new Set<string>();
    impact?.components.forEach((c) => c.path.forEach((e) => pathEdges.add(`${e.dependent}->${e.prerequisite}`)));
    const related = new Set<string>();
    if (selected && !impact) {
      related.add(selected);
      graph.edges.forEach((e) => {
        if (e.source === selected) related.add(e.target);
        if (e.target === selected) related.add(e.source);
      });
    }

    // Layout: prerequisites at the top (start layer 0), dependents below. Edges leave a dependent at its top
    // and arrive at the bottom of its prerequisite. Odd layers are shifted sideways so that a dependency that
    // skips a layer does not run straight through the nodes in between.
    const layered = new Map<number, string[]>();
    const unplaced: string[] = [];
    graph.nodes.forEach((n) => {
      if (n.layer === null) unplaced.push(n.id);
      else layered.set(n.layer, [...(layered.get(n.layer) ?? []), n.id]);
    });
    const pos = new Map<string, { x: number; y: number }>();
    const maxLayer = Math.max(-1, ...layered.keys());
    const COL = 230, ROW = 128, STAGGER = 150;
    layered.forEach((ids, layer) =>
      ids.forEach((id, i) => pos.set(id, { x: (i - (ids.length - 1) / 2) * COL + (layer % 2) * STAGGER, y: layer * ROW })));
    unplaced.forEach((id, i) => pos.set(id, { x: (i % 3) * COL + 40 * Math.floor(i / 3), y: (maxLayer + 1 + Math.floor(i / 3)) * ROW }));

    const nodes: CgNode[] = graph.nodes.map((n) => ({
      id: n.id,
      type: "cg",
      position: pos.get(n.id)!,
      data: {
        label: n.id, command: n.command, priority: n.priority, missing: n.missing, oneShot: n.one_shot, builtin: n.builtin,
        outcome: outcome.get(n.id), selected: n.id === selected, dependents: n.dependents.length,
        dimmed: impact ? outcome.get(n.id) === "unaffected" : related.size > 0 && !related.has(n.id),
        changed: changed?.has(n.id),
      },
    }));
    const edges: Edge[] = graph.edges.map((e) => {
      const stroke = col[(EDGE_VAR[e.state] ?? "--edge-unspecified") as ColorVar];
      const onPath = pathEdges.has(e.id);
      const touches = !impact && selected && (e.source === selected || e.target === selected);
      const faded = (impact && !onPath) || (!impact && selected && !touches);
      const c = onPath ? col["--cg-path"] : stroke;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: showLabels ? (e.state === "unspecified" ? "no state" : e.state) : undefined,
        animated: onPath,
        style: { stroke: c, strokeWidth: onPath || touches ? 2.5 : 1.6, strokeDasharray: onPath ? undefined : EDGE_DASH[e.state], opacity: faded ? 0.22 : 1 },
        markerEnd: { type: MarkerType.ArrowClosed, color: c, width: 16, height: 16 },
        ariaLabel: e.explanation,
      };
    });
    return { nodes, edges };
  }, [graph, impact, selected, changed, showLabels, col]);

  return (
    <div className={cx("overflow-hidden border border-line bg-canvas", full ? "fixed inset-3 z-50 rounded-2xl shadow-pop" : "relative rounded-xl")}
      style={full ? undefined : { height }}>
      <ReactFlow
        key={full ? "full" : "inline"}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.26, maxZoom: 1.1 }}
        minZoom={0.3}
        maxZoom={2}
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        onNodeClick={(_, n) => onSelect?.(n.id === selected ? undefined : n.id)}
        onPaneClick={() => onSelect?.(undefined)}
        forceColorMode={resolved === "dark" ? "dark" : "light"}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color={col["--grid-dot"]} />
        <Controls showInteractive={false} position="bottom-left" />
        {minimap && (full || graph.nodes.length > 8) && (
          <MiniMap pannable zoomable position="bottom-right" maskColor={`color-mix(in srgb, ${col["--cg-canvas"]} 70%, transparent)`}
            nodeBorderRadius={6}
            nodeColor={(n) => {
              const o = (n.data as CgNodeData).outcome;
              return o === "certain" ? col["--cg-bad"] : o === "possible" ? col["--cg-warn"] : o === "target" ? col["--cg-accent-mark"] : col["--cg-muted-strong"];
            }} />
        )}
        {overlay && <Panel position="top-left">{overlay}</Panel>}
        <Panel position="top-right">
          <button onClick={() => setFull((f) => !f)} aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen (Esc)" : "Full screen"}
            className="grid size-8 place-items-center rounded-lg border border-line bg-surface text-fg-2 shadow-card hover:bg-muted">
            {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
        </Panel>
      </ReactFlow>
    </div>
  );
}

export function GraphLegend({ impact }: { impact?: boolean }) {
  const c = useEdgeColors();
  const items: [string, string, string | undefined][] = [
    ["session: a restart propagates", c.session, EDGE_DASH.session],
    ["stateless: documented as unaffected", c.stateless, EDGE_DASH.stateless],
    ["no state attribute", c.unspecified, EDGE_DASH.unspecified],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-fg-muted">
      {items.map(([label, stroke, dash]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <svg width="26" height="6" aria-hidden><line x1="0" y1="3" x2="26" y2="3" stroke={stroke} strokeWidth="2" strokeDasharray={dash} /></svg>
          {label}
        </span>
      ))}
      <span className="text-fg-subtle">Arrows point from a service up to what it depends on</span>
      {impact && (
        <>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm border-2 border-bad" />will stop</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm border-2 border-dashed border-warn" />may stop</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 rounded bg-path" />propagation path</span>
        </>
      )}
    </div>
  );
}
