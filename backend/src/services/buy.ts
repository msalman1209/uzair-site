import { canonicalServerId, serverById, type PurchasableServerId } from "../servers";
import { providerForServer } from "../providers/registry";
import { ProviderError, type NumberProvider, type RentedNumber } from "../providers/types";
import { areaCodesForState, normalizeState } from "../data/usAreaCodes";
import { ApiError, badRequest, round2 } from "../utils";
import {
  MAX_QUANTITY,
  normalizeAreaCodes,
  normalizeCardType,
  normalizeValidity,
  pricingService,
  type PricedOffer,
  type PricingService,
} from "./pricing";

/**
 * Buy orchestration (nextpva parity Phase 1). The route owns persistence,
 * wallet charging and referrals; this service owns validation, quoting
 * (shown = charged, surcharges included), expectedTotal price-integrity,
 * renting (provider quantity where supported, loop fallback otherwise),
 * and partial-fulfilment honesty: only fulfilled numbers are returned for
 * charging, zero fulfilled is an error with no charge.
 *
 * Order types:
 * - single   one offer, quantity 1..20
 * - combo    All-in-One/LTR 1 only, api.cc multi-project app_ids, one
 *            number, quantity fixed 1, quote = sum of provider costs
 *            marked up once (+ validity surcharge)
 * - multiple STR 2 only, one number per selected service; quantity is
 *            PER SERVICE and services × quantity is capped at 20
 * - specific never rented/charged here — exact-number availability cannot
 *            be guaranteed (see POST /api/numbers/check-specific)
 */

export interface BuyRequestBody {
  serverId?: unknown;
  offerId?: unknown;
  serviceId?: unknown;
  service?: unknown;
  countryCode?: unknown;
  quantity?: unknown;
  cardType?: unknown;
  validity?: unknown;
  areaCodes?: unknown;
  state?: unknown;
  comboServiceIds?: unknown;
  orderType?: unknown;
  serviceIds?: unknown;
  specificNumber?: unknown;
  expectedTotal?: unknown;
}

export interface RentedItem {
  offer: PricedOffer;
  /** All offers in a combo bundle (single-offer orders: just [offer]). */
  offers: PricedOffer[];
  serverId: PurchasableServerId;
  serverName: string;
  providerId: string;
  providerIsReal: boolean;
  rented: RentedNumber;
  /** Customer price charged for this activation. */
  unitPrice: number;
  /** Provider cost recorded on the activation (provider currency). */
  providerPrice: number | null;
  serviceLabel: string;
}

export interface BuyResult {
  items: RentedItem[];
  requestedQuantity: number;
  fulfilledQuantity: number;
  chargedTotal: number;
  unitPrice: number;
  partialFailure: string | null;
}

export interface BuyDeps {
  pricing?: PricingService;
  providerForServer?: (serverId: string) => NumberProvider;
  /** Called with the full quoted total before renting; throw to abort. */
  assertBalance?: (total: number) => void | Promise<void>;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArrayField(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && Boolean(v.trim())).map((v) => v.trim());
}

function parseQuantity(value: unknown): number {
  if (value === undefined || value === null || value === "") return 1;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_QUANTITY) {
    throw badRequest(`Quantity must be a whole number between 1 and ${MAX_QUANTITY}`);
  }
  return n;
}

function mapProviderError(e: unknown, offer: PricedOffer, provider: NumberProvider): ApiError {
  if (e instanceof ProviderError) {
    if (e.kind === "insufficient_provider_balance") {
      return new ApiError(
        402,
        provider.id === "apicc"
          ? "Provider balance low — top up your api.cc account to rent real numbers."
          : "Provider balance low — top up your icksms account (USDT) to rent real numbers.",
      );
    }
    if (e.kind === "no_stock" || e.kind === "not_found") {
      return new ApiError(
        409,
        `No ${offer.serviceName} numbers available for ${offer.countryName} right now — try another service or country.`,
      );
    }
    if (e.kind === "rate_limited") {
      return new ApiError(429, "The number provider is rate-limited right now — please try again in a few seconds.");
    }
    if (e.kind === "auth") {
      return new ApiError(502, "Number provider authentication failed — check the provider API key in backend/.env.");
    }
    if (e.kind === "not_supported" || e.kind === "bad_request") {
      return new ApiError(400, e.message);
    }
    return new ApiError(502, `Number provider error: ${e.message}`);
  }
  return e instanceof ApiError ? e : new ApiError(502, "Number provider error");
}

interface RentGroup {
  offers: PricedOffer[];
  unitPrice: number;
  quantity: number;
  providerCostPerNumber: number | null;
  serviceLabel: string;
}

export async function executeBuy(body: BuyRequestBody, deps: BuyDeps = {}): Promise<BuyResult> {
  const pricing = deps.pricing ?? pricingService;
  const resolveProvider = deps.providerForServer ?? providerForServer;

  const canonical = canonicalServerId(body.serverId);
  if (!canonical) throw badRequest("Unknown server");

  const orderTypeRaw = stringField(body.orderType)?.toLowerCase();
  const specificNumber = stringField(body.specificNumber);
  if (orderTypeRaw === "specific" || specificNumber) {
    throw badRequest(
      "Specific numbers cannot be reserved or guaranteed, so they are never rented or charged here. Use Check availability to see prefix stock for that area code, then order with the area code selected.",
    );
  }
  if (orderTypeRaw && !["single", "combo", "multiple"].includes(orderTypeRaw)) {
    throw badRequest("Unknown order type");
  }

  const quantity = parseQuantity(body.quantity);
  const cardType = normalizeCardType(body.cardType);
  if (cardType === null) throw badRequest("Unknown card type");
  const validity = normalizeValidity(body.validity);
  if (validity === null) throw badRequest("Unknown validity option");
  const areaCodes = normalizeAreaCodes(body.areaCodes);
  const stateRaw = stringField(body.state);
  const state = stateRaw ? normalizeState(stateRaw) : null;
  if (stateRaw && !state) throw badRequest(`Unknown state "${stateRaw}"`);
  // State targeting resolves to the state's area codes (reference data);
  // if it cannot resolve, fail honestly before quoting/renting/charging.
  const stateAreaCodes = state ? areaCodesForState(state) : [];
  if (state && stateAreaCodes.length === 0) {
    throw badRequest(`State targeting for ${state} cannot be resolved to area codes right now.`);
  }
  const targetingAreaCodes = [...new Set([...areaCodes, ...stateAreaCodes])].slice(0, 60);

  const offerId = stringField(body.offerId);
  const serviceId =
    stringField(body.serviceId) ??
    (stringField(body.service)
      ? stringField(body.service)!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
      : undefined);
  const countryCode = stringField(body.countryCode)?.toUpperCase();

  const comboServiceIds = stringArrayField(body.comboServiceIds);
  const multipleServiceIds = stringArrayField(body.serviceIds);
  const isCombo = orderTypeRaw === "combo" || comboServiceIds.length > 0;
  const isMultiple =
    !isCombo && (orderTypeRaw === "multiple" || multipleServiceIds.length > 1);

  const groups: RentGroup[] = [];
  let requestedQuantity: number;

  if (isCombo) {
    if (canonical !== "all-in-one" && canonical !== "ltr1") {
      throw badRequest("Combo bundles are only available on All in One / LTR 1.");
    }
    if (quantity !== 1) {
      throw badRequest("Combo bundles are always exactly 1 number — set quantity to 1.");
    }
    const bundleIds = [...comboServiceIds];
    let comboCountry = countryCode;
    let comboCardType = cardType;
    if (!serviceId && offerId) {
      // Primary service selected as a catalog offer; comboServiceIds are
      // the additional bundle services.
      const primary = await pricing.quoteOffer({ serverId: canonical, offerId });
      if (!bundleIds.some((s) => s.toLowerCase() === primary.offer.serviceId)) {
        bundleIds.unshift(primary.offer.serviceId);
      }
      comboCountry = comboCountry ?? primary.offer.countryCode;
      comboCardType = comboCardType ?? primary.offer.cardType ?? undefined;
    } else if (serviceId && !bundleIds.some((s) => s.toLowerCase() === serviceId.toLowerCase())) {
      bundleIds.unshift(serviceId);
    }
    if (bundleIds.length < 2) {
      throw badRequest("A combo bundle needs at least two different services.");
    }
    const quote = await pricing.quoteCombo({
      serverId: canonical,
      serviceIds: bundleIds,
      countryCode: comboCountry,
      cardType: comboCardType,
      validity,
      areaCodes,
      state,
    });
    groups.push({
      offers: quote.offers,
      unitPrice: quote.unitPrice,
      quantity: 1,
      providerCostPerNumber: quote.providerCostTotal,
      serviceLabel: quote.offers.map((o) => o.serviceName).join(" + "),
    });
    requestedQuantity = 1;
  } else if (isMultiple) {
    if (canonical !== "str2") {
      throw badRequest("Multiple-service orders are only available on STR 2 - USA Carrier 2.");
    }
    const serviceIds = [...new Set(multipleServiceIds)];
    if (serviceIds.length < 2) {
      throw badRequest("A multiple-service order needs at least two different services.");
    }
    // Quantity is per service; the whole order is capped at 20 numbers.
    if (serviceIds.length * quantity > MAX_QUANTITY) {
      throw badRequest(
        `Multiple-service orders are capped at ${MAX_QUANTITY} numbers total (${serviceIds.length} services × ${quantity} each = ${serviceIds.length * quantity}).`,
      );
    }
    for (const sid of serviceIds) {
      const quote = await pricing.quoteOffer({
        serverId: canonical,
        serviceId: sid,
        countryCode: countryCode ?? "US",
        cardType,
        validity,
        areaCodes,
        state,
      });
      groups.push({
        offers: [quote.offer],
        unitPrice: quote.unitPrice,
        quantity,
        providerCostPerNumber: quote.offer.providerPrice,
        serviceLabel: quote.offer.serviceName,
      });
    }
    requestedQuantity = serviceIds.length * quantity;
  } else {
    if (!offerId && !serviceId) throw badRequest("Unknown service");
    const quote = await pricing.quoteOffer({
      serverId: canonical,
      offerId,
      serviceId,
      countryCode,
      cardType,
      validity,
      areaCodes,
      state,
    });
    groups.push({
      offers: [quote.offer],
      unitPrice: quote.unitPrice,
      quantity,
      providerCostPerNumber: quote.offer.providerPrice,
      serviceLabel: quote.offer.serviceName,
    });
    requestedQuantity = quantity;
  }

  const quotedTotal = round2(groups.reduce((sum, g) => sum + g.unitPrice * g.quantity, 0));

  // Price integrity: if the client showed a total (e.g. FX moved since the
  // catalog was rendered), reject before renting/charging with the
  // current total so the UI can re-confirm at the honest price.
  if (body.expectedTotal !== undefined && body.expectedTotal !== null && body.expectedTotal !== "") {
    const expected = Number(body.expectedTotal);
    if (!Number.isFinite(expected)) throw badRequest("Invalid expectedTotal");
    if (Math.abs(quotedTotal - expected) > 0.005) {
      throw new ApiError(
        409,
        `Price changed since the catalog was loaded — the current total is $${quotedTotal.toFixed(2)}. Please review and confirm again.`,
        { code: "price_changed", currentTotal: quotedTotal },
      );
    }
  }

  if (deps.assertBalance) await deps.assertBalance(quotedTotal);

  // Rent BEFORE charging: providers charge only when a number is issued,
  // and our user is charged only for fulfilled numbers.
  const items: RentedItem[] = [];
  const failures: string[] = [];
  for (const group of groups) {
    const offer = group.offers[0];
    const provider = resolveProvider(offer.serverId);
    const isComboGroup = group.offers.length > 1;
    let rentedList: RentedNumber[] = [];
    try {
      const input = {
        serviceId: offer.serviceId,
        service: offer.serviceName,
        countryCode: offer.countryCode,
        serverId: offer.serverId,
        providerItemRef: offer.providerItemRef,
        expectedProviderPrice: group.providerCostPerNumber ?? offer.providerPrice,
        quantity: group.quantity,
        areaCodes: targetingAreaCodes.length > 0 ? targetingAreaCodes : undefined,
        cardType: cardType ?? offer.cardType ?? null,
        validity,
        comboProviderItemRefs: isComboGroup
          ? group.offers.map((o) => o.providerItemRef ?? "")
          : undefined,
        comboServiceIds: isComboGroup ? group.offers.map((o) => o.serviceId) : undefined,
      };
      if (provider.rentNumbers) {
        rentedList = await provider.rentNumbers(input);
      } else {
        // Fallback loop for providers without a quantity call: stop at the
        // first failure, keep whatever was fulfilled.
        for (let i = 0; i < group.quantity; i++) {
          try {
            rentedList.push(await provider.rentNumber({ ...input, quantity: 1 }));
          } catch (e) {
            if (rentedList.length === 0) throw e;
            failures.push(
              `${group.serviceLabel}: ${rentedList.length} of ${group.quantity} issued (${e instanceof Error ? e.message : "provider error"})`,
            );
            break;
          }
        }
      }
    } catch (e) {
      if (items.length === 0 && groups.length === 1) {
        throw mapProviderError(e, offer, provider);
      }
      failures.push(
        `${group.serviceLabel}: none issued (${e instanceof Error ? e.message : "provider error"})`,
      );
      continue;
    }
    if (rentedList.length === 0) {
      failures.push(`${group.serviceLabel}: none issued (provider returned no numbers)`);
      continue;
    }
    if (rentedList.length < group.quantity) {
      failures.push(
        `${group.serviceLabel}: ${rentedList.length} of ${group.quantity} issued — charged only for issued numbers`,
      );
    }
    for (const rented of rentedList.slice(0, group.quantity)) {
      items.push({
        offer,
        offers: group.offers,
        serverId: offer.serverId,
        serverName: serverById(offer.serverId).name,
        providerId: provider.id,
        providerIsReal: provider.isReal,
        rented,
        unitPrice: group.unitPrice,
        providerPrice: rented.price ?? group.providerCostPerNumber ?? offer.providerPrice,
        serviceLabel: group.serviceLabel,
      });
    }
  }

  if (items.length === 0) {
    throw new ApiError(
      409,
      failures.length > 0
        ? `No numbers could be issued — you were not charged. ${failures.join("; ")}`
        : "No numbers could be issued — you were not charged.",
    );
  }

  const chargedTotal = round2(items.reduce((sum, item) => sum + item.unitPrice, 0));
  const unitPrice =
    groups.length === 1 ? groups[0].unitPrice : round2(chargedTotal / items.length);
  return {
    items,
    requestedQuantity,
    fulfilledQuantity: items.length,
    chargedTotal,
    unitPrice,
    partialFailure: failures.length > 0 ? failures.join("; ") : null,
  };
}
