/**
 * Vercel serverless entry point for the Express backend.
 *
 * On Vercel this file becomes the single serverless function behind every
 * `/api/*` request (see vercel.json — all `/api/:path*` rewrites land here).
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
 * Nothing else in the backend needs to change for serverless: there is no
 * in-memory state that must survive between invocations (activations live in
 * MongoDB; the simulated ~7s code delivery is time-based lazy evaluation on
 * read, not a timer), and nothing writes to the filesystem.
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
