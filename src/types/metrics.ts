/**
 * Type definitions for the /api/metrics dashboard aggregations
 */

export interface PriorityBreakdown {
  high: number;
  medium: number;
  low: number;
}

/** One UTC hour bucket of Occurrence Volume (see CONTEXT.md) */
export interface HourlyTrendPoint {
  hour: string; // ISO timestamp, UTC hour bucket start
  count: number;
}

export interface TopService {
  service: string;
  count: number;
}

export interface MetricsResponse {
  totalIncidents: number;
  activeIncidents: number;
  totalEvents: number; // paired with totalIncidents for the dedup ratio — see CONTEXT.md
  priorityBreakdown: PriorityBreakdown;
  hourlyTrend: HourlyTrendPoint[];
  topServices: TopService[];
}
