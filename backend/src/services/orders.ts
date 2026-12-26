import { config } from "../config";
import {
  Activation, Referral, ReferralEarning, User, addTransaction, cleanRow,
  getUserByEmail, getUserById, publicActivation,
  type ActivationRow, type UserRow,
} from "../db";
import { ApiError, badRequest, isEmail, newId, notFound, randomToken, round2 } from "../utils";
import { refreshActivation, activationExpiryMs, providerForActivation } from "./activations";
import { executeBuy, type BuyRequestBody } from "./buy";
import { createNotification } from "./notifications";
import { ProviderError } from "../providers/types";

/**
 * Shared order logic for the dashboard API (/api/numbers/*) and the public
 * API (/api/v1/orders*) so both charge, refund and pay referral commission
 * identically. Referral commission stays 5% of purchases.
 */

export interface BuyOutcome {
  activations: ActivationRow[];
  requestedQuantity: number;
  fulfilledQuantity: number;
  chargedTotal: number;
  unitPrice: number;
  partialFailure: string | null;
  balance: number;
}

export async function performBuy(user: UserRow, body: BuyRequestBody): Promise<BuyOutcome> {
  const fresh = await getUserById(user.id);
  if (!fresh || fresh.deleted_at) throw notFound("Account not found");
  const result = await executeBuy(body || {}, {
    assertBalance: (total) => {
      if (round2(fresh.balance) < total) {
        throw new ApiError(
          402,
          `Insufficient balance — this order costs $${total.toFixed(2)} and your balance is $${fresh.balance.toFixed(2)}`,
        );
      }
    },
  });

  const now = Date.now();
  const activations: ActivationRow[] = [];
  for (const item of result.items) {
    const token = randomToken(10);
    const activation: ActivationRow = {
      id: `act-${now}-${Math.random().toString(36).slice(2, 8)}`,
      user_id: fresh.id,
      service: item.serviceLabel,
      country: item.offer.countryName,
      country_code: item.offer.countryCode,
      server: item.serverId,
      server_name: item.serverName,
      number: item.rented.number,
      price: item.unitPrice,
      status: "listening",
      code: null,
      created_at: now,
      expires_at: activationExpiryMs(item.rented.expiresAt, now),
      api_link: `${config.backendPublicUrl}/a/${token}`,
      api_token: token,
      // Honest refundability: real providers have no cancel/refund.
      refundable: item.providerIsReal ? 0 : 1,
      refunded: false,
      provider: item.providerId,
      provider_activation_id: item.rented.providerActivationId,
      provider_price: item.providerPrice,
      provider_expires_at: item.rented.expiresAt,
    };
    await Activation.create(activation);
    activations.push(activation);
  }
  const charged = await User.findOneAndUpdate(
    { id: fresh.id },
    { $inc: { balance: -result.chargedTotal } },
    { returnDocument: "after" },
  ).lean();
  const first = result.items[0];
  await addTransaction(
    fresh.id,
    "purchase",
    -result.chargedTotal,
    result.fulfilledQuantity > 1
      ? `${result.fulfilledQuantity} numbers (${first.serverName})`
      : `${first.serviceLabel} number (${first.serverName})`,
  );
  // Referral: 5% of the spend goes to the referrer (if this user was referred).
  if (fresh.referred_by) {
    const commission = round2(result.chargedTotal * 0.05);
    const referrer = await getUserById(fresh.referred_by);
    if (referrer && !referrer.deleted_at) {
      await ReferralEarning.create({
        id: newId(),
        referrer_id: referrer.id,
        referred_user_id: fresh.id,
        purchase_amount: result.chargedTotal,
        earned: commission,
        service: first.serviceLabel,
        created_at: Date.now(),
      });
      if (commission > 0) {
        await User.updateOne({ id: referrer.id }, { $inc: { balance: commission } });
        await Referral.updateOne({ referred_user_id: fresh.id }, { $inc: { earned: commission } });
        await addTransaction(
          referrer.id,
          "referral",
          commission,
          `Referral commission — ${fresh.email} bought ${first.serviceLabel}`,
        );
        await createNotification({
          userId: referrer.id,
          type: "referral_earned",
          title: "Referral commission earned",
          body: `You earned $${commission.toFixed(2)} from a referred friend's purchase.`,
          href: "/dashboard/referrals",
        });
      }
    }
  }
  return {
    activations,
    requestedQuantity: result.requestedQuantity,
    fulfilledQuantity: result.fulfilledQuantity,
    chargedTotal: result.chargedTotal,
    unitPrice: result.unitPrice,
    partialFailure: result.partialFailure,
    balance: round2(charged!.balance),
  };
}

export async function ownActivation(userId: string, id: string): Promise<ActivationRow> {
  const doc = await Activation.findOne({ id }).lean();
  if (!doc || doc.user_id !== userId) throw notFound("Number not found");
  return refreshActivation(cleanRow<ActivationRow>(doc)!);
}

export async function cancelActivation(
  user: UserRow,
  id: string,
): Promise<{ activation: ActivationRow; balance: number }> {
  const row = await ownActivation(user.id, id);
  if (row.status !== "listening" || row.code)
    throw badRequest("Only a listening number with no code received can be cancelled");
  if (!row.refundable)
    throw badRequest(`${row.server_name} numbers are non-refundable, so this activation cannot be cancelled`);
  // Real provider: cancel with the provider FIRST. Refund only when the
  // provider confirms — if it refuses, surface its message, no refund.
  if (row.provider && row.provider !== "simulated" && row.provider_activation_id) {
    const provider = providerForActivation(row);
    try {
      await provider.cancelActivation(row.provider_activation_id);
    } catch (e) {
      if (e instanceof ProviderError) throw badRequest(`Provider refused the cancellation: ${e.message}`);
      throw e;
    }
  }
  // Atomic transition: only a still-listening activation can be cancelled,
  // so a double-cancel can never refund twice.
  const cancelled = await Activation.findOneAndUpdate(
    { id: row.id, user_id: user.id, status: "listening" },
    { $set: { status: "cancelled", refunded: true } },
    { returnDocument: "after" },
  ).lean();
  if (!cancelled) throw badRequest("This number can no longer be cancelled");
  const updated = await User.findOneAndUpdate(
    { id: user.id },
    { $inc: { balance: row.price } },
    { returnDocument: "after" },
  ).lean();
  await addTransaction(user.id, "refund", row.price, `Refund — ${row.service} number cancelled`);
  return { activation: cleanRow<ActivationRow>(cancelled)!, balance: round2(updated!.balance) };
}

const digitsOnly = (s: string) => s.replace(/\D/g, "");

/**
 * Transfer an own listening/received, not-expired activation to another
 * existing (non-deleted) user by email. Atomic ownership change; the
 * per-number API token/link rotate so the sender's link stops working.
 * Stored provider fields are untouched, so provider polling continues
 * under the recipient. Both users get a $0 audit transaction + notification.
 */
export async function transferActivation(
  sender: UserRow,
  input: { activationId?: unknown; phoneNumber?: unknown; email?: unknown },
): Promise<{ id: string; number: string; recipientEmail: string; status: string }> {
  if (!isEmail(input.email)) throw badRequest("A valid recipient email is required");
  const recipientEmail = (input.email as string).toLowerCase().trim();
  if (recipientEmail === sender.email.toLowerCase()) throw badRequest("You cannot transfer a number to yourself");
  const recipient = await getUserByEmail(recipientEmail);
  if (!recipient || recipient.deleted_at) throw notFound("No account found for that email");
  if (recipient.id === sender.id) throw badRequest("You cannot transfer a number to yourself");

  let row: ActivationRow;
  if (typeof input.activationId === "string" && input.activationId.trim()) {
    row = await ownActivation(sender.id, input.activationId.trim());
  } else if (typeof input.phoneNumber === "string" && digitsOnly(input.phoneNumber).length >= 7) {
    const wanted = digitsOnly(input.phoneNumber);
    const docs = await Activation.find({
      user_id: sender.id,
      status: { $in: ["listening", "received"] },
    }).lean();
    const matches: ActivationRow[] = [];
    for (const doc of docs) {
      const candidate = cleanRow<ActivationRow>(doc)!;
      if (digitsOnly(candidate.number) === wanted) matches.push(await refreshActivation(candidate));
    }
    const eligible = matches.filter(
      (m) => (m.status === "listening" || m.status === "received") && m.expires_at > Date.now(),
    );
    if (eligible.length === 0) throw notFound("No active number with that phone number on your account");
    if (eligible.length > 1)
      throw new ApiError(409, "More than one active number matches that phone number — transfer by activation id instead");
    row = eligible[0];
  } else {
    throw badRequest("Provide activationId or phoneNumber to transfer");
  }

  if (row.status !== "listening" && row.status !== "received")
    throw badRequest("Only a waiting or received number can be transferred");
  if (row.expires_at <= Date.now()) throw badRequest("This number has expired and cannot be transferred");

  const token = randomToken(10);
  const moved = await Activation.findOneAndUpdate(
    {
      id: row.id,
      user_id: sender.id,
      status: { $in: ["listening", "received"] },
      expires_at: { $gt: Date.now() },
    },
    {
      $set: {
        user_id: recipient.id,
        api_token: token,
        api_link: `${config.backendPublicUrl}/a/${token}`,
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!moved) throw badRequest("This number can no longer be transferred");
  const fresh = cleanRow<ActivationRow>(moved)!;

  await addTransaction(sender.id, "transfer", 0, `Transferred ${fresh.number} (${fresh.service}) to ${recipientEmail}`);
  await addTransaction(recipient.id, "transfer", 0, `Received ${fresh.number} (${fresh.service}) from ${sender.email}`);
  await createNotification({
    userId: sender.id,
    type: "transfer_sent",
    title: "Number transferred",
    body: `${fresh.number} (${fresh.service}) was transferred to ${recipientEmail}.`,
    href: "/dashboard/numbers",
  });
  await createNotification({
    userId: recipient.id,
    type: "transfer_received",
    title: "Number received",
    body: `${sender.email} transferred ${fresh.number} (${fresh.service}) to you.`,
    href: "/dashboard/numbers",
  });
  return { id: fresh.id, number: fresh.number, recipientEmail, status: fresh.status };
}

/** Public-API order view: listening is reported as "waiting" (+ rawStatus). */
export function publicOrder(a: ActivationRow) {
  return {
    ...publicActivation(a),
    status: a.status === "listening" ? "waiting" : a.status,
    rawStatus: a.status,
  };
}
