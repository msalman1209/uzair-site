import { Router } from "express";
import { TopUp, Transaction, User, addTransaction, getUserById, type TopupRow } from "../db";
import { requireAdminKey, requireAuth, type AuthedRequest } from "../middleware/auth";
import { badRequest, notFound, round2 } from "../utils";
import { getConfiguredMethods, getMethodInfo, isTopupMethod, normaliseMethod } from "../services/payments";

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

/** Deposit methods with a real receiving address configured (env). */
router.get("/methods", requireAuth, async (_req, res, next) => {
  try {
    res.json({ methods: getConfiguredMethods() });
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
    const info = getMethodInfo(m);
    if (!info) throw badRequest(`${m} top-ups are not set up yet — the operator has not added a receiving address for it`);
    const topup: TopupRow = {
      id: `tp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user_id: req.user!.id,
      amount: round2(value),
      method: m,
      address: info.address,
      status: "pending",
      tx_ref: null,
      created_at: Date.now(),
      confirmed_at: null,
    };
    await TopUp.create(topup);
    res.status(201).json({
      id: topup.id,
      amount: topup.amount,
      method: topup.method,
      methodLabel: info.label,
      address: topup.address,
      status: topup.status,
      createdAt: topup.created_at,
      note: "Send the payment to the address above, then submit it for verification. Your balance is credited only after the operator checks the payment.",
    });
  } catch (e) {
    next(e);
  }
});

/**
 * User submits "I have paid" (optionally with the transaction hash/reference).
 * This does NOT credit anything — it only records the submission so the
 * operator can verify the payment and approve it. Re-submitting with a
 * corrected reference is allowed while still pending.
 */
router.post("/topup/:id/confirm", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    if (topup.status !== "pending") throw badRequest("Top-up has already been decided");
    const txRef = typeof (req.body || {}).txRef === "string" ? (req.body.txRef as string).trim().slice(0, 128) : "";
    const updated = await TopUp.findOneAndUpdate(
      { id: topup.id, status: "pending" },
      { $set: { tx_ref: txRef || topup.tx_ref } },
      { returnDocument: "after" },
    ).lean();
    res.json({
      id: topup.id,
      status: "pending",
      amount: topup.amount,
      txRef: updated?.tx_ref || null,
      message: "Submitted for verification — your balance will be credited after the payment is checked.",
    });
  } catch (e) {
    next(e);
  }
});

/** Operator: approve a verified payment — this is the ONLY step that credits the balance. */
router.post("/topup/:id/approve", requireAdminKey, async (req, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup) throw notFound("Top-up not found");
    if (topup.status !== "pending") throw badRequest("Top-up has already been decided");
    const now = Date.now();
    // Confirm atomically: only a still-pending top-up can be approved, so a
    // double-approve can never credit twice.
    const confirmed = await TopUp.findOneAndUpdate(
      { id: topup.id, status: "pending" },
      { $set: { status: "confirmed", confirmed_at: now } },
      { returnDocument: "after" },
    ).lean();
    if (!confirmed) throw badRequest("Top-up has already been decided");
    const user = await User.findOneAndUpdate(
      { id: topup.user_id },
      { $inc: { balance: topup.amount } },
      { returnDocument: "after" },
    ).lean();
    const balance = round2(user!.balance);
    const label = isTopupMethod(topup.method) ? getMethodInfo(topup.method)?.label : null;
    await addTransaction(
      topup.user_id,
      "topup",
      topup.amount,
      `Top-up via ${label || topup.method} (verified)`,
    );
    res.json({ id: topup.id, status: "confirmed", amount: topup.amount, balance });
  } catch (e) {
    next(e);
  }
});

/** Operator: reject a top-up (payment not found / wrong amount). No credit. */
router.post("/topup/:id/reject", requireAdminKey, async (req, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup) throw notFound("Top-up not found");
    if (topup.status !== "pending") throw badRequest("Top-up has already been decided");
    await TopUp.findOneAndUpdate(
      { id: topup.id, status: "pending" },
      { $set: { status: "rejected" } },
    );
    res.json({ id: topup.id, status: "rejected", amount: topup.amount });
  } catch (e) {
    next(e);
  }
});

/** Operator: queue of top-ups waiting for verification, with user + reference. */
router.get("/topups/pending", requireAdminKey, async (_req, res, next) => {
  try {
    const pending = await TopUp.find({ status: "pending" }).sort({ created_at: 1 }).lean();
    const rows = await Promise.all(
      pending.map(async (t) => {
        const user = await getUserById(t.user_id);
        return {
          id: t.id,
          amount: t.amount,
          method: t.method,
          address: t.address,
          txRef: t.tx_ref,
          userEmail: user?.email || t.user_id,
          createdAt: t.created_at,
        };
      }),
    );
    res.json({ pending: rows });
  } catch (e) {
    next(e);
  }
});

router.get("/topup/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    res.json({
      id: topup.id,
      amount: topup.amount,
      method: topup.method,
      address: topup.address,
      status: topup.status,
      txRef: topup.tx_ref,
      createdAt: topup.created_at,
      confirmedAt: topup.confirmed_at,
    });
  } catch (e) {
    next(e);
  }
});

export default router;
