"use client";
import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { randomCode, randomKey, randomNumber, type Country, type ServerId } from "./data";

export interface Activation {
  id: string; service: string; country: string; countryCode: string; server: ServerId; serverName: string;
  number: string; price: number; status: "listening" | "received" | "expired" | "cancelled";
  code: string | null; createdAt: number; expiresAt: number; apiLink: string; refundable: boolean;
}
export interface Tx { id: string; type: "topup" | "purchase" | "refund" | "referral"; amount: number; desc: string; date: number; }
export interface User { name: string; email: string; }

interface Store {
  user: User | null; login: (name: string, email: string) => void; logout: () => void; updateUser: (u: User) => void;
  balance: number; topUp: (amount: number, method: string) => void;
  activations: Activation[]; buy: (a: { service: string; country: Country; server: ServerId; serverName: string; price: number; refundable: boolean }) => Activation | null;
  cancelActivation: (id: string) => void; simulateSms: (id: string) => void;
  transactions: Tx[]; apiKey: string; regenerateKey: () => void;
  referralCode: string; referrals: { name: string; date: string; earned: number }[];
  notify: string | null; setNotify: (s: string | null) => void;
}
const Ctx = createContext<Store | null>(null);
const KEY = "uzair-site-store-v1";

function load<T>(fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try { const raw = localStorage.getItem(KEY); if (!raw) return fallback; return { ...fallback, ...JSON.parse(raw) }; } catch { return fallback; }
}
const initial = { user: null as User | null, balance: 25, activations: [] as Activation[], transactions: [{ id:"tx-seed", type:"topup" as const, amount:25, desc:"Welcome demo credit", date: Date.now() }] as Tx[], apiKey: randomKey(), referralCode: "MUHAMMAD25" };

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<typeof initial>(initial);
  const [loaded, setLoaded] = useState(false);
  const [notify, setNotify] = useState<string | null>(null);

  useEffect(() => { setState(load(initial)); setLoaded(true); }, []);
  useEffect(() => { if (loaded) { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} } }, [state, loaded]);

  // Auto-deliver SMS codes 6-9s after purchase, and expire after 20 min
  useEffect(() => {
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
  }, []);

  useEffect(() => { if (notify) { const t = setTimeout(() => setNotify(null), 3500); return () => clearTimeout(t); } }, [notify]);

  const value: Store = useMemo(() => ({
    user: state.user,
    login: (name, email) => setState(p => ({ ...p, user: { name, email } })),
    logout: () => setState(p => ({ ...p, user: null })),
    updateUser: (u) => setState(p => ({ ...p, user: u })),
    balance: state.balance,
    topUp: (amount, method) => setState(p => ({ ...p, balance: +(p.balance + amount).toFixed(2), transactions: [{ id: `tx-${Date.now()}`, type: "topup", amount, desc: `Top-up via ${method}`, date: Date.now() }, ...p.transactions] })),
    activations: state.activations,
    buy: (a) => {
      if (state.balance < a.price) return null;
      const act: Activation = { id: `act-${Date.now()}`, service: a.service, country: a.country.name, countryCode: a.country.code, server: a.server, serverName: a.serverName, number: randomNumber(a.country), price: a.price, status: "listening", code: null, createdAt: Date.now(), expiresAt: Date.now() + 20 * 60 * 1000, apiLink: `https://nextpva-demo.com/a/${Math.random().toString(36).slice(2, 10)}`, refundable: a.refundable };
      setState(p => ({ ...p, balance: +(p.balance - a.price).toFixed(2), activations: [act, ...p.activations], transactions: [{ id: `tx-${Date.now()}`, type: "purchase", amount: -a.price, desc: `${a.service} number (${a.serverName})`, date: Date.now() }, ...p.transactions] }));
      return act;
    },
    cancelActivation: (id) => setState(p => {
      const act = p.activations.find(x => x.id === id);
      if (!act || act.code || act.status !== "listening") return p;
      return { ...p, balance: +(p.balance + act.price).toFixed(2), activations: p.activations.map(x => x.id === id ? { ...x, status: "cancelled" as const } : x), transactions: [{ id: `tx-${Date.now()}`, type: "refund", amount: act.price, desc: `Refund — ${act.service} number cancelled`, date: Date.now() }, ...p.transactions] };
    }),
    simulateSms: (id) => setState(p => ({ ...p, activations: p.activations.map(x => x.id === id && x.status === "listening" ? { ...x, status: "received" as const, code: randomCode() } : x) })),
    transactions: state.transactions,
    apiKey: state.apiKey,
    regenerateKey: () => setState(p => ({ ...p, apiKey: randomKey() })),
    referralCode: state.referralCode,
    referrals: [
      { name: "ahmed.k@example.com", date: "Nov 28, 2026", earned: 1.25 },
      { name: "sara.m@example.com", date: "Nov 20, 2026", earned: 0.80 },
      { name: "usman.r@example.com", date: "Nov 12, 2026", earned: 2.10 },
    ],
    notify, setNotify,
  }), [state, notify]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useStore() { const c = useContext(Ctx); if (!c) throw new Error("useStore must be used inside StoreProvider"); return c; }
export function useAuth() { return useStore(); }
