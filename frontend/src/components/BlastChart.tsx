import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { BlastRadius } from "../api/types";
import { useThemeColors } from "../theme/theme";
import { Segmented, Table, Td } from "./ui";

// Series colours come from --chart-baseline / --chart-updated, validated per theme with the dataviz palette
// validator (light surface #ffffff, dark surface #182235): all checks pass.
const VARS = ["--chart-baseline", "--chart-updated", "--cg-surface", "--cg-line", "--cg-fg-muted", "--cg-fg-2"] as const;

interface Row { name: string; bc: number; bp: number; uc: number; up: number; bNA: boolean; uNA: boolean }

function TooltipBody({ active, payload, colors }: { active?: boolean; payload?: { payload: Row }[]; colors: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2.5 text-xs shadow-pop">
      <div className="mb-1.5 font-mono font-semibold text-fg">restart {r.name}</div>
      <div className="grid grid-cols-[auto_auto_auto] gap-x-4 gap-y-1 text-fg-2">
        <span /> <span className="text-fg-muted">will go down</span> <span className="text-fg-muted">may go down</span>
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm" style={{ background: colors["--chart-baseline"] }} />Baseline</span>
        <span className="tabular-nums">{r.bNA ? "n/a" : r.bc}</span><span className="tabular-nums">{r.bNA ? "n/a" : r.bp}</span>
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm" style={{ background: colors["--chart-updated"] }} />Updated</span>
        <span className="tabular-nums">{r.uNA ? "n/a" : r.uc}</span><span className="tabular-nums">{r.uNA ? "n/a" : r.up}</span>
      </div>
    </div>
  );
}

/** Restart blast radius per component: baseline vs updated, certain (solid) stacked with possible (light). */
/** With `fill`, the chart takes the height of its (height-constrained) parent; it never gets shorter than its rows need. */
export function BlastChart({ data, fill, view: viewProp }: { data: BlastRadius[]; fill?: boolean; view?: ChartView }) {
  const [own, setView] = useState<ChartView>("chart");
  const view = viewProp ?? own;
  const c = useThemeColors(VARS);
  const rows: Row[] = data
    .map((r) => ({
      name: r.target, bc: r.baseline_certain ?? 0, bp: r.baseline_possible ?? 0, uc: r.updated_certain ?? 0,
      up: r.updated_possible ?? 0, bNA: r.baseline_certain === null, uNA: r.updated_certain === null,
    }))
    .sort((x, y) => y.uc + y.up - (x.uc + x.up) || y.uc - x.uc || x.name.localeCompare(y.name));
  const max = Math.max(1, ...rows.map((r) => Math.max(r.bc + r.bp, r.uc + r.up)));
  // In fill mode the bars compress to the space available, down to a readable minimum per row.
  const minH = fill ? Math.max(110, rows.length * 19 + 24) : Math.max(120, rows.length * 25 + 26);
  const height = fill ? undefined : Math.max(240, rows.length * 48 + 36);
  // Fit the longest service name (mono 12px ≈ 7.3px per character), within reason.
  const yWidth = Math.min(180, Math.max(72, 14 + 7.3 * Math.max(0, ...rows.map((r) => r.name.length))));
  const bar = { stroke: c["--cg-surface"], strokeWidth: 2, maxBarSize: 14, isAnimationActive: true, animationDuration: 500 };
  return (
    <div className={fill ? "flex h-full min-h-0 flex-col" : undefined}>
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-fg-2">
          <Swatch color={c["--chart-baseline"]} label="Baseline" />
          <Swatch color={c["--chart-updated"]} label="Updated" />
          <span className="inline-flex items-center gap-1.5 text-fg-muted">
            <i className="h-2.5 w-4 rounded-sm bg-fg-muted" /> will go down
            <i className="ml-2 h-2.5 w-4 rounded-sm bg-fg-muted/35" /> may go down (docs unclear)
          </span>
        </div>
        {viewProp === undefined && <ChartViewToggle value={view} onChange={setView} />}
      </div>
      {view === "chart" ? (
        <div className={fill ? "min-h-0 flex-1" : undefined} style={{ height, minHeight: minH }} role="img" aria-label="Services stopped by restarting each component, baseline versus updated. Switch to the table view for the values.">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" barGap={2} barCategoryGap="24%" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid horizontal={false} stroke={c["--cg-line"]} />
              <XAxis type="number" allowDecimals={false} domain={[0, max]} tick={{ fill: c["--cg-fg-muted"], fontSize: 11 }} axisLine={false} tickLine={false} height={22} />
              <YAxis type="category" dataKey="name" interval={0} width={yWidth} tick={{ fill: c["--cg-fg-2"], fontSize: 12, fontFamily: "var(--font-mono)" }} axisLine={false} tickLine={false} />
              <Tooltip content={<TooltipBody colors={c} />} cursor={{ fill: c["--cg-line"], fillOpacity: 0.35 }} />
              <Bar dataKey="bc" stackId="b" fill={c["--chart-baseline"]} {...bar} />
              <Bar dataKey="bp" stackId="b" fill={c["--chart-baseline"]} fillOpacity={0.32} radius={[0, 4, 4, 0]} {...bar} />
              <Bar dataKey="uc" stackId="u" fill={c["--chart-updated"]} {...bar} />
              <Bar dataKey="up" stackId="u" fill={c["--chart-updated"]} fillOpacity={0.32} radius={[0, 4, 4, 0]} {...bar} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : null}
      {view === "chart" && <div className="mt-1 shrink-0 pl-[var(--y-w)] text-center text-[12px] text-fg-muted" style={{ ["--y-w" as string]: `${yWidth}px` }}>Number of other services stopped</div>}
      {view === "table" && (
        <Table head={["Restart target", "Baseline: will / may", "Updated: will / may", "Change"]} dense>
          {rows.map((r) => {
            const d = r.uNA || r.bNA ? null : r.uc - r.bc;
            return (
              <tr key={r.name}>
                <Td mono>{r.name}</Td>
                <Td className="tabular-nums">{r.bNA ? "not defined" : `${r.bc} / ${r.bp}`}</Td>
                <Td className="tabular-nums">{r.uNA ? "not defined" : `${r.uc} / ${r.up}`}</Td>
                <Td className="tabular-nums">{d === null ? "n/a" : d > 0 ? `+${d} certain` : d < 0 ? `${d} certain` : "no change"}</Td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}

export type ChartView = "chart" | "table";
export function ChartViewToggle({ value, onChange }: { value: ChartView; onChange: (v: ChartView) => void }) {
  return <Segmented ariaLabel="Chart or table" value={value} onChange={onChange} options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />;
}

function Swatch({ color, label }: { color: string; label: string }) {
  return <span className="inline-flex items-center gap-1.5 font-medium"><i className="size-2.5 rounded-sm" style={{ background: color }} />{label}</span>;
}
