"use client";

import { ReactNode } from "react";
import { useMetrics } from "@/hooks/useMetrics";
import PriorityBreakdownChart from "./dashboard/PriorityBreakdownChart";
import OccurrenceTrendChart from "./dashboard/OccurrenceTrendChart";
import TopServicesChart from "./dashboard/TopServicesChart";
import { MetricsResponse } from "@/types/metrics";

/** Primary content: bigger padding/type, full-strength ink. */
function PrimaryCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      <p className="text-sm text-gray-500 mb-3">{subtitle}</p>
      {children}
    </section>
  );
}

/** Secondary content: tighter padding/type, muted ink — visually quieter than PrimaryCard. */
function SecondaryCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
      <h2 className="text-sm font-medium text-gray-700">{title}</h2>
      <p className="text-xs text-gray-400 mb-2">{subtitle}</p>
      {children}
    </section>
  );
}

function StatCard({
  label,
  value,
  caption,
  accent,
}: {
  label: string;
  value: string;
  caption: string;
  accent: "neutral" | "amber" | "green";
}) {
  const accentBorder = {
    neutral: "border-l-gray-400",
    amber: "border-l-amber-500",
    green: "border-l-green-500",
  }[accent];

  return (
    <div
      className={`bg-white rounded-lg shadow-sm border border-gray-200 border-l-4 ${accentBorder} p-4`}
    >
      <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</p>
      <p className="text-3xl font-bold text-gray-900 mt-1">{value}</p>
      <p className="text-xs text-gray-500 mt-1">{caption}</p>
    </div>
  );
}

function ChartSkeleton({ height = 220 }: { height?: number }) {
  return <div className="animate-pulse bg-gray-100 rounded" style={{ height }} />;
}

/** Dedup Ratio: all-time events / all-time incidents (see CONTEXT.md). */
function formatDedupRatio(metrics: MetricsResponse | undefined): { value: string; caption: string } {
  if (!metrics || metrics.totalIncidents === 0) {
    return { value: "—", caption: "No incidents tracked yet" };
  }
  const ratio = metrics.totalEvents / metrics.totalIncidents;
  return {
    value: `${ratio.toFixed(1)}×`,
    caption: `${metrics.totalEvents} events → ${metrics.totalIncidents} incidents`,
  };
}

export default function Dashboard() {
  const { metrics, isLoading, error } = useMetrics();
  const dedupRatio = formatDedupRatio(metrics);

  return (
    <main className="min-h-screen p-6 bg-gray-50">
      <div className="max-w-6xl mx-auto space-y-6">
        <header>
          <h1 className="text-2xl font-bold">Overview</h1>
          <p className="text-sm text-gray-600">
            Aggregate trends across all services. For the filterable list, see Incidents.
          </p>
        </header>

        {error && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            Failed to load metrics: {error.message}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Total Incidents"
            value={isLoading ? "…" : String(metrics?.totalIncidents ?? "—")}
            caption="All distinct bugs ever tracked"
            accent="neutral"
          />
          <StatCard
            label="Active Incidents"
            value={isLoading ? "…" : String(metrics?.activeIncidents ?? "—")}
            caption="Still open — needs triage"
            accent="amber"
          />
          <StatCard
            label="Dedup Ratio"
            value={isLoading ? "…" : dedupRatio.value}
            caption={isLoading ? "Loading…" : dedupRatio.caption}
            accent="green"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <PrimaryCard
              title="Priority breakdown"
              subtitle="Auto-scored from error content — not manually triaged, so severity reflects what actually broke."
            >
              {metrics ? (
                <PriorityBreakdownChart data={metrics.priorityBreakdown} />
              ) : (
                <ChartSkeleton />
              )}
            </PrimaryCard>
          </div>

          <SecondaryCard
            title="Top services"
            subtitle="Where to look first — ranked by open incidents, not raw error volume."
          >
            {metrics ? <TopServicesChart data={metrics.topServices} /> : <ChartSkeleton />}
          </SecondaryCard>

          <div className="lg:col-span-3">
            <SecondaryCard
              title="Occurrence volume"
              subtitle="Raw error traffic over time — a spike here is more errors, not necessarily a new bug (see Priority breakdown for that)."
            >
              {metrics ? (
                <OccurrenceTrendChart data={metrics.hourlyTrend} />
              ) : (
                <ChartSkeleton />
              )}
            </SecondaryCard>
          </div>
        </div>
      </div>
    </main>
  );
}
