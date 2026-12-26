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
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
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
  notifications: { email?: boolean; sms?: boolean; lowBalance?: boolean };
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
}

export interface ApiTx {
  id: string;
  type: "topup" | "purchase" | "refund" | "referral";
  amount: number;
  desc: string;
  date: number;
}

export interface ApiReferrals {
  code: string;
  link: string;
  commissionRate: number;
  stats: { invited: number; earned: number };
  invited: { name: string; date: string; earned: number }[];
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
    throw new ApiError(res.status, message);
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
export const login = (body: { email: string; password: string }) =>
  apiFetch<{ token: string; user: ApiUser }>("/api/auth/login", { method: "POST", body });
export const me = () => apiFetch<{ user: ApiUser }>("/api/auth/me");
export const forgotPassword = (email: string) =>
  apiFetch<{ message: string }>("/api/auth/forgot-password", { method: "POST", body: { email } });
export const updateMe = (body: { name?: string; email?: string; notifications?: Record<string, boolean> }) =>
  apiFetch<{ user: ApiUser }>("/api/auth/me", { method: "PATCH", body });
export const changePassword = (body: { currentPassword: string; newPassword: string }) =>
  apiFetch<{ message: string }>("/api/auth/change-password", { method: "POST", body });

// --- Wallet ---
export const getWallet = () => apiFetch<{ balance: number; transactions: ApiTx[] }>("/api/wallet");
export const getTopupMethods = () =>
  apiFetch<{ methods: { id: string; label: string; address: string; note: string }[] }>("/api/wallet/methods");
export const createTopup = (body: { amount: number; method: string }) =>
  apiFetch<{ id: string; amount: number; method: string; methodLabel: string; address: string; status: string }>(
    "/api/wallet/topup",
    { method: "POST", body },
  );
/** User submits "I have paid" — records the payment for operator verification.
 *  It does NOT credit the balance; only an operator approval does that. */
export const submitTopup = (id: string, txRef?: string) =>
  apiFetch<{ id: string; status: string; amount: number; txRef: string | null; message: string }>(
    `/api/wallet/topup/${id}/confirm`,
    { method: "POST", body: { txRef: txRef || "" } },
  );

// --- Catalog (dynamic provider data; no static service/country/price list) ---
export interface ApiCatalogOffer {
  serviceId: string;
  serviceName: string;
  countryCode: string;
  countryName: string;
  /** Customer price in USD. */
  price: number;
  stock: number | null;
  validityLabel: string | null;
  minDays: number | null;
  maxDays: number | null;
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

// --- Numbers ---
export const buyNumber = (body: { serviceId: string; service?: string; countryCode: string; serverId: string }) =>
  apiFetch<{ activation: ApiActivation }>("/api/numbers/buy", { method: "POST", body });
export const listNumbers = () => apiFetch<{ activations: ApiActivation[] }>("/api/numbers");
export const getNumber = (id: string) => apiFetch<{ activation: ApiActivation }>(`/api/numbers/${id}`);
export const cancelNumber = (id: string) =>
  apiFetch<{ activation: ApiActivation; balance: number }>(`/api/numbers/${id}/cancel`, { method: "POST" });
export const simulateSms = (id: string) =>
  apiFetch<{ activation: ApiActivation }>(`/api/numbers/${id}/simulate-sms`, { method: "POST" });

// --- API keys ---
export const getApiKey = () => apiFetch<{ key: string; masked: string; prefix: string }>("/api/api-keys");
export const regenerateApiKey = () =>
  apiFetch<{ key: string; masked: string; prefix: string }>("/api/api-keys/regenerate", { method: "POST" });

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

export interface ApiAdminProviders {
  providers: ApiAdminProvider[];
  servers: { server: string; provider: string; configured: boolean; real: boolean }[];
  pricing?: { markupPercent: number; apiccCnyUsdRate: number };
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
