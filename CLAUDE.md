# MicroOps Watchtower — Project Context for Claude Code

## What this project is
An incident-tracking / error-grouping service (Sentry-lite) built with Next.js 16,
MongoDB Atlas, and optional Upstash Redis caching. Services POST raw errors to
`/api/ingest`; the app fingerprints/deduplicates them into "incidents," scores
priority, and displays them in a dashboard.

This is a resume project. The goal is not "add more features" — it's making
every claim about this project (real-time monitoring, deduplication, priority
scoring) actually true and defensible in a technical interview. Prefer
correctness and honesty over surface polish.

## Current state (as of last audit)
Known weaknesses identified in a full code review — treat this as the backlog,
not as settled/fixed unless a phase below says otherwise:

1. **No auth on any route** — `/api/ingest`, `/api/incidents*`, `/api/metrics`
   are all fully open, unauthenticated.
2. **No rate limiting** — ingest can be flooded with no throttling.
3. **Fingerprinting was naive** — hashed raw stack lines/messages without
   normalizing dynamic data (ids, line numbers, timestamps), so the same bug
   often produced different fingerprints. *(Fix drafted — see Phase 1 below.)*
4. **No unique index on `fingerprint`** — concurrent first-events for a new
   bug could race and create duplicate incidents. *(Fix drafted — see Phase 1.)*
5. **`/api/metrics` is hardcoded fake data** (`cpu: "30%"` etc.) — not real.
6. **Dashboard (`/dashboard`) duplicates `/incidents`** — same components,
   no charts/aggregates, "Total Incidents" stat is a hardcoded em-dash.
7. **`pagination.total` is wrong** — set to page length, not the real total
   count (`countDocuments` was never called).
8. **Priority scale mismatch** — ingest-computed priority could exceed 10
   while manually-created incidents are validated to 1–10. *(Fix drafted.)*
9. **Error responses leak internals** — raw `err.message` (including Mongo
   connection strings) returned directly to API clients.
10. **DB-outage fallback returns 200 with fake fixture data** — masks real
    outages instead of surfacing them.
11. **No automated tests** — `scripts/*.js` are manual scripts against a live
    server, not unit tests; no CI config exists.
12. **`events` collection has no TTL / cleanup** — grows unbounded.
    *(Fix drafted — TTL index.)*
13. **README is untouched `create-next-app` boilerplate** — no architecture
    docs, no env var documentation.
14. **Ingestion was only ever tested with synthetic scripted payloads**, not
    a real service reporting real errors. *(Fix in progress — see Phase 1.)*

## Phase plan (work in this order unless told otherwise)

- **Phase 1 — Core correctness (dedup + priority) — COMPLETE**
  - Replace `src/app/api/ingest/route.ts` fingerprinting with normalized
    hashing (strip hex addresses, ObjectIds, UUIDs, file:line:col positions,
    long numbers, quoted literals before hashing). Reference implementation
    already drafted — ask the user for `ingest-route-fixed.ts` if not yet
    merged into the repo.
  - Clamp computed priority to `[1, 10]` to match the rest of the schema.
  - Add Mongo indexes: unique index on `incidents.fingerprint`, compound
    index on `incidents.(status, priority, lastSeen)`, index on
    `incidents.service`, index on `events.(fingerprint, receivedAt)`, and a
    30-day TTL index on `events.receivedAt`. Reference script:
    `scripts/create-indexes.js`. If old data (from before normalized
    fingerprinting) already has duplicate fingerprints, the unique index
    will fail to build — use `scripts/drop-collections.js --yes` to clear
    `incidents`/`events` first, then re-run `create-indexes.js`. Both
    scripts share their Mongo connect/env-loading boilerplate via
    `scripts/lib/db.js`.
  - Stand up `demo-service/` (small Express app with intentionally buggy
    routes) that reports its own errors to `/api/ingest`, replacing
    synthetic test scripts as the primary way incidents get generated.
    Reference: `demo-service/server.js`, `scripts/simulate-traffic.js`.
  - Verify: run the demo service + traffic simulator, confirm that repeated
    occurrences of the same underlying bug (different user/order ids) group
    into ONE incident with an increasing `count`, not N separate incidents.

- **Phase 2 — Real dashboard & metrics**
  - Remove hardcoded `/api/metrics` response. Replace with either real
    process metrics (`process.cpuUsage()`, `process.memoryUsage()`) or,
    preferably, real Mongo aggregation pipelines over `incidents`/`events`
    (incidents by priority, incidents/hour, top services by error count).
  - Rebuild `/dashboard` to be genuinely different from `/incidents` — charts
    /aggregate stats, not a second copy of the incident list.
  - Wire the "Total Incidents" stat to real data.

- **Phase 3 — Security baseline**
  - Shared-secret header auth on `/api/ingest` (simulate service-to-service
    auth).
  - Basic rate limiting on ingest (in-memory or Redis token bucket).

- **Phase 4 — Remaining correctness fixes**
  - Fix `pagination.total` to use `countDocuments(query)`.
  - Stop leaking raw `err.message` to clients; log internally, return
    generic messages externally.
  - Change DB-outage fallback to return `503` with a visible "degraded" flag
    instead of silently serving fixture data as if it were live.
  - Extend `/api/health` to also check Redis, not just Mongo.

- **Phase 5 — Tests & docs**
  - Convert `scripts/test-incidents-api.js` and friends into real
    Jest/Vitest tests with a mocked or ephemeral test DB — should run in CI
    without a live server.
  - Rewrite `README.md`: architecture overview, the ingest → dedupe →
    incident pipeline explained, required env vars
    (`MONGODB_URI`, `MONGODB_DB`, `UPSTASH_REDIS_REST_URL`,
    `UPSTASH_REDIS_REST_TOKEN`, `DEDUPE_TTL_SECONDS`,
    `MONGODB_TLS_ALLOW_INVALID`), setup steps for both the app and
    `demo-service/`.

## Working conventions for Claude Code on this repo
- This project uses Next.js App Router, TypeScript, MongoDB (native driver,
  no ORM), optional Upstash Redis, Tailwind, SWR on the client.
- Keep the existing response envelope conventions in `lib/api-helpers.ts`
  (`successResponse` / `errorResponse`) — don't introduce a second response
  shape.
- Prefer small, reviewable diffs per phase item over large rewrites. The
  user needs to be able to explain every change in an interview, so favor
  clarity and comments explaining *why*, not just *what*, especially for
  anything non-obvious (index choices, normalization regexes, TTLs).
- Don't add new external services/dependencies without flagging it — the
  user is deliberately keeping the stack small and explainable.
- After completing a phase item, summarize in plain language what changed
  and why, as if explaining it to an interviewer — the user will reuse
  this explanation later.

## Behavioral guardrails (always on — apply to every task in this repo)
Adapted from the widely-used `forrestchang/andrej-karpathy-skills` CLAUDE.md.
These are standing rules, not something to invoke — follow them on every
change regardless of which phase you're working on.

1. **Think Before Coding** — state assumptions explicitly before writing
   code. If a phase item is ambiguous (e.g. exact TTL length, exact index
   fields), say what you're assuming and why, or ask, rather than silently
   picking one. Present tradeoffs when more than one reasonable approach
   exists instead of picking silently.
2. **Simplicity First** — write the minimum code that solves the task. No
   speculative abstractions, no config systems for things that don't need
   to be configurable yet. If 200 lines could be 50, rewrite it.
3. **Surgical Changes** — touch only what the current phase item requires.
   Do not refactor or "improve" adjacent code while working on something
   else — every changed line should trace back to the actual task. If you
   notice an unrelated issue, note it, don't fix it inline.
4. **Goal-Driven Execution** — turn vague asks into a verifiable goal before
   starting. E.g. "fix dedup" becomes "write a reproduction where the same
   bug fires 5 times with different user ids, confirm it collapses to 1
   incident with count=5, then implement." Prefer a checkable goal over
   just writing code and hoping it's right.

## Recommended Claude Code skills for this project
Two additional skill sets are worth installing alongside the guardrails
above — they're invoked deliberately (slash commands), not always-on.

**Matt Pocock's skills** (`npx skills@latest add mattpocock/skills`, then
run `/setup-matt-pocock-skills`). Use selectively, mapped to phases:
- `/grill-with-docs` — run this **before starting Phase 1 work** if any
  ambiguity remains (e.g. exact normalization rules, TTL length). It
  interviews you about what you actually want and produces a `CONTEXT.md`
  domain doc — genuinely useful here since "how should fingerprint
  normalization behave" has real judgment calls worth pinning down.
- `/diagnosing-bugs` — use this if the dedup fix doesn't behave as expected
  when testing against the demo service (reproduce → minimise →
  hypothesise → instrument → fix → regression-test), instead of guessing
  at the fingerprint regex.
- `/code-review` — run as a self-check at the end of each phase, before
  considering it "done." Catches spec/diff mismatches you'd want to catch
  before an interviewer does.
- Skip `/tdd` until **Phase 5**, where it's explicitly the task (converting
  manual scripts into real tests).

**Ponytail** (`/plugin marketplace add DietrichGebert/ponytail` then
`/plugin install ponytail@ponytail`). Install this now, before Phase 1 —
it enforces the "don't add new dependencies without flagging" convention
above automatically, via a decision ladder (reuse existing code → stdlib →
platform feature → existing dependency → one-liner → only then write new
code). Directly relevant since the current fingerprint-normalization and
metrics work should stay small, native-code fixes, not an excuse to pull
in a stack-trace-parsing library or a metrics SDK.

Not installing: `metaharness` (superagentic-metaharness) — it's a
harness-optimization research tool for people building agent infrastructure
itself, not for using an agent on an app repo like this one. Not relevant
here.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on `mohitk-patwari/microops-watchtower` (via the `gh` CLI); external PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) — no repo-specific overrides. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context repo: one `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.