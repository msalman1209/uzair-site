import { Router } from "express";
import { config } from "../config";
import { Activation, Referral, User, addTransaction, cleanRow, getUserById, publicActivation, type ActivationRow } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, notFound, randomToken, round2 } from "../utils";
import { isServerId, serverById } from "../servers";
import { pollProviderSms, refreshActivation, refreshAndPublic } from "../services/activations";
import { quoteBuyPrice } from "../services/pricing";
import { providerForServer } from "../providers/registry";
import { ProviderError } from "../providers/types";
import { SimulatedNumberProvider } from "../providers/simulated";

const router = Router();
const AUTO_DELIVER_MS = 7000;
const EXPIRY_MS = 20 * 60 * 1000;

async function ownActivation(req: AuthedRequest, id: string): Promise<ActivationRow> {
  const doc = await Activation.findOne({ id }).lean();
  if (!doc || doc.user_id !== req.user!.id) throw notFound("Number not found");
  return refreshActivation(cleanRow<ActivationRow>(doc)!);
}

router.post("/buy", async (req: AuthedRequest, res, next) => {
  try {
    const { serviceId, service, countryCode, serverId } = req.body || {};
    if (!isServerId(serverId)) throw badRequest("Unknown server");
    const requestedServiceId =
      typeof serviceId === "string" && serviceId.trim()
        ? serviceId.trim()
        : typeof service === "string" && service.trim()
          ? service.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
          : "";
    if (!requestedServiceId) throw badRequest("Unknown service");
    if (typeof countryCode !== "string" || !countryCode.trim()) throw badRequest("Unknown country");
    const server = serverById(serverId);
    const provider = providerForServer(serverId);

    // Dynamic catalog quote: service/country/price/stock all come from the
    // provider offer cached by services/pricing.ts. The client's price is
    // ignored. The quoted offer carries the exact provider item reference
    // server-side, so the rent below buys exactly what was priced/shown.
    // Unavailable/no-offer quotes throw before any charge or rent.
    const { price, offer } = await quoteBuyPrice({
      serverId,
      serviceId: requestedServiceId,
      countryCode: countryCode.trim().toUpperCase(),
      provider,
    });
    const user = await getUserById(req.user!.id);
    if (!user) throw notFound("Account not found");
    if (round2(user.balance) < price)
      throw new ApiError(402, `Insufficient balance — this number costs $${price.toFixed(2)} and your balance is $${user.balance.toFixed(2)}`);

    // Rent BEFORE charging our user: providers charge only when a number
    // is issued, and our user is charged only when we have a number.
    // No silent simulated fallback for a real provider: if it is not
    // configured, quoteBuyPrice already blocked the buy as unavailable.
    let rented;
    try {
      rented = await provider.rentNumber({
        serviceId: offer.serviceId,
        service: offer.serviceName,
        countryCode: offer.countryCode,
        serverId,
        providerItemRef: offer.providerItemRef,
        expectedProviderPrice: offer.providerPrice,
      });
    } catch (e) {
      if (e instanceof ProviderError) {
        if (e.kind === "insufficient_provider_balance")
          throw new ApiError(402, provider.id === "apicc" ? "Provider balance low — top up your api.cc account to rent real numbers." : "Provider balance low — top up your icksms account (USDT) to rent real numbers.");
        if (e.kind === "no_stock" || e.kind === "not_found")
          throw new ApiError(402, `No ${offer.serviceName} numbers available for ${offer.countryName} right now — try another service or country.`);
        if (e.kind === "rate_limited")
          throw new ApiError(429, "The number provider is rate-limited right now — please try again in a few seconds.");
        if (e.kind === "auth")
          throw new ApiError(502, "Number provider authentication failed — check the provider API key in backend/.env.");
        throw new ApiError(502, `Number provider error: ${e.message}`);
      }
      throw e;
    }

    const now = Date.now();
    const token = randomToken(10);
    const activation: ActivationRow = {
      id: `act-${now}-${Math.random().toString(36).slice(2, 8)}`,
      user_id: user.id,
      service: offer.serviceName,
      country: offer.countryName,
      country_code: offer.countryCode,
      server: server.id,
      server_name: server.name,
      number: rented.number,
      price,
      status: "listening",
      code: null,
      created_at: now,
      expires_at: now + EXPIRY_MS,
      api_link: `${config.backendPublicUrl}/a/${token}`,
      api_token: token,
      refundable: server.refundable ? 1 : 0,
      provider: provider.id,
      provider_activation_id: rented.providerActivationId,
      provider_price: rented.price ?? offer.providerPrice,
      provider_expires_at: rented.expiresAt,
    };
    await Activation.create(activation);
    await User.updateOne({ id: user.id }, { $inc: { balance: -price } });
    await addTransaction(user.id, "purchase", -price, `${offer.serviceName} number (${server.name})`);
    // Referral: 5% of the spend goes to the referrer (if this user was referred).
    if (user.referred_by) {
      const commission = round2(price * 0.05);
      const referrer = await getUserById(user.referred_by);
      if (referrer && commission > 0) {
        await User.updateOne({ id: referrer.id }, { $inc: { balance: commission } });
        await Referral.updateOne({ referred_user_id: user.id }, { $inc: { earned: commission } });
        await addTransaction(referrer.id, "referral", commission, `Referral commission — ${user.email} bought ${offer.serviceName}`);
      }
    }
    res.status(201).json({ activation: publicActivation(activation), autoDeliverInMs: AUTO_DELIVER_MS });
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
    // Real provider: cancel with the provider FIRST. Our user is refunded
    // only when the provider confirms — if it refuses, its message is
    // surfaced and no refund is given.
    if (row.provider && row.provider !== "simulated" && row.provider_activation_id) {
      const provider = providerForServer(row.server);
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
