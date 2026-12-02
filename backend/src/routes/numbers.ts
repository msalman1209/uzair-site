import { Router } from "express";
import { config } from "../config";
import { db, addTransaction, getUserById, publicActivation, type ActivationRow } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, newId, notFound, randomToken, round2 } from "../utils";
import { COUNTRIES, SERVICES, priceFor, randomNumber, serverById } from "../data/catalog";
import { refreshActivation, refreshAndPublic } from "../services/activations";
import { smsProvider } from "../services/smsProvider";

const router = Router();
const AUTO_DELIVER_MS = 7000;
const EXPIRY_MS = 20 * 60 * 1000;

function ownActivation(req: AuthedRequest, id: string): ActivationRow {
  const row = db.prepare("SELECT * FROM activations WHERE id = ?").get(id) as unknown as ActivationRow | undefined;
  if (!row || row.user_id !== req.user!.id) throw notFound("Number not found");
  return refreshActivation(row);
}

router.post("/buy", (req: AuthedRequest, res, next) => {
  try {
    const { service, countryCode, serverId } = req.body || {};
    const svc = SERVICES.find((s) => s.name === service);
    if (!svc) throw badRequest("Unknown service");
    const country = COUNTRIES.find((c) => c.code === countryCode);
    if (!country) throw badRequest("Unknown country");
    if (typeof serverId !== "string" || !["real-sim", "api", "area-code", "global"].includes(serverId))
      throw badRequest("Unknown server");
    const server = serverById(serverId);
    // Price is always computed server-side — the client's price is ignored.
    const price = priceFor(svc, server, country);
    const user = getUserById(req.user!.id)!;
    if (round2(user.balance) < price)
      throw new ApiError(402, `Insufficient balance — this number costs $${price.toFixed(2)} and your balance is $${user.balance.toFixed(2)}`);
    const now = Date.now();
    const token = randomToken(10);
    const activation: ActivationRow = {
      id: `act-${now}-${Math.random().toString(36).slice(2, 8)}`,
      user_id: user.id,
      service: svc.name,
      country: country.name,
      country_code: country.code,
      server: server.id,
      server_name: server.name,
      number: randomNumber(country),
      price,
      status: "listening",
      code: null,
      created_at: now,
      expires_at: now + EXPIRY_MS,
      api_link: `${config.backendPublicUrl}/a/${token}`,
      api_token: token,
      refundable: server.refundable ? 1 : 0,
    };
    db.prepare(
      "INSERT INTO activations (id, user_id, service, country, country_code, server, server_name, number, price, status, code, created_at, expires_at, api_link, api_token, refundable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      activation.id, activation.user_id, activation.service, activation.country, activation.country_code,
      activation.server, activation.server_name, activation.number, activation.price, activation.status,
      activation.code, activation.created_at, activation.expires_at, activation.api_link, activation.api_token,
      activation.refundable,
    );
    db.prepare("UPDATE users SET balance = ? WHERE id = ?").run(round2(user.balance - price), user.id);
    addTransaction(user.id, "purchase", -price, `${svc.name} number (${server.name})`);
    // Referral: 5% of the spend goes to the referrer (if this user was referred).
    if (user.referred_by) {
      const commission = round2(price * 0.05);
      const referrer = getUserById(user.referred_by);
      if (referrer && commission > 0) {
        db.prepare("UPDATE users SET balance = ? WHERE id = ?").run(round2(referrer.balance + commission), referrer.id);
        db.prepare("UPDATE referrals SET earned = earned + ? WHERE referred_user_id = ?").run(commission, user.id);
        addTransaction(referrer.id, "referral", commission, `Referral commission — ${user.email} bought ${svc.name}`);
      }
    }
    res.status(201).json({ activation: publicActivation(activation), autoDeliverInMs: AUTO_DELIVER_MS });
  } catch (e) {
    next(e);
  }
});

router.get("/", (req: AuthedRequest, res) => {
  const rows = db.prepare("SELECT * FROM activations WHERE user_id = ? ORDER BY created_at DESC").all(req.user!.id) as unknown as ActivationRow[];
  res.json({ activations: rows.map(refreshAndPublic) });
});

router.get("/:id", (req: AuthedRequest, res, next) => {
  try {
    res.json({ activation: publicActivation(ownActivation(req, req.params.id)) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/cancel", (req: AuthedRequest, res, next) => {
  try {
    const row = ownActivation(req, req.params.id);
    if (row.status !== "listening" || row.code) throw badRequest("Only a listening number with no code received can be cancelled");
    if (!row.refundable) throw badRequest(`${row.server_name} numbers are non-refundable, so this activation cannot be cancelled`);
    db.prepare("UPDATE activations SET status = 'cancelled' WHERE id = ?").run(row.id);
    const user = getUserById(req.user!.id)!;
    db.prepare("UPDATE users SET balance = ? WHERE id = ?").run(round2(user.balance + row.price), user.id);
    addTransaction(user.id, "refund", row.price, `Refund — ${row.service} number cancelled`);
    const fresh = db.prepare("SELECT * FROM activations WHERE id = ?").get(row.id) as unknown as ActivationRow;
    res.json({ activation: publicActivation(fresh), balance: round2(user.balance + row.price) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/simulate-sms", async (req: AuthedRequest, res, next) => {
  try {
    const row = ownActivation(req, req.params.id);
    if (row.status !== "listening") throw badRequest("Code can only be simulated for a listening number");
    // Demo: the simulated provider generates the code. A real provider would
    // poll its API / receive a webhook here instead.
    const code = await smsProvider.sendCode(row.id);
    db.prepare("UPDATE activations SET status = 'received', code = ? WHERE id = ?").run(code, row.id);
    const fresh = db.prepare("SELECT * FROM activations WHERE id = ?").get(row.id) as unknown as ActivationRow;
    res.json({ activation: publicActivation(fresh) });
  } catch (e) {
    next(e);
  }
});

export default router;
