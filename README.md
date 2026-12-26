# Microops Watchtower

An incident monitoring platform that takes a flood of error events from services
and turns it into **one prioritised queue a support team can actually work through**.

The core problem it solves: when the same bug fires ten thousand times, a naive error
tracker creates ten thousand rows and the serious problem gets buried. Watchtower
collapses repeats into a single incident with a counter, scores how serious each one
is, and surfaces the worst thing first.

---

## Follow one error through the system

An error travels through **11 steps**: it is born in a service (1-2), is cleaned, scored
and stored by the ingest API (3-8), and is then read, shown and resolved on the
dashboard (9-11).

```mermaid
flowchart TD
  subgraph SVC["demo-service (payments) - where errors start"]
    S1["1 SOURCE<br/>a route throws an error"]
    S2["2 CATCH + REPORT<br/>error handler POSTs JSON"]
  end
  subgraph API["Watchtower API - POST /api/ingest"]
    S3["3 RECEIVE<br/>parse JSON, reject bad input"]
    S4["4 FINGERPRINT<br/>clean the text, then SHA-256"]
    S5["5 SCORE<br/>rules give priority 1 to 10"]
    S6["6 STORE RAW<br/>save the event in events"]
    S7["7 DEDUP<br/>find or create the incident, count plus 1"]
    S8["8 RESPOND<br/>cache the id, reply"]
  end
  DB[("MongoDB<br/>events and incidents")]
  RD[("Redis - optional<br/>fingerprint to incident id")]
  subgraph UI["Browser dashboard"]
    S9["9 READ<br/>GET /api/incidents"]
    S10["10 SHOW<br/>SWR polls every 5 s, cards"]
    S11["11 ACT<br/>Resolve button sends PATCH"]
  end
  S1 --> S2
  S2 -->|"HTTP POST, JSON body"| S3
  S3 --> S4 --> S5 --> S6 --> S7 --> S8
  S6 -.->|"insert"| DB
  S7 -.->|"upsert"| DB
  S7 -.->|"lookup"| RD
  S8 -.->|"remember"| RD
  DB -.->|"query"| S9
  S9 --> S10 --> S11
  S11 -.->|"status = resolved"| DB
```

**Click a row to jump to the exact code for that step.** (The table is generated from
`FLOW STEP` comments in the code; you can also search the repo for `FLOW STEP`.)

<!-- FLOW-TABLE:START -->
| Step | Stage | What happens here | Open the code |
|---|---|---|---|
| 1 | **SOURCE** | this is where an error is born; each route fails on purpose | [`demo-service/server.js:57`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/demo-service/server.js#L57-L73) |
| 2 | **REPORT** | send the error to Watchtower as JSON, fire-and-forget | [`demo-service/server.js:30`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/demo-service/server.js#L30-L43) |
| 2 | **CATCH** | Express sends every error from next(err) to this handler | [`demo-service/server.js:114`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/demo-service/server.js#L114-L127) |
| 3 | **RECEIVE** | read the JSON body sent by the service (bad input gets a 400) | [`src/app/api/ingest/route.ts:139`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L139-L149) |
| 4 | **FINGERPRINT** | clean the text first (part 1 of 2) | [`src/app/api/ingest/route.ts:71`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L71-L93) |
| 4 | **FINGERPRINT** | hash the cleaned text with SHA-256 (part 2 of 2) | [`src/app/api/ingest/route.ts:109`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L109-L122) |
| 5 | **SCORE** | the list of priority rules (pattern, weight, tag) | [`src/app/api/ingest/route.ts:41`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L41-L53) |
| 5 | **SCORE** | add up the weights of the matching rules, clamped to 1-10 | [`src/app/api/ingest/route.ts:53`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L53-L63) |
| 6 | **STORE RAW** | save the event exactly as received, before any dedup | [`src/app/api/ingest/route.ts:165`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L165-L176) |
| 7 | **DEDUP** | ask Redis which incident this fingerprint belongs to (part 1 of 2) | [`src/app/api/ingest/route.ts:181`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L181-L190) |
| 7 | **DEDUP** | create-or-update the incident in MongoDB (part 2 of 2) | [`src/app/api/ingest/route.ts:194`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L194-L207) |
| 8 | **RESPOND** | remember the fingerprint-to-incident match in Redis (part 1 of 2) | [`src/app/api/ingest/route.ts:257`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L257-L269) |
| 8 | **RESPOND** | send back the incident's current state (part 2 of 2) | [`src/app/api/ingest/route.ts:269`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/ingest/route.ts#L269-L278) |
| 9 | **READ** | this is what the dashboard calls to get the list of incidents | [`src/app/api/incidents/route.ts:28`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/incidents/route.ts#L28-L47) |
| 10 | **SHOW** | the SWR settings that keep the list fresh (re-fetch every 5 s) | [`src/hooks/useIncidents.ts:123`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/hooks/useIncidents.ts#L123-L135) |
| 10 | **SHOW** | this call fetches the list, and SWR repeats it every 5 seconds | [`src/hooks/useIncidents.ts:216`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/hooks/useIncidents.ts#L216-L230) |
| 11 | **ACT** | the Resolve button ends up here and sets the status to "resolved" | [`src/app/api/incidents/[id]/route.ts:63`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/app/api/incidents/%5Bid%5D/route.ts#L63-L78) |
| 11 | **ACT** | updateIncident() sends the PATCH, then refreshes the list at once | [`src/hooks/useIncidents.ts:232`](https://github.com/mohitk-patwari/microops-watchtower/blob/main/src/hooks/useIncidents.ts#L232-L246) |
<!-- FLOW-TABLE:END -->

> The table is rebuilt by `node scripts/gen-flow-links.js`. Run it after editing code so
> the links keep pointing at the right lines.

### Where the data is stored

| Store | What is in it | Lifetime |
|---|---|---|
| MongoDB `events` | Every single occurrence, exactly as received | Deleted automatically after 30 days (TTL index) |
| MongoDB `incidents` | One document per distinct bug: `count`, `priority`, `firstSeen`, `lastSeen`, `status` | Kept until removed |
| Redis (optional) | `dedupe:<fingerprint>` to incident id, a speed shortcut only | 5 minutes (`DEDUPE_TTL_SECONDS`) |

### Showing the code in two minutes

1. **Start where the data starts:** `demo-service/server.js`. A route throws (step 1), the
   error handler catches it and POSTs it to Watchtower (step 2).
2. **Open `src/app/api/ingest/route.ts` and read top to bottom.** The header lists the
   steps. Pause on step 4 (normalize, then hash) and step 7 (the update plus the
   duplicate-key retry); those are the interesting parts.
3. **Show the read side:** `GET /api/incidents` (step 9), then `src/hooks/useIncidents.ts`
   for the 5-second polling (step 10).
4. **Finish with the action:** the Resolve button, `updateIncident()` in the same hook,
   then `PATCH /api/incidents/[id]` (step 11).

---

## The part that matters: normalize before you hash

Two occurrences of the *same* bug almost never produce identical text: the user id
differs, the timestamp differs, the line number shifts after a deploy. Hashing the raw
message would make every occurrence look unique.

So the ingest route strips the volatile parts out first:

| Pattern | Replaced with |
|---|---|
| Hex memory addresses (`0x7ffee3a1c`) | `<hex>` |
| Mongo ObjectIds (24-char hex) | `<objectid>` |
| UUIDs | `<uuid>` |
| Stack positions (`file.js:45:12`) | `:<line>:<col>` |
| Any run of digits | `<num>` |
| Quoted literals | `<str>` |

`"user 8821 failed"` and `"user 9913 failed"` both normalize to `"user <num> failed"`,
hash to the same SHA-256 fingerprint, and increment one incident instead of creating two.
The fingerprint also includes the service name and error type, so the same error in two
different services stays as two incidents.

Real systems like Sentry do AST-aware stack parsing; this is regex-based and covers the
common cases.

### Verified, not assumed

`docs/verification/phase-1-dedup-proof.md` records a manual check: driving randomised
traffic through the three buggy routes produced **50 raw events that collapsed into
exactly 3 incidents**, with each incident's `count` matching the number of raw events
sharing its fingerprint.

---

## Priority scoring

A small rule engine scores each incident from the message and stack text:

| Rule | Matches | Weight |
|---|---|---|
| `oom` | `outofmemory`, `oom` | 5 |
| `db` | `mongo`, `mongodb`, `sql`, `deadlock` | 3 |
| `payment` | `payment`, `charge`, `card` | 3 |
| `auth` | `unauthorized`, `jwt`, `auth` | 2 |

Scores accumulate, then are **clamped to 1-10**. The clamp is load-bearing: an error
matching all four rules would score 13, which violates the range enforced by the schema
and the PATCH route.

---

## Durability: what is and is not protected

- **Protected:** every event is written to `events` *before* any dedup logic runs, so a
  failure while updating the incident does not lose that occurrence.
- **Not a dependency:** Redis is only a speed shortcut. The route works without it.
- **Not protected:** if MongoDB is down when an event arrives, `/api/ingest` returns 500
  and the event is lost. If the sending service cannot reach Watchtower at all, it only
  logs a console line. There is no queue, buffer or retry yet (a local outbox on the
  sender would be the fix).

## Indexes

Created by `scripts/create-indexes.js`:

| Collection | Index | Why |
|---|---|---|
| `incidents` | `fingerprint` (unique) | Enforces one incident per bug at the database level, and makes the concurrent-first-event race safe (duplicate-key error, then retry as a plain update) |
| `incidents` | `(status, priority, lastSeen)` compound | Intended to speed up filtered list queries |
| `incidents` | `service` | Filter by service |
| `events` | `(fingerprint, receivedAt)` | Fetch raw occurrences for one incident |
| `events` | `receivedAt` **TTL, 30 days** | Caps unbounded growth: Mongo deletes raw events automatically |

> Not benchmarked yet. The list query sorts by `lastSeen` then `priority`, which is a
> different order from the compound index, so check with `explain("executionStats")`
> whether it is actually used before quoting any performance number.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js (App Router), React, TypeScript, SWR |
| API | Next.js route handlers |
| Database | MongoDB Atlas |
| Cache | Upstash Redis (optional) |
| Demo service | Node.js, Express |

---

## API

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/ingest` | Receive an error event; normalize, fingerprint, score, store, dedupe |
| `GET` | `/api/incidents` | List incidents: filter by `status`, `priority`, `service`, `search`; 10 per page, sorted by `lastSeen` then `priority` |
| `POST` | `/api/incidents` | Create an incident manually |
| `GET` | `/api/incidents/[id]` | Single incident detail |
| `PATCH` | `/api/incidents/[id]` | Update status or priority; drives the triage to resolve lifecycle |
| `GET` | `/api/metrics` | Placeholder: returns fixed values, not real aggregates yet |
| `GET` | `/api/health` | Pings MongoDB |

---

## Running it

**Prerequisites:** Node 20+, a MongoDB connection string. Redis is optional.

**1. Install and configure**

```bash
npm install
cp .env.example .env.local
```

```env
MONGODB_URI=mongodb+srv://...
MONGODB_DB=microops
# Optional: dedup works without these
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
DEDUPE_TTL_SECONDS=300
```

**2. Create indexes** (run once)

```bash
node scripts/create-indexes.js
```

**3. Start the dashboard**

```bash
npm run dev            # http://localhost:3000
```

**4. Start the buggy service and generate traffic** (separate terminals)

```bash
cd demo-service && npm install && npm start
node scripts/simulate-traffic.js
```

Watch incidents appear on the dashboard, deduplicate, and climb in count.

### Other scripts

```bash
node scripts/send_events.js         # fire 100 identical events at /api/ingest (burst test)
node scripts/test-incidents-api.js  # exercise the incidents API
node scripts/test-redis.js          # verify the Redis connection
node scripts/validate-system.js     # end-to-end sanity check
node scripts/drop-collections.js    # reset the database
node scripts/gen-flow-links.js      # rebuild the code links in this README
```

---

## Project layout

```
microops-watchtower/
├── demo-service/server.js        # steps 1-2: buggy payments service that reports its own errors
├── src/app/api/
│   ├── ingest/route.ts           # steps 3-8: receive, fingerprint, score, store, dedupe
│   ├── incidents/route.ts        # step 9: list (and manual create)
│   ├── incidents/[id]/route.ts   # step 11: detail + status update
│   ├── metrics/route.ts          # placeholder
│   └── health/route.ts
├── src/components/               # Dashboard, IncidentList, IncidentCard, Filters, Toast
├── src/hooks/useIncidents.ts     # steps 10-11: 5-second polling + resolve
├── src/lib/db.ts                 # shared MongoDB connection
├── scripts/                      # index creation, traffic simulation, tests, link generator
└── docs/verification/            # dedup proof
```

---

## Known limitations

- The only event source in this repo is one demo service; the ingest endpoint itself
  accepts events from any service that can send an HTTP POST.
- Normalization is regex-based. Sentry-grade grouping parses stack frames as an AST and
  would handle minified or transpiled traces better.
- No queue or retry: events are lost if MongoDB or the network is down at the moment
  they are sent (see Durability above).
- No authentication or rate limiting on any endpoint.
- A resolved incident is not reopened when the same bug fires again; its count rises but
  its status stays `resolved`.
- `GET /api/incidents` reports the page size as `total`, not the real number of matches.
- If MongoDB is unreachable, the incidents list serves a bundled sample file with HTTP 200,
  which hides the outage.
- Priority rules are a fixed weight table, not learned from incident outcomes.
- The dashboard polls every 5 seconds; server-sent events would remove the delay and the
  wasted requests.

---

## Built solo

Design, API, dedup pipeline, indexing strategy, demo service and dashboard.
