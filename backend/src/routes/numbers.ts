import { Router } from "express";
import { config } from "../config";
import { Activation, Referral, User, addTransaction, cleanRow, getUserById, publicActivation, type ActivationRow } from "../db";
import type { AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, notFound, randomToken, round2 } from "../utils";
import { canonicalServerId } from "../servers";
import {
  activationExpiryMs,
  pollProviderSms,
  providerForActivation,
  refreshActivation,
  refreshAndPublic,
} from "../services/activations";
import { pricingService } from "../services/pricing";
import { executeBuy } from "../services/buy";
import { ProviderError } from "../providers/types";
import { SimulatedNumberProvider } from "../providers/simulated";

const router = Router();
const AUTO_DELIVER_MS = 7000;

async function ownActivation(req: AuthedRequest, id: string): Promise<ActivationRow> {
  const doc = await Activation.findOne({ id }).lean();
  if (!doc || doc.user_id !== req.user!.id) throw notFound("Number not found");
  return refreshActivation(cleanRow<ActivationRow>(doc)!);
}

/**
 * POST /api/numbers/buy (auth)
 * Body: {serverId, offerId?, serviceId?, service?, countryCode?, quantity?,
 * cardType?, validity?, areaCodes?, state?, comboServiceIds?, orderType?,
 * serviceIds?, specificNumber?, expectedTotal?}
 * 201: {activations, activation, requestedQuantity, fulfilledQuantity,
 * chargedTotal, unitPrice, partialFailure}
 * Shown = charged (surcharges included); only fulfilled numbers are
 * charged; specific numbers are never rented/charged here. See
 * services/buy.ts for order-type rules.
 */
router.post("/buy", async (req: AuthedRequest, res, next) => {
  try {
    const user = await getUserById(req.user!.id);
    if (!user) throw notFound("Account not found");
    const result = await executeBuy(req.body || {}, {
      assertBalance: (total) => {
        if (round2(user.balance) < total) {
          throw new ApiError(
            402,
            `Insufficient balance — this order costs $${total.toFixed(2)} and your balance is $${user.balance.toFixed(2)}`,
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
        user_id: user.id,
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
        // Provider rental end time when future (days for long-term
        // rentals); 20-minute fallback for simulated/no-end-time rentals.
        expires_at: activationExpiryMs(item.rented.expiresAt, now),
        api_link: `${config.backendPublicUrl}/a/${token}`,
        api_token: token,
        // Honest refundability: real providers have no cancel/refund.
        refundable: item.providerIsReal ? 0 : 1,
        provider: item.providerId,
        provider_activation_id: item.rented.providerActivationId,
        provider_price: item.providerPrice,
        provider_expires_at: item.rented.expiresAt,
      };
      await Activation.create(activation);
      activations.push(activation);
    }
    await User.updateOne({ id: user.id }, { $inc: { balance: -result.chargedTotal } });
    const first = result.items[0];
    await addTransaction(
      user.id,
      "purchase",
      -result.chargedTotal,
      result.fulfilledQuantity > 1
        ? `${result.fulfilledQuantity} numbers (${first.serverName})`
        : `${first.serviceLabel} number (${first.serverName})`,
    );
    // Referral: 5% of the spend goes to the referrer (if this user was referred).
    if (user.referred_by) {
      const commission = round2(result.chargedTotal * 0.05);
      const referrer = await getUserById(user.referred_by);
      if (referrer && commission > 0) {
        await User.updateOne({ id: referrer.id }, { $inc: { balance: commission } });
        await Referral.updateOne({ referred_user_id: user.id }, { $inc: { earned: commission } });
        await addTransaction(
          referrer.id,
          "referral",
          commission,
          `Referral commission — ${user.email} bought ${first.serviceLabel}`,
        );
      }
    }
    res.status(201).json({
      activations: activations.map(publicActivation),
      activation: publicActivation(activations[0]),
      requestedQuantity: result.requestedQuantity,
      fulfilledQuantity: result.fulfilledQuantity,
      chargedTotal: result.chargedTotal,
      unitPrice: result.unitPrice,
      partialFailure: result.partialFailure,
      autoDeliverInMs: AUTO_DELIVER_MS,
    });
  } catch (e) {
    next(e);
  }
});

/**
 * POST /api/numbers/check-specific (auth)
 * Body: {serverId, phone, offerId?, serviceId?, countryCode?}
 * Exact-number availability cannot be guaranteed (no provider endpoint);
 * only prefix stock for the number's area code is reported when resolvable.
 */
router.post("/check-specific", async (req: AuthedRequest, res, next) => {
  try {
    const { serverId, phone, offerId, serviceId, countryCode } = req.body || {};
    if (!canonicalServerId(serverId)) throw badRequest("Unknown server");
    if (typeof phone !== "string" || phone.replace(/\D/g, "").length < 7) {
      throw badRequest("Enter a valid phone number to check");
    }
    res.json(
      await pricingService.checkSpecificNumber({
        serverId,
        phone,
        offerId: typeof offerId === "string" ? offerId : undefined,
        serviceId: typeof serviceId === "string" ? serviceId : undefined,
        countryCode: typeof countryCode === "string" ? countryCode : undefined,
      }),
    );
  } catch (e) {
    next(e);
  }
});

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const docs = await Activation.find({ user_id: req.user!.id }).sort({ created_at: -1 }).lean();
    const rows = docs.map((d) => cleanRow<ActivationRow>(d)!);
    res.json({ activations: await Promise.all(rows.map(refreshAndPublic)) });
  } catch (e) {
    next(e);
  }
});

router.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    res.json({ activation: publicActivation(await ownActivation(req, req.params.id)) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/cancel", async (req: AuthedRequest, res, next) => {
  try {
    const row = await ownActivation(req, req.params.id);
    if (row.status !== "listening" || row.code) throw badRequest("Only a listening number with no code received can be cancelled");
    if (!row.refundable) throw badRequest(`${row.server_name} numbers are non-refundable, so this activation cannot be cancelled`);
    // Real provider: cancel with the provider FIRST (the stored provider
    // that rented it). Our user is refunded only when the provider
    // confirms — if it refuses, its message is surfaced and no refund.
    if (row.provider && row.provider !== "simulated" && row.provider_activation_id) {
      const provider = providerForActivation(row);
      try {
        await provider.cancelActivation(row.provider_activation_id);
      } catch (e) {
        if (e instanceof ProviderError) {
          throw badRequest(`Provider refused the cancellation: ${e.message}`);
        }
        throw e;
      }
    }
    await Activation.updateOne({ id: row.id }, { $set: { status: "cancelled" } });
    const user = await User.findOneAndUpdate({ id: req.user!.id }, { $inc: { balance: row.price } }, { returnDocument: "after" }).lean();
    await addTransaction(req.user!.id, "refund", row.price, `Refund — ${row.service} number cancelled`);
    const fresh = cleanRow<ActivationRow>(await Activation.findOne({ id: row.id }).lean())!;
    res.json({ activation: publicActivation(fresh), balance: round2(user!.balance) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/simulate-sms", async (req: AuthedRequest, res, next) => {
  try {
    const row = await ownActivation(req, req.params.id);
    if (row.status !== "listening") throw badRequest("Code can only be simulated for a listening number");
    let fresh: ActivationRow;
    if (row.provider && row.provider !== "simulated" && row.provider_activation_id) {
      // Real number: never invent a code — poll the provider now and apply
      // whatever it reports (code received, or still waiting).
      fresh = await pollProviderSms(row);
    } else {
      // Demo: the simulated provider generates the code.
      const code = await new SimulatedNumberProvider().getSms(row.id).then((s) => s.code);
      if (!code) throw badRequest("Simulated provider returned no code");
      await Activation.updateOne({ id: row.id }, { $set: { status: "received", code } });
      const doc = await Activation.findOne({ id: row.id }).lean();
      fresh = cleanRow<ActivationRow>(doc)!;
    }
    res.json({ activation: publicActivation(fresh) });
  } catch (e) {
    next(e);
  }
});

export default router;
