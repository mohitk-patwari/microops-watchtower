// src/app/api/ingest/route.ts
//
// WHAT THIS FILE DOES (read this first)
// This is the front door of Watchtower. A service that hit an error sends it
// here as JSON:  POST /api/ingest.  In ONE request this file does:
//   Step 3  receive and parse the JSON
//   Step 4  fingerprint it       (same bug  ->  same fingerprint)
//   Step 5  score its priority   (1 to 10)
//   Step 6  save the raw event in MongoDB `events`
//   Step 7  find-or-create the incident in `incidents` and add 1 to its count
//   Step 8  reply with the incident
// (Steps 1-2 happen in demo-service/server.js. Steps 9-11 are the dashboard side.)
import { NextResponse } from "next/server";
import crypto from "crypto";
import { connectToDatabase } from "@/lib/db";
import { Redis } from "@upstash/redis";
import { MongoServerError } from "mongodb";
import type { Document } from "mongodb";

/**
 * Notes:
 * - Redis is optional. It is only a speed shortcut; MongoDB is the source of truth.
 * - If MongoDB is down, this route returns 500 and the event is lost
 *   (there is no queue or retry yet).
 * - Uses updateOne + findOne so we always have an incident document to return.
 */


// Make Redis optional so the route works even when Upstash env vars aren't set.
const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null;

const DEDUPE_TTL = parseInt(process.env.DEDUPE_TTL_SECONDS ?? "300", 10);

/**
 * FLOW STEP 5 — SCORE: the list of priority rules (pattern, weight, tag).
 * Each rule says: if the error text matches `pattern`, add `weight` to the score
 * and add `tag` to the incident. Example: "OutOfMemoryError" matches `oom`, so +5.
 * The rules are a fixed list in this file (they are not loaded from a config file).
 */
const RULES: Array<{ name: string; pattern: RegExp; weight: number; tag: string }> = [
  { name: "oom", pattern: /outofmemory|oom/i, weight: 5, tag: "oom" },
  { name: "db", pattern: /mongo|mongodb|sql|deadlock/i, weight: 3, tag: "db" },
  { name: "auth", pattern: /unauthorized|jwt|auth/i, weight: 2, tag: "auth" },
  { name: "payment", pattern: /payment|charge|card/i, weight: 3, tag: "payment" },
];

/** FLOW STEP 5 — SCORE: add up the weights of the matching rules, clamped to 1-10.
 * The clamp matters: all four rules together would give 13,
 * but the rest of the app (manual create, PATCH) only allows 1-10. */
function computePriority(message = "", stack = ""): { priority: number; tags: string[] } {
  let score = 0;
  const tags = new Set<string>();
  for (const r of RULES) {
    if (r.pattern.test(message) || r.pattern.test(stack)) {
      score += r.weight;
      tags.add(r.tag);
    }
  }
  // base priority at least 1, capped at 10 to match the schema's range
  score = Math.max(1, Math.min(10, score));
  return { priority: score, tags: Array.from(tags) };
}

/**
 * FLOW STEP 4 — FINGERPRINT: clean the text first (part 1 of 2).
 * Example: "user 8821 failed" and "user 9913 failed" both become "user <num> failed".
 *
 * Strip volatile, run-specific data out of an error string so that two
 * occurrences of the SAME underlying bug produce the SAME normalized text,
 * even though the raw text differs (different user id, different line
 * number after a deploy, different timestamp, etc).
 *
 * This is intentionally simple regex-based normalization — real systems
 * (Sentry) do AST-aware stack parsing, but this covers the common cases
 * you'll actually hit in a demo: object ids, uuids, hex addresses,
 * file:line:col positions, and embedded numbers of any length (short ids
 * like "bad-token-3" are just as dynamic as long ones — a magnitude
 * threshold has no basis here).
 */
function normalizeText(text = ""): string {
  return text
    // hex memory addresses: 0x7ffee3a1c
    .replace(/0x[0-9a-fA-F]+/g, "<hex>")
    // Mongo ObjectId-looking 24-char hex strings
    .replace(/\b[0-9a-fA-F]{24}\b/g, "<objectid>")
    // UUIDs
    .replace(
      /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g,
      "<uuid>"
    )
    // stack trace file positions: "file.js:45:12)"
    .replace(/:\d+:\d+\)?/g, ":<line>:<col>)")
    // any remaining run of digits: timestamps, order ids, user ids, ports,
    // short suffix ids like "bad-token-3" — no magnitude threshold, any
    // digit run is dynamic data, not a distinguishing feature of the bug
    .replace(/\b\d+\b/g, "<num>")
    // quoted literal values that tend to be dynamic (usernames, ids in messages)
    .replace(/'[^']*'|"[^"]*"/g, "<str>")
    .replace(/\s+/g, " ")
    .trim();
}

/** FLOW STEP 4 — FINGERPRINT: hash the cleaned text with SHA-256 (part 2 of 2).
 * Deterministic = the same input always gives the same fingerprint. It is computed
 * from a NORMALIZED signal (see normalizeText) so the same underlying bug collapses
 * to one fingerprint regardless of the dynamic data (ids, timestamps) in each occurrence.
 * The service name is part of the hash, so the same error in two different services
 * becomes two separate incidents (on purpose: different services, different owners). */
function computeFingerprint({
  service,
  errorType,
  message,
  stack,
}: {
  service?: string;
  errorType?: string;
  message?: string;
  stack?: string;
}) {
  // The grouping signal is the TOP line of the stack trace (where the crash happened).
  // If there is no stack, fall back to the first 256 characters of the message.
  // Service name and error type are put in front of it before hashing.
  const firstStackLine =
    (stack ?? "").split("\n").map((s) => s.trim()).find(Boolean) ?? "";
  const rawSignal = firstStackLine || (message?.slice(0, 256) ?? "");
  const normalizedSignal = normalizeText(rawSignal);
  const base = `${service ?? "unknown"}|${errorType ?? ""}|${normalizedSignal}`;
  return crypto.createHash("sha256").update(base).digest("hex");
}

export async function POST(request: Request) {
    try{
        // FLOW STEP 3 — RECEIVE: read the JSON body sent by the service (bad input gets a 400).
        // A missing or malformed body is rejected right here,
        // so nothing after this point ever sees garbage input.
        const body = await request.json().catch(() => null);
        if (!body){
            return NextResponse.json({ok: false, error:"invalid JSON body"},{status:400});
        }

        // Pick out the fields we need. A few alternate names (app / msg / type) are
        // accepted so other senders work too. Nothing is rejected if a field is
        // missing: it just becomes "unknown" or an empty string.
        const service: string = body.service ?? body.app ?? "unknown";
        const message: string = body.message ?? body.msg ?? "";
        const stack: string = body.stack ?? "";
        const errorType: string = body.errorType ?? body.type ?? "";
        
        // Steps 4 and 5 happen in memory, before any database work.
        const fingerprint = computeFingerprint({ service, errorType, message, stack });
        const receivedAt = new Date();
        const { priority: computedPriority, tags } = computePriority(message, stack);

        // Get the shared MongoDB connection (created once, reused - see src/lib/db.ts).
        const db = await connectToDatabase();
        const eventsCol = db.collection("events");
        const incidentsCol = db.collection("incidents");

        // FLOW STEP 6 — STORE RAW: save the event exactly as received, before any dedup.
        // `events` is the permanent record (a TTL index deletes entries
        // after 30 days). If the incident update below fails, this occurrence is
        // already saved. If MongoDB is down this line throws and we answer 500.
        const eventDoc = {
            service,
            message,
            stack,
            errorType,
            fingerprint,
            receivedAt,
            raw: body,
        };
        const eventInsert = await eventsCol.insertOne(eventDoc);
        const eventId = eventInsert.insertedId;

        // FLOW STEP 7 — DEDUP: ask Redis which incident this fingerprint belongs to (part 1 of 2).
        // It only saves us a lookup. If Redis is missing or down we carry on without it.
        const dedupeKey = `dedupe:${fingerprint}`;
        let cachedIncidentId: string | null = null;
        if (redis) {
            try {
                const v = await redis.get(dedupeKey);
                if (v) cachedIncidentId = String(v);
            } catch {
                // Redis might be down - fallback to Mongo upsert below
            }
        }

        // FLOW STEP 7 — DEDUP: create-or-update the incident in MongoDB (part 2 of 2).
        // Mongo upsert = create-or-update in one atomic step, matched by fingerprint.
        //   $setOnInsert  runs only the FIRST time (creates the incident)
        //   $inc / $set   run EVERY time (count + 1, refresh lastSeen)
        // No `status` is written here; readers treat a missing status as "open".
        // $setOnInsert populates fields only when inserting 
        const now = new Date();
        const updateDoc = {
            $setOnInsert: {
                fingerprint,
                service,
                priority: computedPriority,
                firstSeen: now,
                sampleEventId :eventId,
                top_tags: tags,
            },
            $inc: { count: 1},
            $set: { lastSeen: now },
        };

        // Fast path: Redis gave us the incident id, so update that document directly.
        // If that throws (for example a malformed id) we fall back to the upsert.
    let incidentDoc: Document | null = null;
          if (cachedIncidentId) {
      // cached id path (preferred): try update by _id, then read back
      try {
        const { ObjectId } = await import("mongodb");
        const oid = new ObjectId(cachedIncidentId);
        await incidentsCol.updateOne({ _id: oid }, updateDoc);
        incidentDoc = await incidentsCol.findOne({ _id: oid });
      } catch {
        await incidentsCol.updateOne({ fingerprint }, updateDoc, { upsert: true });
        incidentDoc = await incidentsCol.findOne({ fingerprint });
      }
    } else {
      // Slow path (no Redis hit): create-or-update by fingerprint.
      // With the unique index from create-indexes.js in place, two concurrent
      // first-events for the same new fingerprint can both attempt this
      // upsert with no existing document to match. Mongo lets one insert
      // win and rejects the loser with a duplicate-key error (E11000)
      // instead of creating two incidents for one bug — but without a
      // retry, the loser's own count increment would be silently lost even
      // though its raw event was already stored above. On E11000 the
      // winning insert has already created the document, so retry as a
      // plain (non-upsert) update matched on fingerprint to land this
      // occurrence's count/lastSeen.
      try {
        await incidentsCol.updateOne({ fingerprint }, updateDoc, { upsert: true });
      } catch (err) {
        if (err instanceof MongoServerError && err.code === 11000) {
          await incidentsCol.updateOne({ fingerprint }, updateDoc);
        } else {
          throw err;
        }
      }
      incidentDoc = await incidentsCol.findOne({ fingerprint });
    }

        // Safety net: after the update the incident must exist. If not, it is a server error.
        if (!incidentDoc) {
            throw new Error("Failed to upsert or retrieve incident document");
        }

        // FLOW STEP 8 — RESPOND: remember the fingerprint-to-incident match in Redis (part 1 of 2).
        // It is kept for DEDUPE_TTL seconds (default 300), so the next occurrence of
        // this bug can use the fast path.
        // nx: true = only set it if it is not already set.
    // Best-effort: a Redis failure is ignored because the MongoDB update already succeeded.
    if (redis) {
      try {
        await redis.set(dedupeKey, String(incidentDoc._id), { nx: true, ex: DEDUPE_TTL });
      } catch {
        // silently ignore Redis errors - upsert succeeded
      }
    }
        // FLOW STEP 8 — RESPOND: send back the incident's current state (part 2 of 2).
        // demo-service ignores this reply; it is handy when testing by hand.
        return NextResponse.json({
            ok: true,
            incident: {
                _id: String(incidentDoc._id),
                fingerprint: incidentDoc.fingerprint,
                service: incidentDoc.service,
                count: incidentDoc.count,
                priority: incidentDoc.priority,
                lastSeen: incidentDoc.lastSeen,
            },
            eventId: String(eventId),
        });
    } catch (err) {
        // Anything unexpected (for example MongoDB being down) lands here -> HTTP 500.
        // NOTE: the raw error message goes back to the caller. Fine for a demo; a
        // production system would log it and return a generic message instead.
        const message = err instanceof Error ? err.message : String(err);
        return NextResponse.json({ok:false, error: message },{status: 500 });
    }
}
