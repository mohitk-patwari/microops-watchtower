/**
 * GET /api/metrics - Dashboard aggregates over incidents/events.
 * See CONTEXT.md for the Active Incidents / Occurrence Volume / Priority
 * Band definitions this route implements.
 */

import { connectToDatabase } from "@/lib/db";
import { errorResponse, successResponse } from "@/lib/api-helpers";
import { PRIORITY_BANDS } from "@/lib/utils";
import { MetricsResponse, HourlyTrendPoint } from "@/types/metrics";

const TREND_HOURS = 24;
const MS_PER_HOUR = 60 * 60 * 1000;

// Priority breakdown and top services scope to Active Incidents (status !=
// resolved) — the dashboard's job is "what's actionable now," not lifetime
// history. Total Incidents is the deliberate exception (all-time count).
const ACTIVE_INCIDENTS_MATCH = { status: { $ne: "resolved" } };

export async function GET() {
  try {
    const db = await connectToDatabase();
    const incidentsCol = db.collection("incidents");
    const eventsCol = db.collection("events");

    const [totalIncidents, activeIncidents, totalEvents, priorityRows, trendRows, topServiceRows] =
      await Promise.all([
        incidentsCol.countDocuments({}),
        incidentsCol.countDocuments(ACTIVE_INCIDENTS_MATCH),
        // All-time, paired with all-time totalIncidents for the dedup ratio —
        // events have no status field, so pairing this with activeIncidents
        // would inflate the ratio by events belonging to resolved incidents.
        eventsCol.countDocuments({}),
        incidentsCol
          .aggregate([
            { $match: ACTIVE_INCIDENTS_MATCH },
            {
              $group: {
                _id: {
                  $switch: {
                    branches: [
                      {
                        case: { $gte: ["$priority", PRIORITY_BANDS.high] },
                        then: "high",
                      },
                      {
                        case: { $gte: ["$priority", PRIORITY_BANDS.medium] },
                        then: "medium",
                      },
                    ],
                    default: "low",
                  },
                },
                count: { $sum: 1 },
              },
            },
          ])
          .toArray(),
        // Occurrence Volume, not incident-creation rate — incidents rarely get
        // created once dedup kicks in, so that would flatline. $dateTrunc
        // defaults to UTC, keeping the bucketing independent of the
        // deployment host's local timezone.
        eventsCol
          .aggregate([
            {
              $match: {
                receivedAt: {
                  $gte: new Date(Date.now() - TREND_HOURS * MS_PER_HOUR),
                },
              },
            },
            {
              $group: {
                _id: { $dateTrunc: { date: "$receivedAt", unit: "hour" } },
                count: { $sum: 1 },
              },
            },
          ])
          .toArray(),
        incidentsCol
          .aggregate([
            { $match: ACTIVE_INCIDENTS_MATCH },
            { $group: { _id: "$service", count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 5 },
          ])
          .toArray(),
      ]);

    const priorityBreakdown = { high: 0, medium: 0, low: 0 };
    for (const row of priorityRows) {
      const band = row._id as keyof typeof priorityBreakdown;
      if (band === "high" || band === "medium" || band === "low") {
        priorityBreakdown[band] = row.count;
      }
    }

    // Zero-fill: rolling 24 buckets ending at the current UTC hour (not
    // calendar-day-aligned), so the chart always shows a full day of recent
    // activity instead of a near-empty chart right after midnight.
    const countByHourStart = new Map<number, number>();
    for (const row of trendRows) {
      countByHourStart.set(new Date(row._id).getTime(), row.count);
    }
    const currentHourStart = Math.floor(Date.now() / MS_PER_HOUR) * MS_PER_HOUR;
    const hourlyTrend: HourlyTrendPoint[] = [];
    for (let i = TREND_HOURS - 1; i >= 0; i--) {
      const bucketStart = currentHourStart - i * MS_PER_HOUR;
      hourlyTrend.push({
        hour: new Date(bucketStart).toISOString(),
        count: countByHourStart.get(bucketStart) ?? 0,
      });
    }

    const topServices = topServiceRows.map((row) => ({
      service: String(row._id),
      count: row.count as number,
    }));

    const data: MetricsResponse = {
      totalIncidents,
      activeIncidents,
      totalEvents,
      priorityBreakdown,
      hourlyTrend,
      topServices,
    };

    return successResponse(data);
  } catch (err) {
    // Log the real error server-side only — the raw message (e.g. Mongo
    // connection strings) must not reach the client. See CLAUDE.md backlog #9.
    console.error("GET /api/metrics failed:", err);
    return errorResponse("Failed to load metrics", 500, "INTERNAL_ERROR");
  }
}
