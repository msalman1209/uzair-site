"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { randomCode, randomDemoNumber, randomKey } from "./format";
import { serverById } from "./servers";
import * as api from "./api";

export interface Activation {
  id: string; service: string; country: string; countryCode: string;
  /** Server id as stored by the backend — a plain string so legacy ids
   *  (real-sim/api/area-code) never break rendering; use serverById()
   *  from lib/servers for display names. */
  server: string; serverName: string;
  number: string; price: number; status: "listening" | "received" | "expired" | "cancelled";
  code: string | null; createdAt: number; expiresAt: number; apiLink: string; refundable: boolean;
  refunded: boolean;
}
export interface Tx { id: string; type: "topup" | "purchase" | "refund" | "referral" | "transfer" | string; amount: number; desc: string; detail?: string; status?: string; date: number; }
export interface NotificationPrefs { email: boolean; sms: boolean; lowBalance: boolean; }
export interface User { name: string; email: string; notifications: NotificationPrefs; twoFactorEnabled: boolean; }
export interface Referral { name: string; date: string; earned: number; }
export interface ReferralHistory { friend: string; purchase: number; earned: number; date: string; }
export type Topup = api.ApiTopup;
export type NotificationItem = api.ApiNotification;
export const DEFAULT_NOTIFICATIONS: NotificationPrefs = { email: true, sms: true, lowBalance: false };

/** Expanded buy input (Phase 1). The contract fields are sent to
 *  POST /api/numbers/buy; the display/demo helper fields never leave
 *  the browser. expectedTotal is the UI-computed total in USD. */
export interface BuyInput {
  serverId: string;
  offerId?: string;
  serviceId?: string;
  countryCode?: string;
  quantity?: number;
  cardType?: string;
  validity?: string;
  areaCodes?: string[];
  state?: string;
  comboServiceIds?: string[];
  orderType?: string;
  serviceIds?: string[];
  expectedTotal: number;
  // Display/demo helpers (not sent to the backend):
  service?: string;
  countryName?: string;
  serverName?: string;
  unitPrice?: number;
  refundable?: boolean;
  /** Combo/Multiple bundle rows for demo activation creation. */
  bundle?: { serviceId: string; serviceName: string; price: number; countryCode: string; countryName: string }[];
}
export interface BuyResult {
  activations: Activation[];
  chargedTotal: number;
  requestedQuantity: number;
  fulfilledQuantity: number;
  partialFailure: boolean | string | null;
}

interface Store {
  user: User | null;
  login: (email: string, password: string, code?: string) => Promise<void>;
  register: (name: string, email: string, password: string, referralCode?: string) => Promise<void>;
  logout: () => void;
  updateUser: (u: User) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  forgotPassword: (email: string) => Promise<string>;
  resetPassword: (token: string, newPassword: string) => Promise<string>;
  updateNotifications: (n: NotificationPrefs) => Promise<void>;
  setup2fa: (password: string) => Promise<{ secret: string; otpauthUrl: string }>;
  verify2fa: (code: string) => Promise<void>;
  disable2fa: (password: string, code: string) => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  transferNumber: (input: { activationId?: string; phoneNumber?: string; email: string }) => Promise<void>;
  balance: number;
  topUp: (amount: number, method: string, txRef?: string) => Promise<void>;
  activations: Activation[];
  /** Returns null only on insufficient balance. A 409 price_changed
   *  from the backend is thrown as ApiError (code/currentTotal set) so
   *  the UI can surface it and refresh — never silently retried. */
  buy: (a: BuyInput) => Promise<BuyResult | null>;
  /** Re-read activations/balance from the backend (demo: no-op). */
  refresh: () => Promise<void>;
  cancelActivation: (id: string) => Promise<void>;
  simulateSms: (id: string) => Promise<void>;
  transactions: Tx[];
  walletHistory: Tx[];
  topups: Topup[];
  apiKey: string | null;
  apiKeyMasked: string | null;
  hasApiKey: boolean;
  generateKey: () => Promise<void>;
  regenerateKey: () => Promise<void>;
  revokeKey: () => Promise<void>;
  referralCode: string;
  referralLink: string;
  referralStats: { invited: number; earned: number };
  referralHistory: ReferralHistory[];
  commissionRate: number;
  referrals: Referral[];
  notifications: NotificationItem[];
  unreadCount: number;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  siteConfig: api.ApiSiteConfig | null;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  theme: "light" | "dark";
  setTheme: (t: "light" | "dark") => void;
  toggleTheme: () => void;
  notify: string | null; setNotify: (s: string | null) => void;
  /** True when the Node.js backend answered /api/health and is the data source. */
  backendMode: boolean;
  /** True only when NEXT_PUBLIC_DEMO_MODE=1 and the backend is unreachable.
   *  Demo data is fake and must always be labelled as such (see StatusBanner). */
  demoMode: boolean;
  /** True when the backend is unreachable and demo mode is NOT enabled.
   *  No fake user/balance/numbers exist in this state and auth/actions fail. */
  offline: boolean;
  /** True while a manual backend re-check (Retry) is in flight. */
  retrying: boolean;
  /** Re-run the backend health check; recovers into backend mode if it is back. */
  retryBackend: () => Promise<void>;
  /** True once the initial backend check (and session restore, if any) finished. */
  ready: boolean;
}
const Ctx = createContext<Store | null>(null);
const KEY = "uzair-site-store-v1";
const TOKEN_KEY = "uzair-site-token";
const USER_CACHE_KEY = "uzair-site-user";

/** Minimal cached user (name/email/prefs only — never balance or numbers),
 *  saved alongside the token so a refresh can restore the session
 *  immediately and a transient backend failure never looks like a logout.
 *  The backend /me response remains the source of truth and overwrites it. */
function loadCachedUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    if (!localStorage.getItem(TOKEN_KEY)) return null;
    const raw = localStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as Partial<User>;
    if (!u || typeof u.email !== "string" || typeof u.name !== "string") return null;
    return {
      name: u.name, email: u.email,
      notifications: { ...DEFAULT_NOTIFICATIONS, ...(u.notifications ?? {}) },
      twoFactorEnabled: !!u.twoFactorEnabled,
    };
  } catch { return null; }
}
function saveCachedUser(u: User | null) {
  try {
    if (u) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_CACHE_KEY);
  } catch { /* storage unavailable */ }
}
/** Demo mode is opt-in only (UI preview without a backend). Default off:
 *  an unreachable backend means an honest offline state, never fake data. */
const DEMO_MODE_ENABLED = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
export const OFFLINE_MESSAGE = "Server unavailable — please try again in a few minutes.";

function clearDemoState() {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

function load<T>(fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try { const raw = localStorage.getItem(KEY); if (!raw) return fallback; return { ...fallback, ...JSON.parse(raw) }; } catch { return fallback; }
}
const initial = { user: null as User | null, balance: 0, activations: [] as Activation[], transactions: [] as Tx[], apiKey: randomKey() as string | null, referralCode: "MUHAMMAD25" };
const DEMO_REFERRALS: Referral[] = [
  { name: "ahmed.k@example.com", date: "Nov 28, 2026", earned: 1.25 },
  { name: "sara.m@example.com", date: "Nov 20, 2026", earned: 0.80 },
  { name: "usman.r@example.com", date: "Nov 12, 2026", earned: 2.10 },
];

const toUser = (u: api.ApiUser): User => ({
  name: u.name, email: u.email,
  notifications: { ...DEFAULT_NOTIFICATIONS, ...(u.notifications ?? {}) },
  twoFactorEnabled: !!u.twoFactorEnabled,
});
const toActivation = (a: api.ApiActivation): Activation => ({
  id: a.id, service: a.service, country: a.country, countryCode: a.countryCode,
  server: a.server, serverName: a.serverName || serverById(a.server).name, number: a.number, price: a.price,
  status: a.status, code: a.code, createdAt: a.createdAt, expiresAt: a.expiresAt, apiLink: a.apiLink, refundable: a.refundable,
  refunded: !!a.refunded,
});

export function StoreProvider({ children }: { children: React.ReactNode }) {
  // --- Demo (localStorage) state: used ONLY when NEXT_PUBLIC_DEMO_MODE=1
  // and the backend is unreachable. Never a silent fallback. ---
  const [state, setState] = useState<typeof initial>(initial);
  const [loaded, setLoaded] = useState(false);
  // --- Backend state: source of truth when the backend is reachable. ---
  const emptyServer = {
    user: null as User | null, balance: 0, activations: [] as Activation[], transactions: [] as Tx[],
    topups: [] as Topup[], apiKey: null as string | null, apiKeyMasked: null as string | null, hasApiKey: false,
    referralCode: "", referralLink: "", referralStats: { invited: 0, earned: 0 },
    referralHistory: [] as ReferralHistory[], commissionRate: 0.05, referrals: [] as Referral[],
    notifications: [] as NotificationItem[], unreadCount: 0,
  };
  const [server, setServer] = useState(emptyServer);
  const [mode, setMode] = useState<"checking" | "backend" | "demo" | "offline">("checking");
  const [retrying, setRetrying] = useState(false);
  const [notify, setNotify] = useState<string | null>(null);
  const [siteConfig, setSiteConfig] = useState<api.ApiSiteConfig | null>(null);
  const [theme, setThemeState] = useState<"light" | "dark">("light");
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const soundRef = useRef(true);
  const prevStatusRef = useRef<Map<string, string>>(new Map());

  // Theme + sound preferences persist locally (independent of account).
  useEffect(() => {
    try {
      const t = localStorage.getItem("uzair-theme");
      const dark = t === "dark" || (!t && document.documentElement.classList.contains("dark"));
      setThemeState(dark ? "dark" : "light");
      document.documentElement.classList.toggle("dark", dark);
      const snd = localStorage.getItem("uzair-code-sound");
      const enabled = snd !== "off";
      setSoundEnabledState(enabled); soundRef.current = enabled;
    } catch { /* storage unavailable */ }
  }, []);
  const setTheme = useCallback((t: "light" | "dark") => {
    setThemeState(t);
    try { localStorage.setItem("uzair-theme", t); } catch { /* ignore */ }
    document.documentElement.classList.toggle("dark", t === "dark");
  }, []);
  const setSoundEnabled = useCallback((v: boolean) => {
    setSoundEnabledState(v); soundRef.current = v;
    try { localStorage.setItem("uzair-code-sound", v ? "on" : "off"); } catch { /* ignore */ }
  }, []);
  const beep = useCallback(() => {
    if (!soundRef.current || typeof window === "undefined") return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.4);
      osc.onended = () => { void ctx.close().catch(() => {}); };
    } catch { /* audio blocked until user interaction — stay silent */ }
  }, []);
  const noteTransitions = useCallback((acts: Activation[]) => {
    let received = false;
    for (const a of acts) {
      if (prevStatusRef.current.get(a.id) === "listening" && a.status === "received") received = true;
      prevStatusRef.current.set(a.id, a.status);
    }
    if (received) beep();
  }, [beep]);

  const refreshBackend = async (): Promise<"ok" | "unauthorized" | "error" | "no-token"> => {
    const token = api.getToken();
    if (!token) { setServer(s => ({ ...s, user: null })); return "no-token"; }
    try {
      // Core session data must succeed; optional panels (API key may be
      // absent, referrals/notifications) must never fail the session.
      const [meRes, walletRes, numbersRes] = await Promise.all([api.me(), api.getWallet(), api.listNumbers()]);
      const [keyRes, refRes, notifRes, cfgRes] = await Promise.allSettled([
        api.getApiKey(), api.getReferrals(), api.getNotifications(), api.getSiteConfig(),
      ]);
      const acts = numbersRes.activations.map(toActivation);
      noteTransitions(acts);
      saveCachedUser(toUser(meRes.user));
      if (cfgRes.status === "fulfilled") setSiteConfig(cfgRes.value);
      setServer(prev => ({
        user: toUser(meRes.user),
        balance: walletRes.balance,
        activations: acts,
        transactions: walletRes.history ?? walletRes.transactions ?? [],
        topups: walletRes.topups ?? [],
        apiKey: keyRes.status === "fulfilled" ? keyRes.value.key : prev.apiKey,
        apiKeyMasked: keyRes.status === "fulfilled" ? keyRes.value.masked : prev.apiKeyMasked,
        hasApiKey: keyRes.status === "fulfilled" ? !!keyRes.value.hasKey : prev.hasApiKey,
        referralCode: refRes.status === "fulfilled" ? refRes.value.code : prev.referralCode,
        referralLink: refRes.status === "fulfilled" ? (refRes.value.link ?? "") : prev.referralLink,
        referralStats: refRes.status === "fulfilled" ? refRes.value.stats : prev.referralStats,
        referralHistory: refRes.status === "fulfilled" ? (refRes.value.history ?? []) : prev.referralHistory,
        commissionRate: refRes.status === "fulfilled" ? refRes.value.commissionRate : prev.commissionRate,
        referrals: refRes.status === "fulfilled" ? refRes.value.invited : prev.referrals,
        notifications: notifRes.status === "fulfilled" ? notifRes.value.notifications : prev.notifications,
        unreadCount: notifRes.status === "fulfilled" ? notifRes.value.unreadCount : prev.unreadCount,
      }));
      return "ok";
    } catch (e) {
      if (e instanceof api.ApiError && e.status === 401) {
        // Genuine expired/invalid token: clear the session for real.
        api.setToken(null);
        saveCachedUser(null);
        setServer(s => ({ ...s, user: null }));
        return "unauthorized";
      }
      // Transient failure (network/backend hiccup): keep token + cached
      // user untouched — this must never look like a logout.
      return "error";
    }
  };
  const refreshRef = useRef(refreshBackend);
  refreshRef.current = refreshBackend;

  // Backend probe (initial load + manual Retry): reachable -> backend mode
  // (+ restore session). Unreachable -> demo mode ONLY if the explicit
  // NEXT_PUBLIC_DEMO_MODE=1 flag is set; otherwise an honest offline state
  // with no fake user/balance/numbers. Stale localStorage demo state from
  // before is cleared whenever we are not in demo mode, so an old fake
  // session can never reappear as a logged-in user.
  const probeBackend = useCallback(async () => {
    const goDemo = () => {
      setState(load(initial));
      setLoaded(true);
      setMode("demo");
    };
    const goOffline = () => {
      clearDemoState();
      setLoaded(false);
      setState(initial);
      // Backend down is NOT a logout: a stored session stays signed in
      // (cached user, offline banner, actions blocked) until the backend
      // answers again or the user logs out. No token = no user, as before.
      const cached = loadCachedUser();
      setServer({ ...emptyServer, user: cached });
      setMode("offline");
    };
    try {
      // health() never rejects, but guard anyway: a failed probe must land
      // in the offline/demo state, never a red error overlay.
      const ok = await api.health().catch(() => false);
      if (ok) {
        clearDemoState();
        setLoaded(false);
        setState(initial);
        api.getSiteConfig().then(setSiteConfig).catch(() => {});
        if (api.getToken()) {
          // Restore the session BEFORE entering backend mode. `ready`
          // (mode !== "checking") is what releases the dashboard route
          // guard; flipping mode first made ready=true with user still
          // null, so every refresh bounced a valid session to /login.
          let result = await refreshRef.current();
          for (let attempt = 0; result === "error" && attempt < 2; attempt++) {
            await new Promise(r => setTimeout(r, 600));
            result = await refreshRef.current();
          }
          if (result === "error") {
            // Backend answered health but session data failed transiently:
            // stay signed in with the cached user; data refills on the
            // next refresh/poll. Only a real 401 (handled inside
            // refreshBackend) ends the session.
            const cached = loadCachedUser();
            if (cached) setServer(s => ({ ...s, user: cached }));
          }
        }
        setMode("backend");
      } else if (DEMO_MODE_ENABLED) {
        goDemo();
      } else {
        goOffline();
      }
    } catch {
      if (DEMO_MODE_ENABLED) goDemo(); else goOffline();
    }
  }, []);

  const retryBackend = useCallback(async () => {
    setRetrying(true);
    try { await probeBackend(); } finally { setRetrying(false); }
  }, [probeBackend]);

  useEffect(() => { void probeBackend(); }, [probeBackend]);

  useEffect(() => { if (loaded && mode === "demo") { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} } }, [state, loaded, mode]);

  // Demo mode only: auto-deliver SMS codes 6-9s after purchase, expire after 20 min.
  useEffect(() => {
    if (mode !== "demo") return;
    const t = setInterval(() => {
      setState(prev => {
        let changed = false;
        let gotCode = false;
        const activations = prev.activations.map(a => {
          if (a.status === "listening" && Date.now() - a.createdAt > 7000) { changed = true; gotCode = true; return { ...a, status: "received" as const, code: randomCode() }; }
          if (a.status === "listening" && Date.now() > a.expiresAt) { changed = true; return { ...a, status: "expired" as const }; }
          return a;
        });
        if (gotCode) setTimeout(() => beep(), 0);
        return changed ? { ...prev, activations } : prev;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [mode, beep]);

  // Backend mode only: poll while any activation is listening, so codes
  // delivered server-side (~7s after purchase) show up within seconds.
  const hasListening = mode === "backend" && server.activations.some(a => a.status === "listening");
  useEffect(() => {
    if (!hasListening) return;
    const t = setInterval(() => { void refreshRef.current(); }, 5000);
    return () => clearInterval(t);
  }, [hasListening]);

  useEffect(() => { if (notify) { const t = setTimeout(() => setNotify(null), 3500); return () => clearTimeout(t); } }, [notify]);

  const backendMode = mode === "backend";
  const demoMode = mode === "demo";
  const offline = mode === "offline";
  const ready = mode !== "checking";

  const value: Store = useMemo(() => {
    // ---- Demo-mode implementations (NEXT_PUBLIC_DEMO_MODE=1 only) ----
    const demoLogin = (email: string) =>
      setState(p => ({ ...p, user: { name: email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, c => c.toUpperCase()), email, notifications: { ...DEFAULT_NOTIFICATIONS }, twoFactorEnabled: false } }));
    const demoTopUp = (amount: number, method: string) =>
      setState(p => ({ ...p, balance: +(p.balance + amount).toFixed(2), transactions: [{ id: `tx-${Date.now()}`, type: "topup", amount, desc: `Top-up via ${method}`, detail: "Demo top-up (simulated)", status: "completed", date: Date.now() }, ...p.transactions] }));
    const demoBuy = (a: BuyInput): BuyResult | null => {
      const total = Math.round(a.expectedTotal * 100) / 100;
      if (state.balance < total) return null;
      const quantity = Math.max(1, Math.floor(a.quantity ?? 1));
      const serverName = a.serverName || serverById(a.serverId).name;
      const now = Date.now();
      const mk = (service: string, countryCode: string, countryName: string, price: number, i: number): Activation => ({
        id: `act-${now}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        service, country: countryName, countryCode,
        server: a.serverId, serverName,
        number: randomDemoNumber(countryCode), price,
        status: "listening", code: null, createdAt: now,
        // Simulated numbers expire in 20 minutes; real rental validity
        // comes from the backend activation, never invented here.
        expiresAt: now + 20 * 60 * 1000,
        apiLink: `${typeof window !== "undefined" ? window.location.origin : ""}/api/v1/orders/demo-${Math.random().toString(36).slice(2, 10)}`,
        refundable: a.refundable ?? false, refunded: false,
      });
      let activations: Activation[] = [];
      let requested = quantity;
      if (a.orderType === "combo" && a.bundle && a.bundle.length > 0) {
        // Combo = ONE number carrying every bundled service.
        requested = 1;
        activations = [mk(a.bundle.map((b) => b.serviceName).join(" + "), a.bundle[0].countryCode, a.bundle[0].countryName, total, 0)];
      } else if (a.orderType === "multiple" && a.bundle && a.bundle.length > 0) {
        // Multiple = quantity numbers PER service.
        requested = a.bundle.length * quantity;
        let i = 0;
        for (const b of a.bundle) {
          for (let q = 0; q < quantity; q++) activations.push(mk(b.serviceName, b.countryCode, b.countryName, b.price, i++));
        }
      } else {
        const unit = a.unitPrice ?? Math.round((total / quantity) * 100) / 100;
        activations = Array.from({ length: quantity }, (_, i) =>
          mk(a.service || a.serviceId || "Number", a.countryCode || "US", a.countryName || "United States", unit, i));
      }
      const label = a.orderType === "combo"
        ? `Combo number (${serverName})`
        : `${a.service || activations[0]?.service || "Number"} number${activations.length > 1 ? ` ×${activations.length}` : ""} (${serverName})`;
      setState(p => ({
        ...p,
        balance: +(p.balance - total).toFixed(2),
        activations: [...activations, ...p.activations],
        transactions: [{ id: `tx-${now}`, type: "purchase", amount: -total, desc: label, status: "completed", date: now }, ...p.transactions],
      }));
      return { activations, chargedTotal: total, requestedQuantity: requested, fulfilledQuantity: activations.length, partialFailure: null };
    };

    // Offline (or still checking): nothing may succeed against fake data.
    const requireBackendOrDemo = () => {
      if (!backendMode && !demoMode) throw new api.ApiError(0, OFFLINE_MESSAGE);
    };

    return {
      // Offline keeps the cached session user (backend down ≠ logged out);
      // with no stored token loadCachedUser() is null, so nothing fake.
      user: backendMode || offline ? server.user : demoMode ? state.user : null,
      login: async (email, password, code) => {
        requireBackendOrDemo();
        if (backendMode) {
          const res = await api.login({ email, password, code: code || undefined });
          api.setToken(res.token);
          saveCachedUser(toUser(res.user));
          setServer(s => ({ ...s, user: toUser(res.user) }));
          await refreshRef.current();
        } else {
          void password; // demo mode: any email + 4-char password works (validated by the page)
          demoLogin(email);
        }
      },
      register: async (name, email, password, referralCode) => {
        requireBackendOrDemo();
        if (backendMode) {
          const res = await api.register({ name, email, password, referralCode: referralCode || undefined });
          api.setToken(res.token);
          saveCachedUser(toUser(res.user));
          setServer(s => ({ ...s, user: toUser(res.user) }));
          await refreshRef.current();
        } else {
          demoLogin(email);
          setState(p => ({ ...p, user: { name, email, notifications: { ...DEFAULT_NOTIFICATIONS }, twoFactorEnabled: false } }));
        }
      },
      logout: () => {
        api.setToken(null);
        saveCachedUser(null);
        try { localStorage.removeItem(TOKEN_KEY); } catch {}
        if (!DEMO_MODE_ENABLED) clearDemoState();
        setServer(emptyServer); prevStatusRef.current.clear();
        setState(p => ({ ...p, user: null }));
      },
      updateUser: async (u) => {
        requireBackendOrDemo();
        if (backendMode) {
          await api.updateMe({ name: u.name });
          await refreshRef.current();
        } else {
          setState(p => ({ ...p, user: u }));
        }
      },
      changePassword: async (currentPassword, newPassword) => {
        requireBackendOrDemo();
        if (backendMode) { const r = await api.changePassword({ currentPassword, newPassword }); if (r.token) api.setToken(r.token); }
        // Demo mode has no stored password to check — the page just confirms.
      },
      forgotPassword: async (email) => {
        requireBackendOrDemo();
        if (backendMode) { const r = await api.forgotPassword(email); return r.message; }
        return "Demo mode — no email is sent. Password reset is simulated only.";
      },
      resetPassword: async (token, newPassword) => {
        if (!backendMode) throw new api.ApiError(0, demoMode ? "Password reset is not available in demo mode." : OFFLINE_MESSAGE);
        const r = await api.resetPassword({ token, newPassword });
        return r.message;
      },
      updateNotifications: async (n) => {
        requireBackendOrDemo();
        if (backendMode) { await api.updateMe({ notifications: n }); await refreshRef.current(); }
        else setState(p => (p.user ? { ...p, user: { ...p.user, notifications: n } } : p));
      },
      setup2fa: async (password) => {
        if (!backendMode) throw new api.ApiError(0, demoMode ? "Two-factor authentication is not available in demo mode." : OFFLINE_MESSAGE);
        return api.setup2fa(password);
      },
      verify2fa: async (code) => {
        if (!backendMode) throw new api.ApiError(0, demoMode ? "Two-factor authentication is not available in demo mode." : OFFLINE_MESSAGE);
        await api.verify2fa(code); await refreshRef.current();
      },
      disable2fa: async (password, code) => {
        if (!backendMode) throw new api.ApiError(0, demoMode ? "Two-factor authentication is not available in demo mode." : OFFLINE_MESSAGE);
        await api.disable2fa({ password, code }); await refreshRef.current();
      },
      signOutEverywhere: async () => {
        if (!backendMode) throw new api.ApiError(0, demoMode ? "Sessions are not available in demo mode." : OFFLINE_MESSAGE);
        await api.signOutEverywhere();
        saveCachedUser(null);
      },
      deleteAccount: async (password) => {
        if (!backendMode) throw new api.ApiError(0, demoMode ? "Account deletion is not available in demo mode." : OFFLINE_MESSAGE);
        await api.deleteAccount({ password, confirm: "DELETE" });
        saveCachedUser(null);
      },
      transferNumber: async (input) => {
        requireBackendOrDemo();
        if (backendMode) { await api.transferNumber(input); await refreshRef.current(); }
        else {
          setState(p => {
            const act = p.activations.find(x => x.id === input.activationId || x.number === input.phoneNumber);
            if (!act) return p;
            return { ...p, activations: p.activations.filter(x => x.id !== act.id),
              transactions: [{ id: `tx-${Date.now()}`, type: "transfer", amount: 0, desc: `Transferred ${act.number} to ${input.email}`, detail: "Demo transfer (simulated)", status: "completed", date: Date.now() }, ...p.transactions] };
          });
        }
      },
      balance: backendMode ? server.balance : demoMode ? state.balance : 0,
      topUp: async (amount, method, txRef) => {
        requireBackendOrDemo();
        if (backendMode) {
          // Backend accepts USDT_TRC20|BTC|ETH; the wallet page passes display
          // labels ("USDT (TRC20)") — the backend normalises those too.
          // Submit only records the payment for operator verification; the
          // balance is credited later, when the operator approves it.
          const topup = await api.createTopup({ amount, method });
          await api.submitTopup(topup.id, txRef);
          await refreshRef.current();
        } else {
          demoTopUp(amount, method);
        }
      },
      activations: backendMode ? server.activations : demoMode ? state.activations : [],
      buy: async (a) => {
        requireBackendOrDemo();
        if (backendMode) {
          try {
            const res = await api.buyNumber({
              serverId: a.serverId,
              offerId: a.offerId,
              serviceId: a.serviceId,
              countryCode: a.countryCode,
              quantity: a.quantity,
              cardType: a.cardType,
              validity: a.validity,
              areaCodes: a.areaCodes && a.areaCodes.length ? a.areaCodes : undefined,
              state: a.state || undefined,
              comboServiceIds: a.comboServiceIds && a.comboServiceIds.length ? a.comboServiceIds : undefined,
              orderType: a.orderType,
              serviceIds: a.serviceIds && a.serviceIds.length ? a.serviceIds : undefined,
              expectedTotal: Math.round(a.expectedTotal * 100) / 100,
            });
            await refreshRef.current();
            const activations = (res.activations && res.activations.length
              ? res.activations
              : res.activation ? [res.activation] : []).map(toActivation);
            return {
              activations,
              chargedTotal: res.chargedTotal ?? a.expectedTotal,
              requestedQuantity: res.requestedQuantity ?? a.quantity ?? activations.length,
              fulfilledQuantity: res.fulfilledQuantity ?? activations.length,
              partialFailure: res.partialFailure ?? null,
            };
          } catch (e) {
            if (e instanceof api.ApiError && e.status === 402) return null; // insufficient balance
            // 409 price_changed (and everything else) propagates: the UI
            // surfaces the new price and refreshes; no silent retry/charge.
            throw e;
          }
        }
        return demoBuy(a);
      },
      refresh: async () => {
        if (backendMode) await refreshRef.current();
        // Demo state is already local and current; nothing to re-read.
      },
      cancelActivation: async (id) => {
        requireBackendOrDemo();
        if (backendMode) {
          await api.cancelNumber(id);
          await refreshRef.current();
        } else {
          setState(p => {
            const act = p.activations.find(x => x.id === id);
            if (!act || act.code || act.status !== "listening") return p;
            return { ...p, balance: +(p.balance + act.price).toFixed(2), activations: p.activations.map(x => x.id === id ? { ...x, status: "cancelled" as const, refunded: true } : x), transactions: [{ id: `tx-${Date.now()}`, type: "refund", amount: act.price, desc: `Refund — ${act.service} number cancelled`, status: "completed", date: Date.now() }, ...p.transactions] };
          });
        }
      },
      simulateSms: async (id) => {
        requireBackendOrDemo();
        if (backendMode) {
          await api.simulateSms(id);
          await refreshRef.current();
        } else {
          setState(p => ({ ...p, activations: p.activations.map(x => x.id === id && x.status === "listening" ? { ...x, status: "received" as const, code: randomCode() } : x) }));
        }
      },
      transactions: backendMode ? server.transactions : demoMode ? state.transactions : [],
      walletHistory: backendMode ? server.transactions : demoMode ? state.transactions : [],
      topups: backendMode ? server.topups : [],
      apiKey: backendMode ? server.apiKey : demoMode ? state.apiKey : null,
      apiKeyMasked: backendMode ? server.apiKeyMasked : demoMode && state.apiKey ? state.apiKey.slice(0, 8) + "••••••••" + state.apiKey.slice(-4) : null,
      hasApiKey: backendMode ? server.hasApiKey : demoMode ? !!state.apiKey : false,
      generateKey: async () => {
        requireBackendOrDemo();
        if (backendMode) { const r = await api.generateApiKey(); setServer(s => ({ ...s, apiKey: r.key, apiKeyMasked: r.masked, hasApiKey: !!r.hasKey })); }
        else setState(p => ({ ...p, apiKey: randomKey() }));
      },
      regenerateKey: async () => {
        requireBackendOrDemo();
        if (backendMode) { const r = await api.regenerateApiKey(); setServer(s => ({ ...s, apiKey: r.key, apiKeyMasked: r.masked, hasApiKey: !!r.hasKey })); }
        else setState(p => ({ ...p, apiKey: randomKey() }));
      },
      revokeKey: async () => {
        requireBackendOrDemo();
        if (backendMode) { const r = await api.revokeApiKey(); setServer(s => ({ ...s, apiKey: r.key, apiKeyMasked: r.masked, hasApiKey: !!r.hasKey })); }
        else setState(p => ({ ...p, apiKey: null }));
      },
      referralCode: backendMode ? server.referralCode : demoMode ? state.referralCode : "",
      referralLink: backendMode ? server.referralLink : "",
      referralStats: backendMode ? server.referralStats : demoMode ? { invited: DEMO_REFERRALS.length, earned: +DEMO_REFERRALS.reduce((a, r) => a + r.earned, 0).toFixed(2) } : { invited: 0, earned: 0 },
      referralHistory: backendMode ? server.referralHistory : demoMode ? DEMO_REFERRALS.map(r => ({ friend: r.name, purchase: +(r.earned / 0.05).toFixed(2), earned: r.earned, date: r.date })) : [],
      commissionRate: backendMode ? server.commissionRate : 0.05,
      referrals: backendMode ? server.referrals : demoMode ? DEMO_REFERRALS : [],
      notifications: backendMode ? server.notifications : [],
      unreadCount: backendMode ? server.unreadCount : 0,
      markNotificationRead: async (id) => {
        if (!backendMode) return;
        setServer(s => ({ ...s, notifications: s.notifications.map(n => n.id === id ? { ...n, read: true } : n), unreadCount: Math.max(0, s.unreadCount - (s.notifications.find(n => n.id === id && !n.read) ? 1 : 0)) }));
        try { await api.markNotificationRead(id); } catch { await refreshRef.current(); }
      },
      markAllNotificationsRead: async () => {
        if (!backendMode) return;
        setServer(s => ({ ...s, notifications: s.notifications.map(n => ({ ...n, read: true })), unreadCount: 0 }));
        try { await api.markAllNotificationsRead(); } catch { await refreshRef.current(); }
      },
      siteConfig,
      soundEnabled, setSoundEnabled,
      theme, setTheme, toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark"),
      notify, setNotify,
      backendMode,
      demoMode,
      offline,
      retrying,
      retryBackend,
      ready,
    };
  }, [state, server, notify, backendMode, demoMode, offline, retrying, retryBackend, ready, siteConfig, soundEnabled, setSoundEnabled, theme, setTheme]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useStore() { const c = useContext(Ctx); if (!c) throw new Error("useStore must be used inside StoreProvider"); return c; }
export function useAuth() { return useStore(); }
