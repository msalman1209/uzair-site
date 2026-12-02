import { Router } from "express";
import { db } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { maskApiKey, randomApiKey } from "../utils";

const router = Router();

function keyPayload(key: string) {
  return { key, masked: maskApiKey(key), prefix: key.slice(0, 8) };
}

router.get("/", requireAuth, (req: AuthedRequest, res) => {
  res.json(keyPayload(req.user!.api_key));
});

router.post("/regenerate", requireAuth, (req: AuthedRequest, res) => {
  const key = randomApiKey();
  db.prepare("UPDATE users SET api_key = ? WHERE id = ?").run(key, req.user!.id);
  res.json(keyPayload(key));
});

export default router;
