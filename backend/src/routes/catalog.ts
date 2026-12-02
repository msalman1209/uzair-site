import { Router } from "express";
import { CATEGORIES, COUNTRIES, SERVICES, SERVERS } from "../data/catalog";

const router = Router();

router.get("/", (_req, res) => {
  res.json({
    servers: SERVERS,
    services: SERVICES,
    categories: CATEGORIES,
    countries: COUNTRIES,
    priceFormula: "price = max(0.10, round2(service.base * server.priceMult * country.mult))",
  });
});

export default router;
