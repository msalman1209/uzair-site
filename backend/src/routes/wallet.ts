import { Router } from "express";
import { TopUp, Transaction, User, addTransaction, getUserById, type TopupRow } from "../db";
import { requireAdminKey, requireAuth, type AuthedRequest } from "../middleware/auth";
import { badRequest, notFound, round2 } from "../utils";
import {
  CARD_UNAVAILABLE_REASON, getAllMethods, getMethod, isTopupMethod, methodLabel, normaliseMethod,
} from "../services/payments";
import { createNotification } from "../services/notifications";

const router = Router();

function publicTopup(t: TopupRow) {
  return {
    id: t.id,
    amount: t.amount,
    method: t.method,
    methodLabel: methodLabel(t.method),
    address: t.address,
    status: t.status,
    txRef: t.tx_ref,
    createdAt: t.created_at,
    confirmedAt: t.confirmed_at,
  };
}

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = await getUserById(req.user!.id);
    const [txs, topups] = await Promise.all([
      Transaction.find({ user_id: user!.id }).sort({ created_at: -1 }).lean(),
      TopUp.find({ user_id: user!.id }).sort({ created_at: -1 }).lean(),
    ]);
    const transactions = txs.map((t) => ({
      id: t.id,
      type: t.type,
      amount: t.amount,
      desc: t.description,
      detail: t.description,
      status: "completed",
      date: t.created_at,
    }));
    // History = transactions + pending/rejected top-ups. Confirmed top-ups
    // already have a topup transaction from approval, so they appear once.
    const history = [
      ...transactions,
      ...topups
        .filter((t) => t.status === "pending" || t.status === "rejected")
        .map((t) => ({
          id: t.id,
          type: "topup",
          amount: t.amount,
          desc: `Top-up via ${methodLabel(t.method)}`,
          detail: `Top-up via ${methodLabel(t.method)}`,
          status: t.status,
          date: t.created_at,
        })),
    ].sort((a, b) => b.date - a.date);
    res.json({
      balance: round2(user!.balance),
      transactions,
      topups: topups.map((t) => publicTopup(t as TopupRow)),
      history,
    });
  } catch (e) {
    next(e);
  }
});

/** All 8 deposit methods with honest availability (address only when set). */
router.get("/methods", requireAuth, async (_req, res, next) => {
  try {
    res.json({ methods: getAllMethods() });
  } catch (e) {
    next(e);
  }
});

router.post("/topup", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { amount, method } = req.body || {};
    const m = isTopupMethod(method) ? method : normaliseMethod(String(method || ""));
    if (!m) throw badRequest("Unknown top-up method");
    if (m === "CARD") throw badRequest(CARD_UNAVAILABLE_REASON);
    const info = getMethod(m);
    const value = Number(amount);
    if (!Number.isFinite(value) || value < info.minAmount)
      throw badRequest(`Top-up amount must be at least $${info.minAmount.toFixed(2)} for ${info.label}`);
    if (!info.available || !info.address)
      throw badRequest(info.unavailableReason || `${info.label} top-ups are not set up yet`);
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
      ...publicTopup(topup),
      note: "Send the payment to the address above, then submit it for verification. Your balance is credited only after the operator checks the payment.",
    });
  } catch (e) {
    next(e);
  }
});

/**
 * User submits "I have paid" (optionally with the transaction hash).
 * This does NOT credit anything — the operator verifies and approves.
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
    if (!updated) throw badRequest("Top-up has already been decided");
    res.json({
      id: topup.id,
      status: "pending",
      amount: topup.amount,
      method: topup.method,
      methodLabel: methodLabel(topup.method),
      txRef: updated.tx_ref || null,
      message: "Submitted for verification — your balance will be credited after the payment is checked.",
    });
  } catch (e) {
    next(e);
  }
});

/** Operator: approve a verified payment — the ONLY step that credits. */
router.post("/topup/:id/approve", requireAdminKey, async (req, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup) throw notFound("Top-up not found");
    if (topup.status !== "pending") throw badRequest("Top-up has already been decided");
    const now = Date.now();
    // Atomic: only a still-pending top-up can be approved (no double credit).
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
    await addTransaction(
      topup.user_id,
      "topup",
      topup.amount,
      `Top-up via ${methodLabel(topup.method)} (verified)`,
    );
    await createNotification({
      userId: topup.user_id,
      type: "topup_approved",
      title: "Top-up approved",
      body: `Your $${topup.amount.toFixed(2)} top-up via ${methodLabel(topup.method)} was approved and credited.`,
      href: "/dashboard/wallet",
    });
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
    const rejected = await TopUp.findOneAndUpdate(
      { id: topup.id, status: "pending" },
      { $set: { status: "rejected" } },
      { returnDocument: "after" },
    ).lean();
    if (!rejected) throw badRequest("Top-up has already been decided");
    await createNotification({
      userId: topup.user_id,
      type: "topup_rejected",
      title: "Top-up rejected",
      body: `Your $${topup.amount.toFixed(2)} top-up via ${methodLabel(topup.method)} could not be verified and was rejected. No balance was credited.`,
      href: "/dashboard/wallet",
    });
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
          methodLabel: methodLabel(t.method),
          status: t.status,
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
    res.json(publicTopup(topup as TopupRow));
  } catch (e) {
    next(e);
  }
});

export default router;
