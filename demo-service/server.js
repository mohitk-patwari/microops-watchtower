// demo-service/server.js
//
// WHERE THE DATA STARTS (steps 1 and 2 of the flow)
// A small fake "payments" microservice that breaks on purpose. Its errors are the
// input to the whole Watchtower pipeline:
//   Step 1  a route below throws an error
//   Step 2  the error handler at the bottom catches it and POSTs it to
//           Watchtower's /api/ingest  (see src/app/api/ingest/route.ts)
//
// A minimal, deliberately buggy "payments" microservice.
// The point: this is a REAL service reporting REAL errors it hits during
// normal operation — not a script faking payloads. This is how you'd
// actually wire an app up to an error-tracking backend (this is roughly
// what a Sentry/Rollbar SDK middleware does under the hood, just much
// simpler).
//
// Run: node demo-service/server.js
// Requires: npm install express  (inside demo-service/, or hoisted from root)

import express from "express";

const app = express();
app.use(express.json());

const WATCHTOWER_INGEST_URL =
  process.env.WATCHTOWER_INGEST_URL || "http://localhost:3000/api/ingest";
const SERVICE_NAME = "payments-service";

/**
 * FLOW STEP 2 — REPORT: send the error to Watchtower as JSON, fire-and-forget.
 * Body: { service, message, stack, errorType, route }
 * "Fire-and-forget" means the caller does not wait for it. If Watchtower is down we
 * only print a line to the console. The error is NOT retried or saved anywhere,
 * so it is lost (a local queue/outbox would fix that; not built yet).
 */
async function reportError(err, extra = {}) {
  try {
    await fetch(WATCHTOWER_INGEST_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: SERVICE_NAME,
        message: err.message,
        stack: err.stack,
        errorType: err.name,
        ...extra,
      }),
    });
  } catch (reportErr) {
    // Don't let a monitoring failure take down the service that is being monitored.
    // (The price: this one error is lost.)
    console.error("Failed to report error to watchtower:", reportErr.message);
  }
}

// --- Realistic buggy routes ---
// FLOW STEP 1 — SOURCE: this is where an error is born; each route fails on purpose.
// They fail only some of the time, the way real bugs do. The specific data (user id,
// order id, token) is different on every call, but it is the SAME bug, so Watchtower
// must group the calls together.
// Each simulates a class of bug you'd genuinely see in production, with
// enough randomness that the SAME bug fires many times with DIFFERENT
// specific data (different user ids, different line context) — this is
// exactly what the fingerprint normalization in the ingest route
// needs to be tested against.

// Bug A: 30% of calls read `card.last4` on an undefined card -> TypeError.
app.get("/pay/:userId", (req, res, next) => {
  try {
    const userId = req.params.userId;
    if (Math.random() < 0.3) {
      // Null-reference bug: card lookup occasionally returns undefined
      const card = undefined;
      void card.last4; // throws TypeError, different userId each time
    }
    res.json({ ok: true, userId, amount: Math.round(Math.random() * 500) });
  } catch (err) {
    next(err);
  }
});

// Bug B: 25% of calls throw a database write-conflict error (the message contains the order id).
app.get("/db/:orderId", (req, res, next) => {
  try {
    if (Math.random() < 0.25) {
      const e = new Error(
        `MongoServerError: WriteConflict on order ${req.params.orderId} at retry ${Date.now()}`
      );
      e.name = "MongoServerError";
      throw e;
    }
    res.json({ ok: true, orderId: req.params.orderId });
  } catch (err) {
    next(err);
  }
});

// Bug C: any token other than "valid-token" throws an auth error.
app.get("/auth/:token", (req, res, next) => {
  try {
    if (req.params.token !== "valid-token") {
      const e = new Error(`Unauthorized: invalid JWT signature for token ${req.params.token}`);
      e.name = "AuthError";
      throw e;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get("/health", (req, res) => res.json({ ok: true }));

// FLOW STEP 2 — CATCH: Express sends every error from next(err) to this handler.
// It does two things: reports the error to Watchtower, and answers the caller with
// HTTP 500. The report is not awaited, so it never slows down the response.
// This is what makes the data genuine: the service reports its own faults,
// nobody is hand-crafting payloads.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express detects error-handling middleware by its 4-arg signature, so _next must stay even though it's unused here
app.use((err, req, res, _next) => {
  reportError(err, { route: req.path });
  res.status(500).json({ ok: false, error: err.message });
});

const PORT = process.env.DEMO_PORT || 4000;
app.listen(PORT, () => {
  console.log(`Demo payments-service running on http://localhost:${PORT}`);
  console.log(`Reporting errors to ${WATCHTOWER_INGEST_URL}`);
});
