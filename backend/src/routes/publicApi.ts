import { Router } from "express";
import { Activation, cleanRow, type ActivationRow } from "../db";
import { requireApiKey, type AuthedRequest } from "../middleware/auth";
import { notFound } from "../utils";
import { refreshActivation, refreshAndPublic } from "../services/activations";

const router = Router();

/** Public API (API-key auth): GET /api/v1/numbers */
router.get("/api/v1/numbers", requireApiKey, async (req: AuthedRequest, res, next) => {
  try {
    const docs = await Activation.find({ user_id: req.user!.id }).sort({ created_at: -1 }).lean();
    res.json({ numbers: await Promise.all(docs.map((d) => refreshAndPublic(cleanRow<ActivationRow>(d)!))) });
  } catch (e) {
    next(e);
  }
});

/** Public API (API-key auth): GET /api/v1/numbers/:id/sms — number + code (null until received). */
router.get("/api/v1/numbers/:id/sms", requireApiKey, async (req: AuthedRequest, res, next) => {
  try {
    const doc = await Activation.findOne({ id: req.params.id }).lean();
    if (!doc || doc.user_id !== req.user!.id) throw notFound("Number not found");
    const fresh = await refreshActivation(cleanRow<ActivationRow>(doc)!);
    res.json({ id: fresh.id, number: fresh.number, service: fresh.service, status: fresh.status, code: fresh.code });
  } catch (e) {
    next(e);
  }
});

/**
 * Per-number shareable link: GET /a/<token> (no auth — the random token is the secret).
 * This is what Activation.apiLink points to. Returns the number's latest code.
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
