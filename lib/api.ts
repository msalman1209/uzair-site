// Typed fetch client for the Node.js backend (../backend).
// Base URL comes from NEXT_PUBLIC_API_URL. When it is NOT set, requests go
// same-origin (relative "/api/...") — that is how the Vercel deployment
// works, where frontend and backend share one domain. Local dev sets it in
// .env.local (NEXT_PUBLIC_API_URL=http://localhost:4000).
// The JWT is stored in localStorage under "uzair-site-token" and attached
// as an Authorization: Bearer header. If the backend is unreachable the
// store (lib/store.tsx) enters an honest offline state (demo mode only
// behind NEXT_PUBLIC_DEMO_MODE=1) — this module never swallows that
// distinction: health() resolves false, any other call throws ApiError.

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const TOKEN_KEY = "uzair-site-token";

export class ApiError extends Error {
  status: number;
  /** Machine-readable error code from the backend body, e.g. "price_changed". */
  code: string | null;
  /** For 409 price_changed: the backend's current total, in USD. */
  currentTotal: number | null;
  constructor(status: number, message: string, code: string | null = null, currentTotal: number | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.currentTotal = currentTotal;
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable — backend mode simply won't persist the session */
  }
}

export interface ApiUser {
  id: string;
  name: string;
  email: string;
  balance: number;
  referralCode: string;
  notifications: { email: boolean; sms: boolean; lowBalance: boolean };
  twoFactorEnabled: boolean;
  createdAt: number;
}

export interface ApiActivation {
  id: string;
  service: string;
  country: string;
  countryCode: string;
  server: string;
  serverName: string;
  number: string;
  price: number;
  status: "listening" | "received" | "expired" | "cancelled";
  code: string | null;
  createdAt: number;
  expiresAt: number;
  apiLink: string;
  refundable: boolean;
  refunded: boolean;
}

export interface ApiTx {
  id: string;
  type: "topup" | "purchase" | "refund" | "referral" | "transfer" | string;
  amount: number;
  desc: string;
  detail?: string;
  status?: string;
  date: number;
}
export interface ApiTopup {
  id: string; amount: number; method: string; methodLabel: string;
  address: string; status: string; txRef: string | null;
  createdAt: number | string; confirmedAt: number | string | null;
  /** Unique exact crypto amount to send ("10.0037"), auto-detect only. */
  exactAmount: string | null;
  autoDetect: boolean;
  expiresAt: number | null;
  txHash: string | null;
  detectedAt: number | null;
  confirmations: number | null;
  /** On-chain verification of the submitted tx hash. */
  verificationStatus: "unverified" | "verified-match" | "verified-mismatch" | "already-used";
  verifiedAmount: string | null;
}
export interface ApiWallet {
  balance: number; transactions: ApiTx[]; topups: ApiTopup[]; history: ApiTx[];
}
export interface ApiTopupMethod {
  id: string; label: string; asset: string; network: string; note: string;
  minAmount: number; eta: string; address: string; configured: boolean;
  available: boolean; unavailableReason: string | null;
  /** Payments auto-detected on-chain and credited without approval. */
  autoDetect: boolean;
}
export interface ApiPendingTopup {
  id: string; amount: number; method: string; methodLabel: string;
  address: string; txRef: string | null; userEmail: string;
  createdAt: number | string; status: string;
  exactAmount: string | null; autoDetect: boolean;
  expiresAt: number | null; txHash: string | null;
  /** unverified | verified-match | verified-mismatch | already-used */
  verificationStatus: string;
  verifiedAmount: string | null;
  verifiedRecipientMasked: string | null;
  verifiedTxAt: number | null;
  verifiedConfirmations: number | null;
  verificationNote: string | null;
}
export interface ApiKeyState { key: string | null; masked: string | null; prefix: string | null; hasKey: boolean; }
export interface ApiNotification {
  id: string; type: string; title: string; body: string;
  href: string | null; read: boolean; createdAt: number | string;
}
export interface ApiSiteConfig { bannerText: string; supportTelegramUrl: string | null; }

export interface ApiReferrals {
  code: string;
  link: string;
  commissionRate: number;
  stats: { invited: number; earned: number };
  invited: { name: string; date: string; earned: number }[];
  history: { friend: string; purchase: number; earned: number; date: string }[];
}

async function apiFetch<T>(
  path: string,
  opts: { method?: string; body?: unknown; token?: string | null; headers?: Record<string, string> } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(opts.headers || {}) };
  const token = opts.token !== undefined ? opts.token : getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Backend unreachable");
  }
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const message = (json && typeof json.error === "string" && json.error) || `Request failed (HTTP ${res.status})`;
    const code = json && typeof json.code === "string" ? json.code : null;
    const currentTotal =
      json && typeof json.currentTotal === "number" ? json.currentTotal
      : json && typeof json.current_total === "number" ? json.current_total
      : null;
    throw new ApiError(res.status, message, code, currentTotal);
  }
  return (json as unknown as T) ?? ({} as T);
}

export async function health(timeoutMs = 2500): Promise<boolean> {
  // Must NEVER reject: when the backend is down this is a normal state
  // (the store shows its offline notice / explicit demo mode). A bare
  // `await fetch(...)` whose
  // rejection escapes here makes Next.js dev show an "Unhandled Runtime
  // Error: Failed to fetch" overlay, so this is written as a promise
  // chain that can only resolve to a boolean, plus a timeout race.
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    try { ctrl.abort(); } catch { /* already settled */ }
  }, timeoutMs);
  try {
    const ok = await fetch(`${API_URL}/api/health`, { signal: ctrl.signal })
      .then((res) => res.ok)
      .catch(() => false);
    return ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// --- Auth ---
export const register = (body: { name: string; email: string; password: string; referralCode?: string }) =>
  apiFetch<{ token: string; user: ApiUser }>("/api/auth/register", { method: "POST", body });
export const login = (body: { email: string; password: string; code?: string }) =>
  apiFetch<{ token: string; user: ApiUser }>("/api/auth/login", { method: "POST", body });
export const me = () => apiFetch<{ user: ApiUser }>("/api/auth/me");
export const forgotPassword = (email: string) =>
  apiFetch<{ message: string }>("/api/auth/forgot-password", { method: "POST", body: { email } });
export const updateMe = (body: { name?: string; notifications?: { email: boolean; sms: boolean; lowBalance: boolean } }) =>
  apiFetch<{ user: ApiUser }>("/api/auth/me", { method: "PATCH", body });
export const changePassword = (body: { currentPassword: string; newPassword: string }) =>
  apiFetch<{ message: string; token: string }>("/api/auth/change-password", { method: "POST", body });
export const resetPassword = (body: { token: string; newPassword: string }) =>
  apiFetch<{ message: string }>("/api/auth/reset-password", { method: "POST", body });
export const signOutEverywhere = () =>
  apiFetch<{ message: string }>("/api/auth/sign-out-everywhere", { method: "POST" });
export const setup2fa = (password: string) =>
  apiFetch<{ secret: string; otpauthUrl: string }>("/api/auth/2fa/setup", { method: "POST", body: { password } });
export const verify2fa = (code: string) =>
  apiFetch<{ message: string; user?: ApiUser }>("/api/auth/2fa/verify", { method: "POST", body: { code } });
export const disable2fa = (body: { password: string; code: string }) =>
  apiFetch<{ message: string; user?: ApiUser }>("/api/auth/2fa/disable", { method: "POST", body });
export const deleteAccount = (body: { password: string; confirm: "DELETE" }) =>
  apiFetch<{ message: string }>("/api/auth/delete-account", { method: "POST", body });

// --- Wallet ---
export const getWallet = () => apiFetch<ApiWallet>("/api/wallet");
export const getTopupMethods = () => apiFetch<{ methods: ApiTopupMethod[] }>("/api/wallet/methods");
export const getPendingTopups = (adminKey: string) =>
  apiFetch<{ pending: ApiPendingTopup[] }>("/api/wallet/topups/pending", { headers: { "X-Admin-Key": adminKey } });
export const approveTopup = (adminKey: string, id: string) =>
  apiFetch<{ message?: string; topup?: ApiPendingTopup }>(`/api/wallet/topup/${id}/approve`, { method: "POST", headers: { "X-Admin-Key": adminKey } });
export const rejectTopup = (adminKey: string, id: string) =>
  apiFetch<{ message?: string; topup?: ApiPendingTopup }>(`/api/wallet/topup/${id}/reject`, { method: "POST", headers: { "X-Admin-Key": adminKey } });
export const createTopup = (body: { amount: number; method: string }) =>
  apiFetch<ApiTopup & { note: string }>("/api/wallet/topup", { method: "POST", body });
/** Live status of one top-up (also drives server-side auto-detection). */
export const getTopup = (id: string) => apiFetch<ApiTopup>(`/api/wallet/topup/${id}`);
/** User submits "I have paid". For auto-detect invoices this triggers an
 *  immediate chain check; crediting happens on confirmed exact match. */
export const submitTopup = (id: string, txRef?: string) =>
  apiFetch<{ id: string; status: string; amount: number; txRef: string | null; verificationStatus: string; message: string }>(
    `/api/wallet/topup/${id}/confirm`,
    { method: "POST", body: { txRef: txRef || "" } },
  );

// --- Catalog (dynamic provider data; no static service/country/price list) ---
export interface ApiCatalogOffer {
  /** Stable id for this exact offer variant (server/service/country/tier). */
  offerId: string;
  /** Server this offer belongs to. In the All in One list this is the
   *  underlying server (ltr1/ltr2/str1/str2/global), shown as a badge. */
  serverId: string;
  serverName: string;
  serviceId: string;
  serviceName: string;
  countryCode: string;
  countryName: string;
  /** Customer price in USD, before UI surcharges (validity/state/area). */
  price: number;
  stock: number | null;
  validityLabel: string | null;
  minDays: number | null;
  maxDays: number | null;
  /** e.g. "USA (Non-VoIP)", "USA (Virtual)", "Canada" — chip label. */
  carrierLabel: string | null;
  /** e.g. "physical" (LTR 1 combo-eligible), "real-sim", "virtual". */
  numberType: string | null;
  operatorLabel: string | null;
  /** e.g. "first-time" / "renewal" where the offer supports card types. */
  cardType: string | null;
  /** e.g. "7 days" for LTR 2 duration tiers. */
  durationLabel: string | null;
}

export interface ApiCatalogService {
  id: string;
  name: string;
  countries: string[];
  offerCount: number;
  totalStock?: number;
}

export interface ApiCatalogCountry {
  code: string;
  name: string;
  offerCount: number;
}

/** Per-server capabilities from the backend. When present, the UI must
 *  not offer a feature the flags rule out; when absent (older backend),
 *  the Phase 1 defaults for that server apply. */
export interface ApiServerCapabilities {
  quantityMax?: number;
  cardTypes?: string[];
  validityOptions?: { id: string; label: string; surchargePercent: number }[];
  areaCodePicker?: boolean;
  combo?: boolean;
  orderTypes?: string[];
  operatorPicker?: boolean;
  countryPicker?: boolean;
  durationPicker?: boolean;
  targeting?: boolean;
  targetingSurcharges?: { statePercent: number; areaCodesPercent: number };
}

export interface ApiCatalogServer {
  available: boolean;
  source: "live" | "simulated" | "unavailable";
  stale: boolean;
  updatedAt: string | null;
  serviceCount: number;
  countryCount: number;
  offerCount: number;
  services: ApiCatalogService[];
  countries: ApiCatalogCountry[];
  offers: ApiCatalogOffer[];
  capabilities?: ApiServerCapabilities;
}

export interface ApiCatalog {
  servers: unknown[];
  catalog: {
    currency: string;
    servers: Record<string, ApiCatalogServer>;
  };
  priceFormula: string;
}

export const getCatalog = () => apiFetch<ApiCatalog>("/api/catalog");

// --- Area-code prefixes (picker data; stock is per prefix) ---
export interface ApiPrefix {
  prefix: string;
  areaCode: string;
  city: string | null;
  state: string | null;
  zipPrefixes: string[];
  stock: number | null;
}

export interface ApiPrefixes {
  supported: boolean;
  note: string | null;
  prefixes: ApiPrefix[];
}

export const getPrefixes = (params: {
  serverId: string;
  offerId?: string;
  serviceId?: string;
  countryCode?: string;
}) => {
  const q = new URLSearchParams();
  q.set("serverId", params.serverId);
  if (params.offerId) q.set("offerId", params.offerId);
  if (params.serviceId) q.set("serviceId", params.serviceId);
  if (params.countryCode) q.set("countryCode", params.countryCode);
  return apiFetch<ApiPrefixes>(`/api/catalog/prefixes?${q.toString()}`);
};

// --- Numbers ---
export interface BuyNumberInput {
  serverId: string;
  offerId?: string;
  serviceId?: string;
  countryCode?: string;
  /** Numbers requested. For STR 2 Multiple this is the quantity PER
   *  service; for All in One Combo it is always 1. */
  quantity?: number;
  cardType?: string;
  /** "random" | "15-30" (All in One) | "over-15" (LTR 1). Non-random = +10%. */
  validity?: string;
  areaCodes?: string[];
  /** US state code, STR 1 only (+20% when set). */
  state?: string;
  /** All in One Combo: every service in the bundle (LTR 1 physical). */
  comboServiceIds?: string[];
  /** "single" | "combo" | "multiple". Specific-number buys are blocked
   *  backend-side and are never sent by the UI. */
  orderType?: string;
  /** STR 2 Multiple: every selected service. */
  serviceIds?: string[];
  /** UI-computed total (rounded to cents). The backend may reject with
   *  409 code "price_changed" + currentTotal before charging; the UI
   *  must surface that and refresh, never silently retry. */
  expectedTotal?: number;
}

export interface BuyNumberResult {
  activations: ApiActivation[];
  activation: ApiActivation | null;
  requestedQuantity: number;
  fulfilledQuantity: number;
  chargedTotal: number;
  unitPrice: number | null;
  /** Truthy when fewer numbers were fulfilled than requested. */
  partialFailure: boolean | string | null;
}

export const buyNumber = (body: BuyNumberInput) =>
  apiFetch<BuyNumberResult>("/api/numbers/buy", { method: "POST", body });

/** STR 2 specific-number check. The backend can never guarantee an exact
 *  number (canGuarantee is always false); it only reports prefix stock. */
export interface CheckSpecificResult {
  canGuarantee: false;
  exactAvailable: null;
  areaCode: string | null;
  prefixStock: number | null;
  message: string;
}

export const checkSpecificNumber = (body: {
  serverId: string;
  phoneNumber: string;
  serviceId?: string;
  offerId?: string;
  countryCode?: string;
}) =>
  apiFetch<CheckSpecificResult>("/api/numbers/check-specific", {
    method: "POST",
    // Backend reads `phone`; aliases included for compatibility.
    body: { ...body, phone: body.phoneNumber, number: body.phoneNumber },
  });

export const listNumbers = () => apiFetch<{ activations: ApiActivation[] }>("/api/numbers");
export const getNumber = (id: string) => apiFetch<{ activation: ApiActivation }>(`/api/numbers/${id}`);
export const cancelNumber = (id: string) =>
  apiFetch<{ activation: ApiActivation; balance: number }>(`/api/numbers/${id}/cancel`, { method: "POST" });
export const simulateSms = (id: string) =>
  apiFetch<{ activation: ApiActivation }>(`/api/numbers/${id}/simulate-sms`, { method: "POST" });
export const transferNumber = (body: { activationId?: string; phoneNumber?: string; email: string }) =>
  apiFetch<{ message: string; activation?: ApiActivation }>("/api/numbers/transfer", { method: "POST", body });

// --- API keys ---
export const getApiKey = () => apiFetch<ApiKeyState>("/api/api-keys");
export const generateApiKey = () => apiFetch<ApiKeyState>("/api/api-keys/generate", { method: "POST" });
export const regenerateApiKey = () => apiFetch<ApiKeyState>("/api/api-keys/regenerate", { method: "POST" });
export const revokeApiKey = () => apiFetch<ApiKeyState>("/api/api-keys/revoke", { method: "POST" });

// --- Providers (admin) ---
export interface ApiAdminProvider {
  id: string;
  name: string;
  real: boolean;
  configured: boolean;
  connected: boolean;
  balance: number | null;
  balanceUnit: string | null;
  error: string | null;
  note: string;
  baseUrl?: string;
}

export interface ApiWalletMethodAdminStatus {
  id: string;
  label: string;
  network: string;
  configured: boolean;
  autoDetect: boolean;
  addressMasked: string | null;
  formatValid: boolean;
  misconfigured: boolean;
  reason: string | null;
}

export interface ApiAdminProviders {
  providers: ApiAdminProvider[];
  walletMethods?: ApiWalletMethodAdminStatus[];
  servers: { server: string; provider: string; configured: boolean; real: boolean }[];
  pricing?: {
    markupPercent: number;
    /** Current CNY→USD rate actually in use. Admin-only display. */
    apiccCnyUsdRate: number;
    apiccFx?: {
      rate: number;
      source: "frankfurter" | "open-er-api" | "env" | "stale";
      fetchedAt: string | null;
      liveEnabled: boolean;
    };
  };
}

/** Operator-only provider status. The admin key is sent only to our own
 *  backend in the X-Admin-Key header; it is never stored by this module. */
export const getProvidersAdmin = (adminKey: string) =>
  apiFetch<ApiAdminProviders>("/api/providers/admin", {
    headers: { "X-Admin-Key": adminKey },
  });

// --- Referrals ---
export const getReferrals = () => apiFetch<ApiReferrals>("/api/referrals");
export const applyReferral = (code: string) =>
  apiFetch<{ ok: boolean; referrer: string }>("/api/referrals/apply", { method: "POST", body: { code } });

// --- Notifications + site config ---
export const getNotifications = () =>
  apiFetch<{ notifications: ApiNotification[]; unreadCount: number }>("/api/notifications");
export const markNotificationRead = (id: string) =>
  apiFetch<{ message?: string }>(`/api/notifications/${id}/read`, { method: "POST" });
export const markAllNotificationsRead = () =>
  apiFetch<{ message?: string }>("/api/notifications/read-all", { method: "POST" });
export const getSiteConfig = () => apiFetch<ApiSiteConfig>("/api/site-config");

/** Public API base shown in docs: the configured API origin, or the
 *  current site origin when same-origin. Never a demo domain. */
export function publicApiBase(): string {
  if (API_URL) return `${API_URL.replace(/\/$/, "")}/api/v1`;
  if (typeof window !== "undefined") return `${window.location.origin}/api/v1`;
  return "/api/v1";
}
