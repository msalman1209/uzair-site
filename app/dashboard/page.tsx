"use client";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { useEffect, useState } from "react";
import { getCatalog, type ApiCatalog } from "@/lib/api";
import { demoCatalog } from "@/lib/demoCatalog";
import { fmt } from "@/lib/format";
import { SERVERS } from "@/lib/servers";

const STAT_ICONS: Record<string, React.ReactNode> = {
  wallet: (<path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />),
  phone: (<path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />),
  check: (<path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m6.75-4.5a9 9 0 11-18 0 9 9 0 0118 0z" />),
  receipt: (<path strokeLinecap="round" strokeLinejoin="round" d="M9 14.25l6-6m4.5-3.493V21.75l-3.75-1.5-3.75 1.5-3.75-1.5-3.75 1.5V4.757c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0111.186 0c1.1.128 1.907 1.077 1.907 2.185zM9.75 9h.008v.008H9.75V9zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm4.125 4.5a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />),
};

export default function Overview() {
  const { user, balance, activations, transactions, backendMode, demoMode, siteConfig, referralStats } = useStore();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const bannerText = siteConfig?.bannerText?.trim() || "";
  useEffect(() => {
    if (!bannerText) { setBannerDismissed(false); return; }
    try { setBannerDismissed(localStorage.getItem("uzair-banner-dismissed") === bannerText); } catch { setBannerDismissed(false); }
  }, [bannerText]);
  const dismissBanner = () => {
    setBannerDismissed(true);
    try { localStorage.setItem("uzair-banner-dismissed", bannerText); } catch { /* ignore */ }
  };
  const [catalog, setCatalog] = useState<ApiCatalog | null>(null);
  useEffect(() => {
    if (demoMode) { setCatalog(demoCatalog()); return; }
    if (!backendMode) { setCatalog(null); return; }
    let cancelled = false;
    getCatalog().then((c) => { if (!cancelled) setCatalog(c); }).catch(() => { if (!cancelled) setCatalog(null); });
    return () => { cancelled = true; };
  }, [backendMode, demoMode]);
  const active = activations.filter(a => a.status === "listening" || a.status === "received");
  const received = activations.filter(a => a.status === "received").length;
  const spent = transactions.filter(t => t.type === "purchase").reduce((s, t) => s + Math.abs(t.amount), 0);
  const stats = [
    { l: "Wallet balance", v: fmt(balance), s: "Ready to spend", icon: "wallet", tint: "bg-indigo-50 text-indigo-600 ring-indigo-600/10", action: { href: "/dashboard/wallet", label: "Add funds" } },
    { l: "Active numbers", v: String(active.length), s: `${received} code${received === 1 ? "" : "s"} received`, icon: "phone", tint: "bg-emerald-50 text-emerald-600 ring-emerald-600/10", action: null },
    { l: "Total spent", v: fmt(spent), s: "On numbers", icon: "receipt", tint: "bg-amber-50 text-amber-600 ring-amber-600/10", action: null },
    { l: "Referral earnings", v: fmt(referralStats.earned), s: `${referralStats.invited} friend${referralStats.invited === 1 ? "" : "s"} invited · 5% of purchases`, icon: "check", tint: "bg-violet-50 text-violet-600 ring-violet-600/10", action: { href: "/dashboard/referrals", label: "Invite friends" } },
  ];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Welcome back, {user?.name?.split(" ")[0] || "there"}</h1>
          <p className="page-sub">Here is what is happening with your numbers today.</p>
        </div>
        <Link href="/dashboard/buy" className="btn-primary">+ Buy a number</Link>
      </div>

      {bannerText && !bannerDismissed && (
        <div className="fade-up flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-3.5 text-sm font-semibold text-white shadow-glow">
          <span>{bannerText}</span>
          <button onClick={dismissBanner} aria-label="Dismiss banner" className="shrink-0 rounded-lg p-1.5 transition hover:bg-white/15">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(c => (
          <div key={c.l} className="card card-hover p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-500">{c.l}</p>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset ${c.tint}`}>
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">{STAT_ICONS[c.icon]}</svg>
              </span>
            </div>
            <p className="mt-2 font-display text-[1.7rem] font-bold leading-8 tracking-tight text-slate-900">{c.v}</p>
            <p className="mt-1 text-xs text-slate-400">{c.s}</p>
            {c.action && <Link href={c.action.href} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">{c.action.label}
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
            </Link>}
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="section-title">Recent activity</h2>
            <Link href="/dashboard/numbers" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">View all
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
            </Link>
          </div>
          {activations.length === 0 ? (
            <div className="mt-5 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" /></svg>
              </span>
              <p className="mt-3 text-sm font-semibold text-slate-900">No recent activity yet</p>
              <p className="mt-1 text-sm text-slate-500">Buy your first number and it will show up here, listening for its code.</p>
              <Link href="/dashboard/buy" className="btn-primary mt-4 !px-4 !py-2">Buy a number</Link>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {activations.slice(0, 5).map(a => (
                <div key={a.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 font-display text-xs font-bold text-indigo-700">{a.service.charAt(0)}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{a.service}</p>
                      <p className="truncate font-mono text-xs text-slate-500">{a.number}</p>
                    </div>
                  </div>
                  <span className={a.status === "received" ? "badge-emerald" : a.status === "listening" ? "badge-amber" : "badge-slate"}>
                    {a.status === "received" ? `Code: ${a.code}` : a.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5 sm:p-6">
          <h2 className="section-title">Recent transactions</h2>
          {transactions.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No transactions yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {transactions.slice(0, 5).map(t => (
                <div key={t.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${t.amount >= 0 ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"}`}>{t.amount >= 0 ? "+" : "−"}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{t.desc}</p>
                      <p className="text-xs text-slate-400">{new Date(t.date).toLocaleString()}</p>
                    </div>
                  </div>
                  <span className={`shrink-0 text-sm font-bold ${t.amount >= 0 ? "text-emerald-600" : "text-slate-900"}`}>{t.amount >= 0 ? "+" : ""}{fmt(t.amount)}</span>
                </div>
              ))}
            </div>
          )}
          <Link href="/dashboard/wallet" className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:text-indigo-700">Wallet &amp; history
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
          </Link>
        </div>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Quick buy — five servers + All in One</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SERVERS.map(s => (
            <Link key={s.id} href={`/dashboard/buy?server=${s.id}`} className="group rounded-2xl border border-slate-200 p-4 transition-all hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-lift">
              <p className="font-display font-bold text-slate-900">{s.name}</p>
              <p className="mt-0.5 text-xs text-slate-500">{s.tag}</p>
              <p className="mt-1.5 text-xs font-medium text-slate-400">{(() => {
                const entry = catalog?.catalog?.servers?.[s.id];
                const offers = entry?.offers?.length ? entry.offers
                  : s.id === "all-in-one" ? ["ltr1", "ltr2", "str1", "str2", "global"].flatMap((id) => catalog?.catalog?.servers?.[id]?.offers ?? []) : [];
                if (!offers.length) return demoMode ? "Demo catalog unavailable" : "Catalog unavailable";
                const services = entry?.serviceCount ?? new Set(offers.map((o) => o.serviceId)).size;
                const countries = entry?.countryCount ?? new Set(offers.map((o) => o.countryCode)).size;
                return `${services.toLocaleString()} services · ${countries.toLocaleString()} countries${demoMode ? " · demo" : ""}`;
              })()}</p>
              <p className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-indigo-600">{(() => { const offers = catalog?.catalog?.servers?.[s.id]?.offers?.length ? catalog.catalog.servers[s.id].offers : s.id === "all-in-one" ? ["ltr1", "ltr2", "str1", "str2", "global"].flatMap((id) => catalog?.catalog?.servers?.[id]?.offers ?? []) : []; return offers.length ? `From ${fmt(Math.min(...offers.map((o) => o.price)))}` : "View live prices"; })()}
                <svg className="h-4 w-4 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
              </p>
            </Link>
          ))}
        </div>
      </div>

    </div>
  );
}
