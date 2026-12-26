import { Router } from "express";
import { Activation, cleanRow, publicActivation, type ActivationRow } from "../db";
import type { AuthedRequest } from "../middleware/auth";
import { badRequest } from "../utils";
import { canonicalServerId } from "../servers";
import { markReceived, pollProviderSms, refreshAndPublic } from "../services/activations";
import { pricingService } from "../services/pricing";
import { cancelActivation, ownActivation, performBuy, transferActivation } from "../services/orders";
import { SimulatedNumberProvider } from "../providers/simulated";

const router = Router();
const AUTO_DELIVER_MS = 7000;

/**
 * POST /api/numbers/buy (auth) — shared logic in services/orders.ts.
 * 201: {activations, activation, requestedQuantity, fulfilledQuantity,
 * chargedTotal, unitPrice, partialFailure, balance}
 */
router.post("/buy", async (req: AuthedRequest, res, next) => {
  try {
    const result = await performBuy(req.user!, req.body || {});
    res.status(201).json({
      activations: result.activations.map(publicActivation),
      activation: publicActivation(result.activations[0]),
      requestedQuantity: result.requestedQuantity,
      fulfilledQuantity: result.fulfilledQuantity,
      chargedTotal: result.chargedTotal,
      unitPrice: result.unitPrice,
      partialFailure: result.partialFailure,
      balance: result.balance,
      autoDeliverInMs: AUTO_DELIVER_MS,
    });
  } catch (e) {
    next(e);
  }
});

/**
 * POST /api/numbers/transfer {activationId? | phoneNumber?, email}
 * and POST /api/numbers/:id/transfer {email} — transfer an own waiting/
 * received, not-expired number to another account. Returns a summary
 * {activation:{id,number,recipientEmail,status}, transferred:{...same}}
 * (the number leaves the sender's account; refresh to see the change).
 */
router.post("/transfer", async (req: AuthedRequest, res, next) => {
  try {
    const summary = await transferActivation(req.user!, req.body || {});
    res.json({ activation: summary, transferred: summary, message: "Number transferred" });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/transfer", async (req: AuthedRequest, res, next) => {
  try {
    const summary = await transferActivation(req.user!, {
      activationId: req.params.id,
      email: (req.body || {}).email,
    });
    res.json({ activation: summary, transferred: summary, message: "Number transferred" });
  } catch (e) {
    next(e);
  }
});

/**
 * POST /api/numbers/check-specific (auth)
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
    res.json({ activation: publicActivation(await ownActivation(req.user!.id, req.params.id)) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/cancel", async (req: AuthedRequest, res, next) => {
  try {
    const { activation, balance } = await cancelActivation(req.user!, req.params.id);
    res.json({ activation: publicActivation(activation), balance });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/simulate-sms", async (req: AuthedRequest, res, next) => {
  try {
    const row = await ownActivation(req.user!.id, req.params.id);
    if (row.status !== "listening") throw badRequest("Code can only be simulated for a listening number");
    let fresh: ActivationRow;
    if (row.provider && row.provider !== "simulated" && row.provider_activation_id) {
      // Real number: never invent a code — poll the provider now.
      fresh = await pollProviderSms(row);
    } else {
      const code = await new SimulatedNumberProvider().getSms(row.id).then((s) => s.code);
      if (!code) throw badRequest("Simulated provider returned no code");
      fresh = await markReceived(row, code);
    }
    res.json({ activation: publicActivation(fresh) });
  } catch (e) {
    next(e);
  }
});

export default router;
