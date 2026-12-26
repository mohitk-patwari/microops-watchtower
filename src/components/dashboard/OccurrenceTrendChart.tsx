"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { HourlyTrendPoint } from "@/types/metrics";

// Single series (Occurrence Volume, see CONTEXT.md) — one hue, no legend
// needed. Blue-600 matches this app's existing action color (buttons, links).
const SERIES_COLOR = "#2563eb";

interface Props {
  data: HourlyTrendPoint[];
}

export default function OccurrenceTrendChart({ data }: Props) {
  const chartData = data.map((point) => ({
    ...point,
    // Bucketing happens in UTC server-side; this is display-only formatting
    // in the viewer's local time, per CONTEXT.md's Occurrence Volume note.
    label: new Date(point.hour).toLocaleTimeString(undefined, { hour: "numeric" }),
  }));

  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={chartData} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e5e7eb" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={{ stroke: "#d1d5db" }}
          tick={{ fill: "#6b7280", fontSize: 11 }}
          interval={2}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          width={28}
          tick={{ fill: "#6b7280", fontSize: 12 }}
        />
        <Tooltip
          cursor={{ stroke: "#d1d5db" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const point = payload[0];
            return (
              <div className="bg-white border border-gray-200 rounded-md shadow-sm px-3 py-2 text-sm">
                <div className="font-semibold text-gray-900">{point.value} occurrences</div>
                <div className="text-gray-500">
                  {new Date(point.payload.hour).toLocaleString(undefined, {
                    weekday: "short",
                    hour: "numeric",
                  })}
                </div>
              </div>
            );
          }}
        />
        <Line
          type="monotone"
          dataKey="count"
          stroke={SERIES_COLOR}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2, fill: SERIES_COLOR }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
