/**
 * Our server products — five servers plus the combined All in One view.
 * These are the only static definitions on the frontend: services,
 * countries, stock and prices are dynamic provider data served by
 * GET /api/catalog (see lib/api.ts); there is no static catalog list.
 *
 * Honesty rules baked into this copy:
 * - No automatic-refund promise anywhere. Cancellation/refund, where it
 *   exists at all, is subject to provider and server rules, so every
 *   server is `refundable: false` (no guaranteed refund).
 * - Validity/duration is whatever the live offer says; the static text
 *   here only describes the shape of the product, never a guarantee.
 */
export type ServerId = "all-in-one" | "ltr1" | "ltr2" | "str1" | "str2" | "global";

export interface Server {
  id: ServerId;
  name: string;
  tag: string;
  desc: string;
  validity: string;
  badge: string;
  /** Guaranteed refund? Always false — see header note. */
  refundable: boolean;
  features: string[];
}

const NO_AUTO_REFUND = "No automatic refund — cancellation is subject to provider/server rules";

export const SERVERS: Server[] = [
  {
    id: "all-in-one",
    name: "All in One",
    tag: "Every server in one list",
    desc: "Combined offers from LTR 1, LTR 2, STR 1, STR 2 and Global OTP in a single searchable list, each labelled with its server. Single numbers or an LTR 1 combo bundle on one number.",
    validity: "Validity shown per offer",
    badge: "Combined",
    refundable: false,
    features: ["All five servers, one search", "Server badge on every offer", "Single or combo (LTR 1) orders", NO_AUTO_REFUND],
  },
  {
    id: "ltr1",
    name: "LTR 1 - LowRate Line",
    tag: "Long-term rentals · low rate",
    desc: "Long-term rental numbers at the low rate. Pick a service, optionally narrow by area code, and choose random validity or a longer-validity option where the offer supports it.",
    validity: "Random, or >15 days (+10%) where supported",
    badge: "Long-term",
    refundable: false,
    features: ["Live services, stock and prices", "Optional area-code picker", "Quantity 1–20 per order", NO_AUTO_REFUND],
  },
  {
    id: "ltr2",
    name: "LTR 2 - Real SIM",
    tag: "Real SIM cards · USA",
    desc: "Real physical SIM numbers (USA). Non-VoIP numbers can pass checks that block virtual numbers at banks and other strict apps. Pick a service, then a rental duration from the live tiers.",
    validity: "Duration tiers shown per service",
    badge: "Real SIM",
    refundable: false,
    features: ["Real SIM / Non-VoIP numbers", "Duration picker with live tier prices", "Works where virtual numbers fail", NO_AUTO_REFUND],
  },
  {
    id: "str1",
    name: "STR 1 - USA Carrier 1",
    tag: "Short-term · USA carrier 1",
    desc: "Short-term USA numbers on carrier 1. Optionally pick a state (+20%) and/or custom area codes (+20%); surcharges stack and are shown in the total before you buy.",
    validity: "Short-term — terms shown per offer",
    badge: "USA Carrier 1",
    refundable: false,
    features: ["Live services and prices", "State selector (+20%)", "Custom area codes (+20%)", NO_AUTO_REFUND],
  },
  {
    id: "str2",
    name: "STR 2 - USA Carrier 2",
    tag: "Short-term · USA carrier 2",
    desc: "Short-term USA numbers on carrier 2. Order a single service, several services at once (Multiple), or check a specific number — an exact number can never be guaranteed, only its area-code stock can be shown.",
    validity: "Short-term — terms shown per offer",
    badge: "USA Carrier 2",
    refundable: false,
    features: ["Single, Multiple or Specific check", "Live stock shown per service", "Exact numbers cannot be guaranteed", NO_AUTO_REFUND],
  },
  {
    id: "global",
    name: "Global OTP",
    tag: "Multi-country OTP catalog",
    desc: "The live multi-country catalog: pick a service first, then a country and operator from the offers that actually exist. Only real catalog countries are shown, with their real count.",
    validity: "Terms shown per offer",
    badge: "Multi-country",
    refundable: false,
    features: ["Service first, then country", "Operator picker from real offers", "Real country count — no inflated claims", NO_AUTO_REFUND],
  },
];

/** Legacy server ids from before the Phase 1 rename, mapped to their
 *  closest current server so old activations/links stay readable. */
const LEGACY_SERVER_IDS: Record<string, ServerId> = {
  "real-sim": "ltr2",
  api: "ltr1",
  "area-code": "str1",
};

export function normalizeServerId(id: string | null | undefined): ServerId {
  if (!id) return "all-in-one";
  if (SERVERS.some((s) => s.id === id)) return id as ServerId;
  return LEGACY_SERVER_IDS[id] ?? "all-in-one";
}

export const serverById = (id: string): Server =>
  SERVERS.find((s) => s.id === normalizeServerId(id)) || SERVERS[0];
