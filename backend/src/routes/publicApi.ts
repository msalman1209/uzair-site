import crypto from "node:crypto";
import { Router, type NextFunction, type Response } from "express";
import { Activation, cleanRow, getUserById, type ActivationRow } from "../db";
import { requireApiKey, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, notFound, round2 } from "../utils";
import { refreshActivation, refreshAndPublic } from "../services/activations";
import { cancelActivation, ownActivation, performBuy, publicOrder } from "../services/orders";
import { getCatalogResponse } from "../services/pricing";
import { canonicalServerId } from "../servers";

const router = Router();

/**
 * Public API /api/v1 (X-API-Key auth, 60 requests/minute per key).
 * Customer prices only — provider cost, markup, FX and provider item
 * references are never included (catalog services/offers are already
 * stripped server-side; see services/pricing.ts).
 */

const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const buckets = new Map<string, { windowStart: number; count: number }>();

function rateLimit(req: AuthedRequest, res: Response, next: NextFunction) {
  const key =
    (req.headers["x-api-key"] as string | undefined) ||
    (req.query.api_key as string | undefined) ||
    (req.query.key as string | undefined) ||
    "";
  // Bucket by key hash — the raw key is never stored or logged.
  const bucketId = crypto.createHash("sha256").update(key).digest("hex");
  const now = Date.now();
  let bucket = buckets.get(bucketId);
  if (!bucket || now - bucket.windowStart >= RATE_WINDOW_MS) {
    bucket = { windowStart: now, count: 0 };
    buckets.set(bucketId, bucket);
  }
  bucket.count++;
  const resetSeconds = Math.max(1, Math.ceil((bucket.windowStart + RATE_WINDOW_MS - now) / 1000));
  res.setHeader("X-RateLimit-Limit", String(RATE_LIMIT));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, RATE_LIMIT - bucket.count)));
  res.setHeader("X-RateLimit-Reset", String(Math.floor((bucket.windowStart + RATE_WINDOW_MS) / 1000)));
  if (bucket.count > RATE_LIMIT) {
    res.setHeader("Retry-After", String(resetSeconds));
    return next(new ApiError(429, "Rate limit exceeded — 60 requests per minute per API key"));
  }
  // Opportunistic cleanup so the map cannot grow unbounded.
  if (buckets.size > 10_000) {
    for (const [id, b] of buckets) if (now - b.windowStart >= RATE_WINDOW_MS) buckets.delete(id);
  }
  next();
}

const api = [requireApiKey, rateLimit];

router.get("/api/v1/balance", ...api, async (req: AuthedRequest, res, next) => {
  try {
    const user = await getUserById(req.user!.id);
    res.json({ balance: round2(user!.balance), currency: "USD" });
  } catch (e) {
    next(e);
  }
});

router.get("/api/v1/servers", ...api, async (_req, res, next) => {
  try {
    const catalog = await getCatalogResponse();
    const servers = catalog.servers.map((def) => {
      const entry = catalog.catalog.servers[def.id];
      return {
        ...def,
        available: entry?.available ?? false,
        serviceCount: entry?.serviceCount ?? 0,
        countryCount: entry?.countryCount ?? 0,
      };
    });
    res.json({ servers });
  } catch (e) {
    next(e);
  }
});

/** GET /api/v1/services?server=ltr1 (default all-in-one) — customer prices only. */
router.get("/api/v1/services", ...api, async (req, res, next) => {
  try {
    const raw = typeof req.query.server === "string" && req.query.server ? req.query.server : "all-in-one";
    const server = canonicalServerId(raw);
    if (!server) throw badRequest("Unknown server");
    const catalog = await getCatalogResponse();
    const entry = catalog.catalog.servers[server];
    const def = catalog.servers.find((s) => s.id === server);
    res.json({
      server,
      serverName: def?.name ?? server,
      available: entry?.available ?? false,
      services: entry?.services ?? [],
      offers: entry?.offers ?? [],
    });
  } catch (e) {
    next(e);
  }
});

/** POST /api/v1/orders — same body as POST /api/numbers/buy. */
router.post("/api/v1/orders", ...api, async (req: AuthedRequest, res, next) => {
  try {
    const result = await performBuy(req.user!, req.body || {});
    const orders = result.activations.map(publicOrder);
    res.status(201).json({
      order: orders[0],
      orders,
      activations: orders,
      requestedQuantity: result.requestedQuantity,
      fulfilledQuantity: result.fulfilledQuantity,
      chargedTotal: result.chargedTotal,
      unitPrice: result.unitPrice,
      partialFailure: result.partialFailure,
      balance: result.balance,
    });
  } catch (e) {
    next(e);
  }
});

router.get("/api/v1/orders/:id", ...api, async (req: AuthedRequest, res, next) => {
  try {
    const row = await ownActivation(req.user!.id, req.params.id);
    res.json({ order: publicOrder(row) });
  } catch (e) {
    next(e);
  }
});

router.post("/api/v1/orders/:id/cancel", ...api, async (req: AuthedRequest, res, next) => {
  try {
    const { activation, balance } = await cancelActivation(req.user!, req.params.id);
    res.json({ order: publicOrder(activation), balance });
  } catch (e) {
    next(e);
  }
});

/** GET /api/v1/numbers (existing) */
router.get("/api/v1/numbers", ...api, async (req: AuthedRequest, res, next) => {
  try {
    const docs = await Activation.find({ user_id: req.user!.id }).sort({ created_at: -1 }).lean();
    res.json({ numbers: await Promise.all(docs.map((d) => refreshAndPublic(cleanRow<ActivationRow>(d)!))) });
  } catch (e) {
    next(e);
  }
});

/** GET /api/v1/numbers/:id/sms (existing) — code is null until received. */
router.get("/api/v1/numbers/:id/sms", ...api, async (req: AuthedRequest, res, next) => {
  try {
    const doc = await Activation.findOne({ id: req.params.id }).lean();
    if (!doc || doc.user_id !== req.user!.id) throw notFound("Number not found");
    const fresh = await refreshActivation(cleanRow<ActivationRow>(doc)!);
    res.json({
      id: fresh.id,
      number: fresh.number,
      service: fresh.service,
      status: fresh.status,
      rawStatus: fresh.status,
      code: fresh.code,
    });
  } catch (e) {
    next(e);
  }
});

/**
 * Per-number shareable link: GET /a/<token> (no auth — the random token is
 * the secret). Rotated on transfer, so the sender's old link stops working.
 */
router.get("/a/:token", async (req, res, next) => {
  try {
    const doc = await Activation.findOne({ api_token: req.params.token }).lean();
    if (!doc) throw notFound("Link not found");
    const fresh = await refreshActivation(cleanRow<ActivationRow>(doc)!);
    res.json({ number: fresh.number, service: fresh.service, status: fresh.status, code: fresh.code });
  } catch (e) {
    next(e);
  }
});

export default router;
