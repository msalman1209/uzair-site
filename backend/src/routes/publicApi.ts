import { Router } from "express";
import { db, type ActivationRow } from "../db";
import { requireApiKey, type AuthedRequest } from "../middleware/auth";
import { notFound } from "../utils";
import { refreshActivation, refreshAndPublic } from "../services/activations";

const router = Router();

/** Public API (API-key auth): GET /api/v1/numbers */
router.get("/api/v1/numbers", requireApiKey, async (req: AuthedRequest, res) => {
  const rows = db.prepare("SELECT * FROM activations WHERE user_id = ? ORDER BY created_at DESC").all(req.user!.id) as unknown as ActivationRow[];
  res.json({ numbers: await Promise.all(rows.map(refreshAndPublic)) });
});

/** Public API (API-key auth): GET /api/v1/numbers/:id/sms — number + code (null until received). */
router.get("/api/v1/numbers/:id/sms", requireApiKey, async (req: AuthedRequest, res, next) => {
  try {
    const row = db.prepare("SELECT * FROM activations WHERE id = ?").get(req.params.id) as unknown as ActivationRow | undefined;
    if (!row || row.user_id !== req.user!.id) throw notFound("Number not found");
    const fresh = await refreshActivation(row);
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
    const row = db.prepare("SELECT * FROM activations WHERE api_token = ?").get(req.params.token) as unknown as ActivationRow | undefined;
    if (!row) throw notFound("Link not found");
    const fresh = await refreshActivation(row);
    res.json({ number: fresh.number, service: fresh.service, status: fresh.status, code: fresh.code });
  } catch (e) {
    next(e);
  }
});

export default router;
