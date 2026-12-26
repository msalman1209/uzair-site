"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { getCatalog, type ApiCatalog } from "@/lib/api";
import { CATEGORIES, COUNTRIES, SERVICES, SERVERS, fmt, priceFor, serverById, type Service, type ServerId } from "@/lib/data";

export default function Buy() {
  const { balance, buy, setNotify, backendMode, demoMode, offline } = useStore(); const router = useRouter();
  const [server, setServer] = useState<ServerId>("global");
  const [query, setQuery] = useState(""); const [cat, setCat] = useState("All");
  const [service, setService] = useState(SERVICES[0]);
  const [countryCode, setCountryCode] = useState("US");
  const [catalog, setCatalog] = useState<ApiCatalog | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const country = COUNTRIES.find(c => c.code === countryCode) || COUNTRIES[0];
  const srv = serverById(server);
  const filtered = useMemo(() => SERVICES.filter(s => (cat === "All" || s.category === cat) && s.name.toLowerCase().includes(query.toLowerCase())), [query, cat]);

  // Prices come from the backend catalog API (live provider prices +
  // markup, cached server-side) whenever the backend is reachable. The
  // static lib/data.ts prices are used ONLY in explicit demo mode / the
  // offline state — never as a silent fallback for a failed catalog fetch,
  // so a fake or below-cost price is never shown in backend mode.
  useEffect(() => {
    if (!backendMode) { setCatalog(null); setCatalogFailed(false); return; }
    let cancelled = false;
    setCatalogFailed(false);
    getCatalog()
      .then(c => { if (!cancelled) setCatalog(c); })
      .catch(() => { if (!cancelled) { setCatalog(null); setCatalogFailed(true); } });
    return () => { cancelled = true; };
  }, [backendMode]);

  const priceOf = (s: Service): number | null => {
    if (demoMode || offline) return priceFor(s, srv, country);
    if (!backendMode || !catalog) return null; // still checking / loading prices
    return catalog.pricing?.servers?.[server]?.prices?.[s.name]?.[country.code] ?? null;
  };
  const price = priceOf(service);
  const pricesLoading = !demoMode && !offline && (!backendMode || (!catalog && !catalogFailed));
  const insufficient = price !== null && balance < price;
  const doBuy = async () => {
    if (price === null) { setNotify("This number is temporarily unavailable — please try another service, country or server."); return; }
    try {
      const act = await buy({ service: service.name, country, server, serverName: srv.name, price, refundable: srv.refundable });
      if (!act) { setNotify("Insufficient balance — please top up first."); return; }
      setNotify(`Number bought for ${service.name} — listening for SMS. Code arrives in a few seconds (demo).`);
      router.push("/dashboard/numbers");
    } catch (e) {
      setNotify(e instanceof Error && e.message ? e.message : "Could not buy the number — please try again.");
    }
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Buy a number</h1>
          <p className="page-sub">One search spans all four servers with live prices. Fees are shown before you confirm — never added after.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-1.5 text-sm font-bold text-white shadow-sm">Balance {fmt(balance)}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SERVERS.map(s => {
          const selected = server === s.id;
          return (
            <button key={s.id} onClick={() => setServer(s.id)} className={`relative rounded-2xl border p-4 text-left transition-all duration-150 ${selected ? "border-indigo-600 bg-indigo-50/60 shadow-glow ring-2 ring-indigo-600/20" : "border-slate-200/80 bg-white shadow-card hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-lift"}`}>
              {selected && (
                <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                </span>
              )}
              <span className="badge-indigo">{s.badge}</span>
              <p className="mt-2.5 font-display font-bold tracking-tight text-slate-900">{s.name}</p>
              <p className="text-xs leading-5 text-slate-500">{s.tag}</p>
              <p className="mt-1.5 text-xs font-medium text-slate-400">{s.validity}</p>
            </button>
          );
        })}
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-indigo-200/70 bg-indigo-50/70 px-4 py-3.5">
        <svg className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12v-.008z" /></svg>
        <div className="text-sm">
          <p className="font-semibold text-slate-900">{srv.name}: {srv.desc}</p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">{srv.refundable ? "Refundable: cancel with no code for a wallet refund." : "Non-refundable: please check the service and number carefully before buying."}</p>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search a service — WhatsApp, TikTok, Google…" className="input !pl-10" />
            </div>
            <select value={countryCode} onChange={e => setCountryCode(e.target.value)} className="input sm:w-64" aria-label="Country">{COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.dial})</option>)}</select>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {CATEGORIES.map(c => (
              <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${cat === c ? "bg-slate-900 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{c}</button>
            ))}
          </div>
          <p className="mt-4 text-xs font-medium text-slate-400">{filtered.length} service{filtered.length === 1 ? "" : "s"} · {srv.name} · {country.name}</p>
          <div className="scroll-slim mt-3 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {filtered.map(s => {
              const p = priceOf(s);
              const selected = service.name === s.name;
              return (
                <button key={s.name} onClick={() => setService(s)} className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left transition-all ${selected ? "border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-600/15" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"}`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold ${selected ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700"}`}>{s.name.charAt(0)}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-900">{s.name}</span>
                      <span className="text-xs text-slate-400">{s.category}{s.popular ? " · Popular" : ""}</span>
                    </span>
                  </span>
                  <span className="shrink-0 font-display font-bold text-slate-900">{p === null ? (pricesLoading ? "…" : "Unavailable") : fmt(p)}</span>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="col-span-2 rounded-2xl border-2 border-dashed border-slate-200 py-8 text-center">
                <p className="text-sm font-semibold text-slate-900">No service matches “{query}”.</p>
                <p className="mt-1 text-sm text-slate-500">Try another name.</p>
              </div>
            )}
          </div>
        </div>

        <div className="card overflow-hidden lg:sticky lg:top-24">
          <div className="bg-slate-950 px-5 py-4">
            <h2 className="font-display font-bold tracking-tight text-white">Order summary</h2>
            <p className="mt-0.5 text-xs text-slate-400">Review before you confirm — fees included.</p>
          </div>
          <div className="p-5">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Service</dt><dd className="font-semibold text-slate-900">{service.name}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Server</dt><dd className="font-semibold text-slate-900">{srv.name}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Country</dt><dd className="font-semibold text-slate-900">{country.flag} {country.name}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Validity</dt><dd className="text-slate-700">{srv.validity}</dd></div>
              <div className="flex justify-between gap-3 border-t border-slate-100 pt-3"><dt className="font-semibold text-slate-900">Total (fees included)</dt><dd className="font-display text-xl font-bold text-slate-900">{price === null ? (pricesLoading ? "Loading…" : "Unavailable") : fmt(price)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Wallet balance</dt><dd className={insufficient ? "font-bold text-red-600" : "font-semibold text-slate-900"}>{fmt(balance)}</dd></div>
            </dl>
            {price === null && !pricesLoading && (
              <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-600/15">
                <span>Temporarily unavailable for {service.name} in {country.name} on {srv.name}. Please try another service, country or server.</span>
              </p>
            )}
            {insufficient && (
              <p className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-inset ring-red-600/15">
                <svg className="mt-0.5 h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
                <span>Insufficient balance. <Link href="/dashboard/wallet" className="font-semibold underline">Top up your wallet</Link> to continue.</span>
              </p>
            )}
            <button onClick={doBuy} disabled={insufficient || price === null} className="btn-primary mt-5 w-full !py-3 !text-base">{price === null ? (pricesLoading ? "Loading prices…" : "Temporarily unavailable") : `Buy number — ${fmt(price)}`}</button>
            <p className="mt-3 text-center text-xs leading-5 text-slate-400">The number appears in My Numbers instantly and starts listening for SMS.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
