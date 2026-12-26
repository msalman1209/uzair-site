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
}
export interface Tx { id: string; type: "topup" | "purchase" | "refund" | "referral"; amount: number; desc: string; date: number; }
export interface User { name: string; email: string; }
export interface Referral { name: string; date: string; earned: number; }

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
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, referralCode?: string) => Promise<void>;
  logout: () => void;
  updateUser: (u: User) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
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
  apiKey: string;
  regenerateKey: () => Promise<void>;
  referralCode: string;
  referrals: Referral[];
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
const initial = { user: null as User | null, balance: 0, activations: [] as Activation[], transactions: [] as Tx[], apiKey: randomKey(), referralCode: "MUHAMMAD25" };
const DEMO_REFERRALS: Referral[] = [
  { name: "ahmed.k@example.com", date: "Nov 28, 2026", earned: 1.25 },
  { name: "sara.m@example.com", date: "Nov 20, 2026", earned: 0.80 },
  { name: "usman.r@example.com", date: "Nov 12, 2026", earned: 2.10 },
];

const toActivation = (a: api.ApiActivation): Activation => ({
  id: a.id, service: a.service, country: a.country, countryCode: a.countryCode,
  server: a.server, serverName: a.serverName || serverById(a.server).name, number: a.number, price: a.price,
  status: a.status, code: a.code, createdAt: a.createdAt, expiresAt: a.expiresAt, apiLink: a.apiLink, refundable: a.refundable,
});

export function StoreProvider({ children }: { children: React.ReactNode }) {
  // --- Demo (localStorage) state: used ONLY when NEXT_PUBLIC_DEMO_MODE=1
  // and the backend is unreachable. Never a silent fallback. ---
  const [state, setState] = useState<typeof initial>(initial);
  const [loaded, setLoaded] = useState(false);
  // --- Backend state: source of truth when the backend is reachable. ---
  const [server, setServer] = useState<{
    user: User | null; balance: number; activations: Activation[]; transactions: Tx[];
    apiKey: string; referralCode: string; referrals: Referral[];
  }>({ user: null, balance: 0, activations: [], transactions: [], apiKey: "", referralCode: "", referrals: [] });
  const [mode, setMode] = useState<"checking" | "backend" | "demo" | "offline">("checking");
  const [retrying, setRetrying] = useState(false);
  const [notify, setNotify] = useState<string | null>(null);

  const refreshBackend = async () => {
    const token = api.getToken();
    if (!token) { setServer(s => ({ ...s, user: null })); return; }
    try {
      const [meRes, walletRes, numbersRes, keyRes, refRes] = await Promise.all([
        api.me(), api.getWallet(), api.listNumbers(), api.getApiKey(), api.getReferrals(),
      ]);
      setServer({
        user: { name: meRes.user.name, email: meRes.user.email },
        balance: walletRes.balance,
        activations: numbersRes.activations.map(toActivation),
        transactions: walletRes.transactions,
        apiKey: keyRes.key,
        referralCode: refRes.code,
        referrals: refRes.invited,
      });
    } catch (e) {
      // Token expired/invalid -> drop the session; anything else leaves state as-is.
      if (e instanceof api.ApiError && e.status === 401) {
        api.setToken(null);
        setServer(s => ({ ...s, user: null }));
      }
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
      setServer({ user: null, balance: 0, activations: [], transactions: [], apiKey: "", referralCode: "", referrals: [] });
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
        setMode("backend");
        if (api.getToken()) await refreshRef.current();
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
        const activations = prev.activations.map(a => {
          if (a.status === "listening" && Date.now() - a.createdAt > 7000) { changed = true; return { ...a, status: "received" as const, code: randomCode() }; }
          if (a.status === "listening" && Date.now() > a.expiresAt) { changed = true; return { ...a, status: "expired" as const }; }
          return a;
        });
        return changed ? { ...prev, activations } : prev;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [mode]);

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
      setState(p => ({ ...p, user: { name: email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, c => c.toUpperCase()), email } }));
    const demoTopUp = (amount: number, method: string) =>
      setState(p => ({ ...p, balance: +(p.balance + amount).toFixed(2), transactions: [{ id: `tx-${Date.now()}`, type: "topup", amount, desc: `Top-up via ${method}`, date: Date.now() }, ...p.transactions] }));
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
        apiLink: `https://nextpva-demo.com/a/${Math.random().toString(36).slice(2, 10)}`,
        refundable: a.refundable ?? false,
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
        transactions: [{ id: `tx-${now}`, type: "purchase", amount: -total, desc: label, date: now }, ...p.transactions],
      }));
      return { activations, chargedTotal: total, requestedQuantity: requested, fulfilledQuantity: activations.length, partialFailure: null };
    };

    // Offline (or still checking): nothing may succeed against fake data.
    const requireBackendOrDemo = () => {
      if (!backendMode && !demoMode) throw new api.ApiError(0, OFFLINE_MESSAGE);
    };

    return {
      user: backendMode ? server.user : demoMode ? state.user : null,
      login: async (email, password) => {
        requireBackendOrDemo();
        if (backendMode) {
          const res = await api.login({ email, password });
          api.setToken(res.token);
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
          await refreshRef.current();
        } else {
          demoLogin(email);
          setState(p => ({ ...p, user: { name, email } }));
        }
      },
      logout: () => {
        api.setToken(null);
        try { localStorage.removeItem(TOKEN_KEY); } catch {}
        if (!DEMO_MODE_ENABLED) clearDemoState();
        setServer(s => ({ ...s, user: null, activations: [], transactions: [], balance: 0, apiKey: "", referralCode: "", referrals: [] }));
        setState(p => ({ ...p, user: null }));
      },
      updateUser: async (u) => {
        requireBackendOrDemo();
        if (backendMode) {
          await api.updateMe({ name: u.name, email: u.email });
          await refreshRef.current();
        } else {
          setState(p => ({ ...p, user: u }));
        }
      },
      changePassword: async (currentPassword, newPassword) => {
        requireBackendOrDemo();
        if (backendMode) await api.changePassword({ currentPassword, newPassword });
        // Demo mode has no stored password to check — the page just confirms.
      },
      forgotPassword: async (email) => {
        requireBackendOrDemo();
        if (backendMode) await api.forgotPassword(email);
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
            return { ...p, balance: +(p.balance + act.price).toFixed(2), activations: p.activations.map(x => x.id === id ? { ...x, status: "cancelled" as const } : x), transactions: [{ id: `tx-${Date.now()}`, type: "refund", amount: act.price, desc: `Refund — ${act.service} number cancelled`, date: Date.now() }, ...p.transactions] };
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
      apiKey: backendMode ? server.apiKey : demoMode ? state.apiKey : "",
      regenerateKey: async () => {
        requireBackendOrDemo();
        if (backendMode) {
          const res = await api.regenerateApiKey();
          setServer(s => ({ ...s, apiKey: res.key }));
        } else {
          setState(p => ({ ...p, apiKey: randomKey() }));
        }
      },
      referralCode: backendMode ? server.referralCode : demoMode ? state.referralCode : "",
      referrals: backendMode ? server.referrals : demoMode ? DEMO_REFERRALS : [],
      notify, setNotify,
      backendMode,
      demoMode,
      offline,
      retrying,
      retryBackend,
      ready,
    };
  }, [state, server, notify, backendMode, demoMode, offline, retrying, retryBackend, ready]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useStore() { const c = useContext(Ctx); if (!c) throw new Error("useStore must be used inside StoreProvider"); return c; }
export function useAuth() { return useStore(); }
