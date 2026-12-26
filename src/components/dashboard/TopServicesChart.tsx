"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import { TopService } from "@/types/metrics";

// Nominal categorical (service names are identities, not an ordered scale) —
// count is the only measure per bar, so every bar takes the same slot-1 hue
// rather than one hue per service; rank is already shown by bar length.
const SERIES_COLOR = "#2563eb";

interface Props {
  data: TopService[];
}

export default function TopServicesChart({ data }: Props) {
  if (data.length === 0) {
    return (
      <p className="text-sm text-gray-500 py-10 text-center">
        No active incidents yet.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 44)}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 8, right: 32, left: 8, bottom: 0 }}
      >
        <CartesianGrid horizontal={false} stroke="#e5e7eb" />
        <XAxis
          type="number"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "#6b7280", fontSize: 12 }}
        />
        <YAxis
          type="category"
          dataKey="service"
          tickLine={false}
          axisLine={false}
          width={100}
          tick={{ fill: "#374151", fontSize: 12 }}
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
                <div className="text-gray-500">{point.payload.service}</div>
              </div>
            );
          }}
        />
        <Bar dataKey="count" fill={SERIES_COLOR} radius={[0, 4, 4, 0]} maxBarSize={24}>
          <LabelList dataKey="count" position="right" fill="#374151" fontSize={12} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
