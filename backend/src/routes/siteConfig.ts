import { Router } from "express";
import { config } from "../config";

const router = Router();

/**
 * GET /api/site-config (public) — dashboard banner + support link from env.
 * bannerText "" = banner hidden; supportTelegramUrl null = not set up.
 */
router.get("/", (_req, res) => {
  res.json({
    bannerText: config.dashboardBannerText || "",
    supportTelegramUrl: config.supportTelegramUrl.trim() || null,
  });
});

export default router;
