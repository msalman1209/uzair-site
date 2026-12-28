import { Router } from "express";
import { TopUp, Transaction, getUserById, type TopupRow } from "../db";
import { requireAdminKey, requireAuth, requireCronOrAdminKey, type AuthedRequest } from "../middleware/auth";
import { badRequest, notFound, round2 } from "../utils";
import {
  getAllMethods, getMethod, isOfferedMethod, isTopupMethod, methodLabel, normaliseMethod,
} from "../services/payments";
import {
  allocateExactAmount, checkPendingTopups, creditTopup, maybeCheckTopups,
} from "../services/topupWatcher";
import { config } from "../config";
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
    exactAmount: t.exact_amount ?? null,
    autoDetect: !!t.auto_detect,
    expiresAt: t.expires_at ?? null,
    txHash: t.tx_hash ?? null,
    detectedAt: t.detected_at ?? null,
    confirmations: t.confirmations ?? null,
  };
}

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    // Opportunistic auto-detection (throttled) so a just-confirmed payment
    // shows up in this response — also what makes it work on serverless.
    await maybeCheckTopups();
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
    // History = transactions + undecided top-ups. Confirmed top-ups
    // already have a topup transaction from crediting, so they appear once.
    const history = [
      ...transactions,
      ...topups
        .filter((t) => t.status !== "confirmed")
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

/** Offered deposit methods: USDT only (BEP20, + TRC20 when configured). */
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
    if (!isOfferedMethod(m)) throw badRequest("Only USDT top-ups are accepted.");
    const info = getMethod(m);
    const value = Number(amount);
    if (!Number.isFinite(value) || value < info.minAmount)
      throw badRequest(`Top-up amount must be at least $${info.minAmount.toFixed(2)} for ${info.label}`);
    if (!info.available || !info.address)
      throw badRequest(info.unavailableReason || `${info.label} top-ups are not set up yet`);
    const now = Date.now();
    const autoDetect = info.autoDetect;
    // Auto-detect invoices carry a unique exact amount; allocation races
    // are settled by the partial unique index — retry with a new suffix.
    for (let attempt = 0; ; attempt++) {
      const topup: TopupRow = {
        id: `tp-${now}-${Math.random().toString(36).slice(2, 8)}`,
        user_id: req.user!.id,
        amount: round2(value),
        method: m,
        address: info.address,
        status: "pending",
        tx_ref: null,
        created_at: now,
        confirmed_at: null,
        exact_amount: autoDetect ? await allocateExactAmount(m, info.address, round2(value)) : null,
        auto_detect: autoDetect,
        expires_at: autoDetect ? now + config.topupExpiryMinutes * 60_000 : null,
        tx_hash: null,
        detected_at: null,
        confirmations: null,
      };
      try {
        await TopUp.create(topup);
        res.status(201).json({
          ...publicTopup(topup),
          note: autoDetect
            ? `Send exactly ${topup.exact_amount} ${info.asset} to the address above within ${config.topupExpiryMinutes} minutes. It is detected automatically and $${topup.amount.toFixed(2)} is credited to your balance once the payment confirms — no need to submit anything. Sending a different amount cannot be auto-credited and goes to manual verification.`
            : "Send the payment to the address above, then submit it for verification. Your balance is credited only after the operator checks the payment.",
        });
        return;
      } catch (e) {
        if ((e as { code?: number }).code === 11000 && attempt < 9) continue;
        throw e;
      }
    }
  } catch (e) {
    next(e);
  }
});

/**
 * User submits "I have paid" (optionally with the transaction hash).
 * For auto-detect invoices this also triggers an immediate chain check;
 * crediting still only happens on a confirmed exact-amount match (or
 * operator approval for manual/unmatched payments).
 */
router.post("/topup/:id/confirm", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    if (!["pending", "detected", "expired"].includes(topup.status)) throw badRequest("Top-up has already been decided");
    const txRef = typeof (req.body || {}).txRef === "string" ? (req.body.txRef as string).trim().slice(0, 128) : "";
    const updated = await TopUp.findOneAndUpdate(
      { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
      { $set: { tx_ref: txRef || topup.tx_ref } },
      { returnDocument: "after" },
    ).lean();
    if (!updated) throw badRequest("Top-up has already been decided");
    if (topup.auto_detect) await maybeCheckTopups();
    const fresh = await TopUp.findOne({ id: topup.id }).lean();
    res.json({
      id: topup.id,
      status: fresh?.status || "pending",
      amount: topup.amount,
      method: topup.method,
      methodLabel: methodLabel(topup.method),
      txRef: updated.tx_ref || null,
      message:
        fresh?.status === "confirmed"
          ? "Payment detected and credited to your balance."
          : topup.auto_detect
            ? "Checking the blockchain — your balance is credited automatically once the exact payment confirms."
            : "Submitted for verification — your balance will be credited after the payment is checked.",
    });
  } catch (e) {
    next(e);
  }
});

/** Operator: approve a verified payment. Shares the atomic credit path
 *  with auto-detection — only one of them can ever credit a top-up. */
router.post("/topup/:id/approve", requireAdminKey, async (req, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup) throw notFound("Top-up not found");
    if (!["pending", "detected", "expired"].includes(topup.status))
      throw badRequest("Top-up has already been decided");
    const credited = await creditTopup(topup as TopupRow, { auto: false });
    if (!credited) throw badRequest("Top-up has already been decided");
    res.json({ id: topup.id, status: "confirmed", amount: topup.amount, balance: credited.balance });
  } catch (e) {
    next(e);
  }
});

/** Operator: reject a top-up (payment not found / wrong amount). No credit. */
router.post("/topup/:id/reject", requireAdminKey, async (req, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup) throw notFound("Top-up not found");
    if (!["pending", "detected", "expired"].includes(topup.status))
      throw badRequest("Top-up has already been decided");
    const rejected = await TopUp.findOneAndUpdate(
      { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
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

/**
 * Force an auto-detection pass now (cron ping for serverless deployments,
 * where the interval watcher cannot run). Vercel Cron sends a GET with
 * `Authorization: Bearer <CRON_SECRET>` (vercel.json crons); the operator /
 * an external scheduler may POST with X-Admin-Key. Idempotent: the watcher
 * credits each on-chain tx at most once, so duplicate cron runs are safe.
 */
const checkPaymentsHandler = async (_req: unknown, res: { json: (b: unknown) => void }, next: (e?: unknown) => void) => {
  try {
    const summary = await checkPendingTopups({ force: true });
    res.json({ ok: true, ...summary });
  } catch (e) {
    next(e);
  }
};
router.get("/check-payments", requireCronOrAdminKey, checkPaymentsHandler as never);
router.post("/check-payments", requireCronOrAdminKey, checkPaymentsHandler as never);

/** Operator queue: everything not yet decided — manual payments plus
 *  auto invoices that are detected/expired/unmatched and need a human. */
router.get("/topups/pending", requireAdminKey, async (_req, res, next) => {
  try {
    const pending = await TopUp.find({ status: { $in: ["pending", "detected", "expired"] } })
      .sort({ created_at: 1 })
      .lean();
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
          exactAmount: t.exact_amount ?? null,
          autoDetect: !!t.auto_detect,
          expiresAt: t.expires_at ?? null,
          txHash: t.tx_hash ?? null,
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
    // Live status polling from the wallet page drives detection too.
    await maybeCheckTopups();
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    res.json(publicTopup(topup as TopupRow));
  } catch (e) {
    next(e);
  }
});

export default router;
