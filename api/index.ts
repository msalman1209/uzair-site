/**
 * Vercel serverless entry point for the Express backend.
 *
 * On Vercel this file becomes the single serverless function behind every
 * `/api/*` request and every per-number `/a/<token>` link (see vercel.json
 * rewrites). vercel.json also sets maxDuration 60 and a per-minute Vercel
 * Cron hitting GET /api/wallet/check-payments (CRON_SECRET-protected;
 * per-minute cron needs the Pro plan — see README "Deploy on Vercel").
 * It imports the Express app from `backend/src/index` and hands the request
 * to it unchanged, so every route, response shape and rule is identical to
 * the standalone server (`backend/src/index.ts` + `npm run dev`).
 *
 * MongoDB connects LAZILY, once per invocation at most: connectDb() in
 * `backend/src/db.ts` caches its connection promise at module level, so the
 * first request in a warm function reuses the existing connection and later
 * requests just await the same promise — never a reconnect per request, and
 * never a connect at import time (importing this module must not crash when
 * MongoDB is not up yet; the first request is what connects).
 *
 * Nothing else in the backend needs to change for serverless: no state must
 * survive between invocations (activations/top-ups live in MongoDB; the
 * simulated ~7s code delivery is time-based lazy evaluation on read, not a
 * timer; the top-up interval watcher only runs in the standalone server —
 * serverless uses opportunistic checks + the cron endpoint), and nothing
 * writes to the filesystem. Catalog/FX caches are per-instance in-memory:
 * a cold start simply refetches them.
 *
 * Local test (no Vercel account needed):
 *   cd backend && npm run test:serverless
 * which serves real HTTP requests through this handler against an in-memory
 * MongoDB. `vercel dev` (Vercel CLI, needs login) works too.
 */
import app from "../backend/src/index";
import { connectDb } from "../backend/src/db";

/** Vercel Node-runtime handler: (req, res) are plain Node http objects. */
export default async function handler(req: any, res: any): Promise<void> {
  try {
    await connectDb();
  } catch (e) {
    // MongoDB unreachable (wrong MONGODB_URI, Atlas Network Access not
    // allow-listing Vercel's IPs, cluster paused, ...). Answer as JSON in the
    // same `{ error }` shape the Express error handler uses.
    console.error("[serverless] MongoDB connect failed:", e instanceof Error ? e.message : e);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Database unavailable" }));
    }
    return;
  }
  // The Express app is itself a (req, res) handler.
  (app as unknown as (req: unknown, res: unknown) => void)(req, res);
}
