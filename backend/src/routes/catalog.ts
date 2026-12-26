import { Router } from "express";
import { badRequest } from "../utils";
import { canonicalServerId } from "../servers";
import {
  getCatalogResponse,
  normalizeCardType,
  normalizeValidity,
  pricingService,
} from "../services/pricing";

const router = Router();

/**
 * GET /api/catalog — our server products (All in One + LTR 1/LTR 2/STR 1/
 * STR 2/Global OTP) plus, per server, the provider-derived dynamic
 * services/countries/offer variants with customer prices in USD, stock
 * and capabilities (see services/pricing.ts). Offers are cached
 * server-side; provider cost, currency, markup, FX rate and item
 * references are never included. An unavailable server has empty
 * services/countries/offers.
 */
router.get("/", async (_req, res, next) => {
  try {
    res.json(await getCatalogResponse());
  } catch (e) {
    next(e);
  }
});

/**
 * GET /api/catalog/prefixes?serverId=&offerId=&serviceId=&countryCode=
 * Prefix/area-code options with provider stock for one offer, enriched
 * with city/state/ZIP-prefix reference data (search/filter is frontend).
 * {supported, note, prefixes:[{prefix, areaCode, city, state,
 * zipPrefixes, stock}]} — supported=false with an honest note when the
 * provider/server cannot supply prefix options.
 */
router.get("/prefixes", async (req, res, next) => {
  try {
    const serverId = typeof req.query.serverId === "string" ? req.query.serverId : "";
    if (!canonicalServerId(serverId)) throw badRequest("Unknown server");
    const cardType = normalizeCardType(req.query.cardType);
    if (cardType === null) throw badRequest("Unknown card type");
    const validity = normalizeValidity(req.query.validity);
    if (validity === null) throw badRequest("Unknown validity option");
    res.json(
      await pricingService.getPrefixes({
        serverId,
        offerId: typeof req.query.offerId === "string" ? req.query.offerId : undefined,
        serviceId: typeof req.query.serviceId === "string" ? req.query.serviceId : undefined,
        countryCode: typeof req.query.countryCode === "string" ? req.query.countryCode : undefined,
        cardType,
        validity,
      }),
    );
  } catch (e) {
    next(e);
  }
});

export default router;
