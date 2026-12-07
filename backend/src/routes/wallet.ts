import { Router } from "express";
import { TopUp, Transaction, User, addTransaction, getUserById, type TopupRow } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { badRequest, notFound, round2 } from "../utils";
import { TOPUP_METHODS, isTopupMethod, normaliseMethod, verifyTopupPayment } from "../services/payments";

const router = Router();

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = await getUserById(req.user!.id);
    const txs = await Transaction.find({ user_id: user!.id }).sort({ created_at: -1 }).lean();
    res.json({
      balance: round2(user!.balance),
      transactions: txs.map((t) => ({ id: t.id, type: t.type, amount: t.amount, desc: t.description, date: t.created_at })),
    });
  } catch (e) {
    next(e);
  }
});

router.post("/topup", requireAuth, async (req: AuthedRequest, res, next) => {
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
    await TopUp.create(topup);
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
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    if (topup.status !== "pending") throw badRequest("Top-up has already been confirmed");
    // Demo simulation: in production verifyTopupPayment() would check the
    // on-chain transaction / gateway webhook before crediting.
    const verified = await verifyTopupPayment(topup.id);
    if (!verified) throw badRequest("Payment could not be verified");
    const now = Date.now();
    // Confirm atomically: only a still-pending top-up can be confirmed, so a
    // double-confirm can never credit twice.
    const confirmed = await TopUp.findOneAndUpdate(
      { id: topup.id, status: "pending" },
      { $set: { status: "confirmed", confirmed_at: now } },
      { returnDocument: "after" },
    ).lean();
    if (!confirmed) throw badRequest("Top-up has already been confirmed");
    const user = await User.findOneAndUpdate(
      { id: req.user!.id },
      { $inc: { balance: topup.amount } },
      { returnDocument: "after" },
    ).lean();
    const balance = round2(user!.balance);
    await addTransaction(user!.id, "topup", topup.amount, `Top-up via ${TOPUP_METHODS[topup.method as keyof typeof TOPUP_METHODS]?.label || topup.method} (demo)`);
    res.json({ id: topup.id, status: "confirmed", amount: topup.amount, balance });
  } catch (e) {
    next(e);
  }
});

router.get("/topup/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    res.json({ id: topup.id, amount: topup.amount, method: topup.method, address: topup.address, status: topup.status, createdAt: topup.created_at, confirmedAt: topup.confirmed_at });
  } catch (e) {
    next(e);
  }
});

export default router;
