import { Router } from "express";
import { User } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { maskApiKey, randomApiKey } from "../utils";

const router = Router();

function keyPayload(key: string) {
  return { key, masked: maskApiKey(key), prefix: key.slice(0, 8) };
}

router.get("/", requireAuth, (req: AuthedRequest, res) => {
  res.json(keyPayload(req.user!.api_key));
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

export default router;
