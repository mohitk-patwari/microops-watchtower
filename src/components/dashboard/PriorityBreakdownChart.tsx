"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import { PriorityBreakdown } from "@/types/metrics";

/**
 * Priority Band is a severity state (see CONTEXT.md), so it wears status
 * colors, not the app's categorical palette — and per the dataviz status
 * rule, color never carries meaning alone. The x-axis tick already labels
 * each bar ("High"/"Medium"/"Low"), and every bar gets a direct value
 * label, so identity never rides on the fill alone.
 *
 * Colors are Tailwind's red-600/yellow-600/green-600 (yellow-500 failed the
 * dataviz skill's lightness-band and contrast checks when validated), kept
 * consistent with IncidentCard's badge colors.
 */
const BAND_COLOR: Record<keyof PriorityBreakdown, string> = {
  high: "#dc2626",
  medium: "#ca8a04",
  low: "#16a34a",
};

const BAND_ORDER = ["high", "medium", "low"] as const;

interface Props {
  data: PriorityBreakdown;
}

export default function PriorityBreakdownChart({ data }: Props) {
  const chartData = BAND_ORDER.map((band) => ({
    band: band.charAt(0).toUpperCase() + band.slice(1),
    count: data[band],
    key: band,
  }));

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={chartData} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e5e7eb" />
        <XAxis
          dataKey="band"
          tickLine={false}
          axisLine={{ stroke: "#d1d5db" }}
          tick={{ fill: "#6b7280", fontSize: 12 }}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          width={28}
          tick={{ fill: "#6b7280", fontSize: 12 }}
        />
        <Tooltip
          cursor={{ fill: "rgba(0,0,0,0.03)" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const point = payload[0];
            return (
              <div className="bg-white border border-gray-200 rounded-md shadow-sm px-3 py-2 text-sm">
                <div className="font-semibold text-gray-900">
                  {point.value} active incidents
                </div>
                <div className="text-gray-500">{point.payload.band} priority</div>
              </div>
            );
          }}
        />
        <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={24}>
          {chartData.map((entry) => (
            <Cell key={entry.key} fill={BAND_COLOR[entry.key]} />
          ))}
          <LabelList dataKey="count" position="top" fill="#374151" fontSize={12} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
