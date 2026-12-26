# MicroOps Watchtower

Incident-tracking / error-grouping service (Sentry-lite). Services report raw
errors; the app deduplicates them into incidents and scores priority.

## Language

**Occurrence**:
A single raw error report ingested via `/api/ingest` and stored as one row in
`events`. Many occurrences of the same underlying bug collapse into one
Incident.
_Avoid_: Event (too generic — collides with "events" as a collection name
used for other purposes elsewhere), error report

**Incident**:
A deduplicated group of Occurrences sharing a fingerprint (the same
underlying bug). Tracks a running `count` of its Occurrences, a `priority`
(1-10), and a `status` (open/resolved).
_Avoid_: Error, bug, issue

**Active Incidents**:
The subset of Incidents where `status` is not `resolved`. Dashboard
breakdowns (priority breakdown, top services) scope to Active Incidents —
they answer "what's actionable right now," not "what has this system ever
seen." "Total Incidents" is the one exception: it's deliberately all-time
(open + resolved), since it answers a different question.
_Avoid_: Open incidents (still valid as a synonym, but "Active" is the
canonical term when writing about the dashboard's scoping choice)

**Priority Band**:
One of `high` (priority ≥7), `medium` (4-6), or `low` (≤3) — a coarse
grouping over an Incident's numeric `priority` (1-10). Used consistently
across incident filtering, badge coloring, and dashboard aggregation.
Defined once as `PRIORITY_BANDS` in `utils.ts`; every consumer imports it
rather than repeating the thresholds, after a past bug (backlog item #8)
caused by two places disagreeing on the priority scale.
_Avoid_: Severity (not used elsewhere in this codebase), tier

**Dedup Ratio**:
All-time `totalEvents` ÷ all-time `totalIncidents` — how many raw Occurrences
collapsed into each tracked Incident. Deliberately paired all-time-with-all-time:
Occurrences carry no `status`, so pairing this with Active Incidents only would
inflate the ratio by Occurrences belonging to already-resolved Incidents.
_Avoid_: Compression ratio, dedup rate

**Occurrence Volume**:
The rate of Occurrences over time (grouped by hour, from `events.receivedAt`).
Deliberately distinct from "Incident creation rate" (new Incidents per hour):
Incident creation flatlines once dedup kicks in, since a recurring bug just
increments an existing Incident's `count` rather than creating a new one.
The dashboard's hourly trend chart tracks Occurrence Volume specifically
because it's the metric that actually demonstrates live monitoring.
_Avoid_: Incident rate, error rate (ambiguous — could mean either metric)
