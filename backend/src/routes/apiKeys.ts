import { Router } from "express";
import { User, getUserById } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { maskApiKey, randomApiKey } from "../utils";

const router = Router();

/**
 * API keys: new users start with NO key. POST /generate creates one only
 * when none exists (returns the existing key otherwise — use /regenerate
 * to replace it). POST /revoke deletes the key; the old key then fails
 * the public API immediately.
 */
function keyPayload(key: string | null | undefined) {
  if (!key) return { key: null, masked: null, prefix: null, hasKey: false };
  return { key, masked: maskApiKey(key), prefix: key.slice(0, 8), hasKey: true };
}

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = await getUserById(req.user!.id);
    res.json(keyPayload(user?.api_key));
  } catch (e) {
    next(e);
  }
});

router.post("/generate", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const key = randomApiKey();
    // Atomic create-if-none: only set when currently null/missing.
    const updated = await User.findOneAndUpdate(
      { id: req.user!.id, $or: [{ api_key: null }, { api_key: { $exists: false } }] },
      { $set: { api_key: key } },
      { returnDocument: "after" },
    ).lean();
    if (updated) return res.json(keyPayload(key));
    const user = await getUserById(req.user!.id);
    res.json(keyPayload(user?.api_key));
  } catch (e) {
    next(e);
  }
});

router.post("/regenerate", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const key = randomApiKey();
    await User.updateOne({ id: req.user!.id }, { $set: { api_key: key } });
    res.json(keyPayload(key));
  } catch (e) {
    next(e);
  }
});

router.post("/revoke", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await User.updateOne({ id: req.user!.id }, { $set: { api_key: null } });
    res.json({ key: null, masked: null, prefix: null, hasKey: false });
  } catch (e) {
    next(e);
  }
});

export default router;
