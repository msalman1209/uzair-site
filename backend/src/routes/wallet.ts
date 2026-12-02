import { Router } from "express";
import { db, addTransaction, getUserById, type TopupRow, type TxRow } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { badRequest, newId, notFound, round2 } from "../utils";
import { TOPUP_METHODS, isTopupMethod, normaliseMethod, verifyTopupPayment } from "../services/payments";

const router = Router();

router.get("/", requireAuth, (req: AuthedRequest, res) => {
  const user = getUserById(req.user!.id)!;
  const txs = db.prepare("SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as unknown as TxRow[];
  res.json({
    balance: round2(user.balance),
    transactions: txs.map((t) => ({ id: t.id, type: t.type, amount: t.amount, desc: t.description, date: t.created_at })),
  });
});

router.post("/topup", requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const { amount, method } = req.body || {};
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 1) throw badRequest("Top-up amount must be at least $1.00");
    const m = isTopupMethod(method) ? method : normaliseMethod(String(method || ""));
    if (!m) throw badRequest("method must be USDT_TRC20, BTC or ETH");
    // Demo: the deposit address is a fixed demo address. A real gateway would
    // generate a fresh address per top-up here (see services/payments.ts).
    const topup: TopupRow = {
      id: `tp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user_id: req.user!.id,
      amount: round2(value),
      method: m,
      address: TOPUP_METHODS[m].address,
      status: "pending",
      created_at: Date.now(),
      confirmed_at: null,
    };
    db.prepare("INSERT INTO topups (id, user_id, amount, method, address, status, created_at, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      topup.id, topup.user_id, topup.amount, topup.method, topup.address, topup.status, topup.created_at, topup.confirmed_at,
    );
    res.status(201).json({
      id: topup.id,
      amount: topup.amount,
      method: topup.method,
      methodLabel: TOPUP_METHODS[m].label,
      address: topup.address,
      status: topup.status,
      createdAt: topup.created_at,
      demo: true,
      note: "Demo top-up: no real payment is processed. Confirm it to simulate the payment arriving.",
    });
  } catch (e) {
    next(e);
  }
});

router.post("/topup/:id/confirm", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const topup = db.prepare("SELECT * FROM topups WHERE id = ?").get(req.params.id) as unknown as TopupRow | undefined;
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    if (topup.status !== "pending") throw badRequest("Top-up has already been confirmed");
    // Demo simulation: in production verifyTopupPayment() would check the
    // on-chain transaction / gateway webhook before crediting.
    const verified = await verifyTopupPayment(topup.id);
    if (!verified) throw badRequest("Payment could not be verified");
    const now = Date.now();
    db.prepare("UPDATE topups SET status = 'confirmed', confirmed_at = ? WHERE id = ?").run(now, topup.id);
    const user = getUserById(req.user!.id)!;
    const balance = round2(user.balance + topup.amount);
    db.prepare("UPDATE users SET balance = ? WHERE id = ?").run(balance, user.id);
    addTransaction(user.id, "topup", topup.amount, `Top-up via ${TOPUP_METHODS[topup.method as keyof typeof TOPUP_METHODS]?.label || topup.method} (demo)`);
    res.json({ id: topup.id, status: "confirmed", amount: topup.amount, balance });
  } catch (e) {
    next(e);
  }
});

router.get("/topup/:id", requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const topup = db.prepare("SELECT * FROM topups WHERE id = ?").get(req.params.id) as unknown as TopupRow | undefined;
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    res.json({ id: topup.id, amount: topup.amount, method: topup.method, address: topup.address, status: topup.status, createdAt: topup.created_at, confirmedAt: topup.confirmed_at });
  } catch (e) {
    next(e);
  }
});

export default router;
