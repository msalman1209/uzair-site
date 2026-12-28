import { Router } from "express";
import { TopUp, Transaction, getUserById, type TopupRow } from "../db";
import { requireAdminKey, requireAuth, requireCronOrAdminKey, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, notFound, round2 } from "../utils";
import {
  getAllMethods, getMethod, isOfferedMethod, isTopupMethod, maskAddress, methodLabel, normaliseMethod,
  type TopupMethod,
} from "../services/payments";
import {
  allocateExactAmount, checkPendingTopups, creditTopup, exactToUnits4, maybeCheckTopups,
} from "../services/topupWatcher";
import {
  TX_ALREADY_USED_MESSAGE, claimTxHash, findTxOwner, isTxHashShape, normalizeTxHash,
} from "../services/txHash";
import { verifyTxOnChain } from "../services/txVerify";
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
    verificationStatus: t.verification_status ?? "unverified",
    verifiedAmount: t.verified_amount ?? null,
  };
}

const txAlreadyUsed = () => new ApiError(409, TX_ALREADY_USED_MESSAGE, { code: "tx_already_used" });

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
        verification_status: "unverified",
        verified_amount: null,
        verified_recipient: null,
        verified_tx_at: null,
        verified_confirmations: null,
        verification_note: null,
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
 *
 * Tx-reuse protection: a submitted hash is normalized (trim / lower-case
 * / 0x stripped) and can only ever belong to ONE top-up across all
 * accounts — a second submission, on any account or invoice, is refused
 * with "already used" (without revealing who used it). A hash-shaped
 * submission is verified ON-CHAIN (recipient = our wallet, token =
 * USDT, real amount/confirmations/timestamp — the user-typed amount is
 * never trusted):
 *  - exact match to this invoice + confirmed -> claimed + auto-credited
 *    through the same atomic path as the watcher;
 *  - real payment but amount/timing mismatch (or still confirming) ->
 *    claimed + flagged verified-mismatch / verified-match for the admin
 *    queue with the on-chain details; never auto-credited on a mismatch;
 *  - not found / wrong recipient / wrong token / failed tx -> rejected
 *    with an honest message, top-up stays pending for correct proof,
 *    and nothing is claimed.
 * A non-hash reference is claimed as-is (unverified) so the same
 * reference cannot be approved twice; the admin sees it as unverified.
 */
router.post("/topup/:id/confirm", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup || topup.user_id !== req.user!.id) throw notFound("Top-up not found");
    if (!["pending", "detected", "expired"].includes(topup.status)) throw badRequest("Top-up has already been decided");
    const txRef = typeof (req.body || {}).txRef === "string" ? (req.body.txRef as string).trim().slice(0, 128) : "";

    const respond = async (message: string) => {
      const fresh = await TopUp.findOne({ id: topup.id }).lean();
      res.json({
        id: topup.id,
        status: fresh?.status || "pending",
        amount: topup.amount,
        method: topup.method,
        methodLabel: methodLabel(topup.method),
        txRef: fresh?.tx_ref || null,
        verificationStatus: fresh?.verification_status ?? "unverified",
        message,
      });
    };

    if (!txRef) {
      // Plain "I have paid": unchanged flow — watcher check for auto
      // invoices, manual admin queue otherwise.
      if (topup.auto_detect) await maybeCheckTopups();
      const fresh = await TopUp.findOne({ id: topup.id }).lean();
      return await respond(
        fresh?.status === "confirmed"
          ? "Payment detected and credited to your balance."
          : topup.auto_detect
            ? "Checking the blockchain — your balance is credited automatically once the exact payment confirms."
            : "Submitted for verification — your balance will be credited after the payment is checked.",
      );
    }

    const normalized = normalizeTxHash(txRef);
    // This invoice is already bound to a different tx: refuse to re-point
    // it (one invoice, one tx — and that tx is already claimed for it).
    if (topup.tx_hash && normalizeTxHash(topup.tx_hash) !== normalized)
      throw badRequest("A different transaction hash is already recorded for this top-up. If you made another payment, please create a new top-up for it.");
    // Already used by another top-up/account? Refuse without revealing
    // anything about the other account or invoice.
    if (await findTxOwner(normalized, topup.id)) {
      await TopUp.updateOne(
        { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
        { $set: { verification_status: "already-used", verification_note: "Submitted tx hash already belongs to another top-up." } },
      );
      throw txAlreadyUsed();
    }

    if (!isTxHashShape(txRef)) {
      // Non-hash reference: claim it (normalized) so it can never be
      // approved on a second top-up, flag unverified for the admin.
      const claim = await claimTxHash(normalized, topup as TopupRow, "manual");
      if (!claim.ok) throw txAlreadyUsed();
      await TopUp.findOneAndUpdate(
        { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
        { $set: { tx_ref: txRef, verification_status: "unverified", verification_note: "Reference is not a transaction hash — operator must verify manually." } },
        { returnDocument: "after" },
      ).lean();
      if (topup.auto_detect) await maybeCheckTopups();
      const fresh = await TopUp.findOne({ id: topup.id }).lean();
      return await respond(
        fresh?.status === "confirmed"
          ? "Payment detected and credited to your balance."
          : "Submitted for verification — your balance will be credited after the payment is checked.",
      );
    }

    // Hash-shaped: verify on-chain before claiming or crediting anything.
    const verification = await verifyTxOnChain(topup.method as TopupMethod, normalized, topup.address);
    if (verification.kind === "unavailable")
      throw new ApiError(503, "We could not verify this transaction on the blockchain right now. Your top-up is still pending — please try submitting the hash again in a few minutes.", { code: "tx_verify_unavailable" });
    if (verification.kind === "not_found")
      throw badRequest("We could not find this transaction on the blockchain. Please check the hash and the network (USDT on " + methodLabel(topup.method) + "), then submit the correct hash. Your top-up is still pending.");
    if (verification.kind === "wrong_recipient")
      throw badRequest("This transaction was not sent to our deposit address, so it cannot be credited to this top-up. Please submit the hash of the payment you sent to the address shown. Your top-up is still pending.");
    if (verification.kind === "wrong_token")
      throw badRequest("This transaction is not a USDT payment to our deposit address on " + methodLabel(topup.method) + ", so it cannot be credited. Please submit the correct USDT transaction hash. Your top-up is still pending.");
    if (verification.kind === "failed")
      throw badRequest("This transaction failed on the blockchain, so no payment was received. Please make the payment again and submit the new transaction hash. Your top-up is still pending.");

    const tx = verification.tx;
    // Match = real amount equals this invoice's unique exact amount (or
    // the requested amount for manual invoices) AND the payment time is
    // inside the invoice window. Anything else is admin-decided.
    const wantUnits4 = topup.exact_amount
      ? exactToUnits4(topup.exact_amount)
      : BigInt(Math.round(topup.amount * 100)) * BigInt(100);
    const amountMatches = tx.units4 !== null && tx.units4 === wantUnits4;
    const timeMatches =
      tx.timestampMs === null ||
      (tx.timestampMs >= topup.created_at - 60_000 &&
        (topup.expires_at === null || tx.timestampMs <= topup.expires_at));
    const isMatch = amountMatches && timeMatches;

    // Atomic claim — in a simultaneous-submit race exactly one top-up
    // wins; the loser gets "already used" and is never credited.
    const claim = await claimTxHash(normalized, topup as TopupRow, "manual");
    if (!claim.ok) {
      await TopUp.updateOne(
        { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
        { $set: { verification_status: "already-used", verification_note: "Submitted tx hash already belongs to another top-up." } },
      );
      throw txAlreadyUsed();
    }

    const note = !amountMatches
      ? `On-chain amount ${tx.amountUsdt} USDT does not match this invoice (${topup.exact_amount ?? topup.amount.toFixed(4)} USDT).`
      : !timeMatches
        ? "Payment time is outside this invoice's window."
        : tx.confirmed
          ? "Verified on-chain: amount, recipient and timing match this invoice."
          : "Verified on-chain and matches this invoice; waiting for blockchain confirmations.";
    const recorded = await TopUp.findOneAndUpdate(
      { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
      {
        $set: {
          tx_ref: normalized,
          tx_hash: normalized,
          verification_status: isMatch ? "verified-match" : "verified-mismatch",
          verified_amount: tx.amountUsdt,
          verified_recipient: tx.recipient,
          verified_tx_at: tx.timestampMs,
          verified_confirmations: tx.confirmations,
          verification_note: note,
          ...(isMatch && !tx.confirmed && topup.status === "pending"
            ? { status: "detected", detected_at: Date.now(), confirmations: tx.confirmations }
            : {}),
        },
      },
      { returnDocument: "after" },
    ).lean();
    if (!recorded) {
      // Decided (approved/rejected) while we were verifying on-chain.
      const fresh = await TopUp.findOne({ id: topup.id }).lean();
      if (fresh?.status === "confirmed") return await respond("Payment detected and credited to your balance.");
      throw badRequest("Top-up has already been decided");
    }

    if (isMatch && tx.confirmed && config.topupAutoDetect && topup.auto_detect) {
      const credited = await creditTopup(recorded as TopupRow, { txHash: normalized, auto: true });
      if (credited) return await respond("Payment verified on-chain and credited to your balance.");
      const fresh = await TopUp.findOne({ id: topup.id }).lean();
      if (fresh?.status === "confirmed") return await respond("Payment verified on-chain and credited to your balance.");
    }
    if (isMatch && !tx.confirmed)
      return await respond("Payment verified on-chain — your balance is credited automatically once it has enough blockchain confirmations.");
    if (isMatch)
      return await respond("Payment verified on-chain and submitted for final approval — your balance will be credited after the operator approves it.");
    return await respond(
      `We verified a payment of ${tx.amountUsdt} USDT on-chain, but it does not exactly match this top-up, so it cannot be credited automatically. It has been flagged for manual verification by the operator — no need to submit it again.`,
    );
  } catch (e) {
    next(e);
  }
});

/** Operator: approve a verified payment. Shares the atomic credit path
 *  with auto-detection — only one of them can ever credit a top-up.
 *  Tx-reuse gate: if this top-up carries a tx hash/reference (submitted
 *  by the user, detected by the watcher, or supplied by the operator in
 *  the approve body), it is claimed atomically first; approving a tx
 *  already credited/claimed by another top-up is impossible. */
router.post("/topup/:id/approve", requireAdminKey, async (req, res, next) => {
  try {
    const topup = await TopUp.findOne({ id: req.params.id }).lean();
    if (!topup) throw notFound("Top-up not found");
    if (!["pending", "detected", "expired"].includes(topup.status))
      throw badRequest("Top-up has already been decided");
    const bodyRef = typeof (req.body || {}).txHash === "string" && (req.body.txHash as string).trim()
      ? (req.body.txHash as string).trim().slice(0, 128)
      : typeof (req.body || {}).txRef === "string" && (req.body.txRef as string).trim()
        ? (req.body.txRef as string).trim().slice(0, 128)
        : "";
    const candidateRaw = bodyRef || topup.tx_hash || topup.tx_ref || "";
    const candidate = candidateRaw ? normalizeTxHash(candidateRaw) : "";
    if (candidate) {
      if (topup.tx_hash && normalizeTxHash(topup.tx_hash) !== candidate)
        throw badRequest("A different transaction hash is already recorded for this top-up; it cannot be approved with another transaction.");
      const claim = await claimTxHash(candidate, topup as TopupRow, "admin");
      if (!claim.ok) {
        await TopUp.updateOne(
          { id: topup.id, status: { $in: ["pending", "detected", "expired"] } },
          { $set: { verification_status: "already-used", verification_note: "Tx hash already belongs to another top-up — approval blocked." } },
        );
        throw txAlreadyUsed();
      }
    }
    const credited = await creditTopup(topup as TopupRow, {
      auto: false,
      // Only hash-shaped candidates become tx_hash; a non-hash reference
      // stays in tx_ref (its claim still blocks any second approval).
      txHash: candidate && isTxHashShape(candidate) ? candidate : topup.tx_hash,
    });
    if (!credited) {
      // Distinguish reuse from an ordinary already-decided race.
      if (candidate && (await findTxOwner(candidate, topup.id))) throw txAlreadyUsed();
      throw badRequest("Top-up has already been decided");
    }
    if (candidate && !isTxHashShape(candidate) && bodyRef)
      await TopUp.updateOne({ id: topup.id }, { $set: { tx_ref: bodyRef } });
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
        // Dynamic already-used check: a pending row whose recorded tx is
        // owned by another top-up (legacy duplicate / reuse attempt) is
        // shown as already-used and cannot be approved.
        const recorded = t.tx_hash || t.tx_ref || "";
        const owner = recorded ? await findTxOwner(normalizeTxHash(recorded), t.id) : null;
        return {
          id: t.id,
          amount: t.amount,
          method: t.method,
          methodLabel: methodLabel(t.method),
          status: t.status,
          // Masked only — the full deposit address never leaves via the admin queue.
          address: maskAddress(t.address),
          txRef: t.tx_ref,
          userEmail: user?.email || t.user_id,
          createdAt: t.created_at,
          exactAmount: t.exact_amount ?? null,
          autoDetect: !!t.auto_detect,
          expiresAt: t.expires_at ?? null,
          txHash: t.tx_hash ?? null,
          verificationStatus: owner ? "already-used" : (t.verification_status ?? "unverified"),
          verifiedAmount: t.verified_amount ?? null,
          verifiedRecipientMasked: t.verified_recipient ? maskAddress(t.verified_recipient) : null,
          verifiedTxAt: t.verified_tx_at ?? null,
          verifiedConfirmations: t.verified_confirmations ?? t.confirmations ?? null,
          verificationNote: owner
            ? "This transaction already belongs to another top-up — approval is blocked."
            : (t.verification_note ??
              (!recorded
                ? "No transaction hash recorded — approve only if you verified this payment yourself."
                : null)),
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
