import { Router } from "express";
import { getCatalogResponse } from "../services/pricing";

const router = Router();

/**
 * GET /api/catalog — servers/services/categories/countries plus per-server
 * customer prices in USD (see services/pricing.ts). Live provider prices
 * are cached server-side; provider cost and markup are never included.
 * A null price means that service/country is unavailable on that server.
 */
router.get("/", async (_req, res, next) => {
  try {
    res.json(await getCatalogResponse());
  } catch (e) {
    next(e);
  }
});

export default router;
