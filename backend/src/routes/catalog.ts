import { Router } from "express";
import { getCatalogResponse } from "../services/pricing";

const router = Router();

/**
 * GET /api/catalog — our four server products plus, per server, the
 * provider-derived dynamic services/countries/offers with customer prices
 * in USD and stock (see services/pricing.ts). Offers are cached
 * server-side; provider cost, markup and item references are never
 * included. An unavailable server has empty services/countries/offers.
 */
router.get("/", async (_req, res, next) => {
  try {
    res.json(await getCatalogResponse());
  } catch (e) {
    next(e);
  }
});

export default router;
