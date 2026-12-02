"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { CATEGORIES, COUNTRIES, SERVICES, SERVERS, fmt, priceFor, serverById, type ServerId } from "@/lib/data";

export default function Buy() {
  const { balance, buy, setNotify } = useStore(); const router = useRouter();
  const [server, setServer] = useState<ServerId>("global");
  const [query, setQuery] = useState(""); const [cat, setCat] = useState("All");
  const [service, setService] = useState(SERVICES[0]);
  const [countryCode, setCountryCode] = useState("US");
  const country = COUNTRIES.find(c => c.code === countryCode) || COUNTRIES[0];
  const srv = serverById(server);
  const filtered = useMemo(() => SERVICES.filter(s => (cat === "All" || s.category === cat) && s.name.toLowerCase().includes(query.toLowerCase())), [query, cat]);
  const price = priceFor(service, srv, country);
  const insufficient = balance < price;
  const doBuy = async () => {
    try {
      const act = await buy({ service: service.name, country, server, serverName: srv.name, price, refundable: srv.refundable });
      if (!act) { setNotify("Insufficient balance — please top up first."); return; }
      setNotify(`Number bought for ${service.name} — listening for SMS. Code arrives in a few seconds (demo).`);
      router.push("/dashboard/numbers");
    } catch { setNotify("Could not buy the number — please try again."); }
  };
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Buy a number</h1><p className="text-sm text-slate-500">One search spans all four servers with live prices. Fees are shown before you confirm — never added after.</p></div>
      <div className="grid gap-2 sm:grid-cols-4">{SERVERS.map(s => (
        <button key={s.id} onClick={() => setServer(s.id)} className={`rounded-2xl border p-4 text-left ${server === s.id ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200" : "border-slate-200 bg-white hover:border-slate-300"}`}>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-700">{s.badge}</span>
          <p className="mt-2 font-bold">{s.name}</p><p className="text-xs text-slate-500">{s.tag}</p><p className="mt-1 text-xs text-slate-400">{s.validity}</p>
        </button>))}</div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <p className="text-sm font-medium text-slate-600">{srv.name}: {srv.desc}</p>
        <p className="mt-1 text-xs text-slate-400">{srv.refundable ? "Refundable: cancel with no code for a wallet refund." : "Non-refundable: please check the service and number carefully before buying."}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="flex flex-wrap gap-2"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search a service — WhatsApp, TikTok, Google…" className="min-w-56 flex-1 rounded-lg border border-slate-300 px-3 py-2.5" />
            <select value={countryCode} onChange={e => setCountryCode(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2.5">{COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.dial})</option>)}</select></div>
          <div className="mt-3 flex flex-wrap gap-2">{CATEGORIES.map(c => <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3 py-1 text-xs font-semibold ${cat === c ? "bg-slate-900 text-white" : "bg-slate-100 hover:bg-slate-200"}`}>{c}</button>)}</div>
          <div className="mt-4 grid max-h-96 gap-2 overflow-y-auto sm:grid-cols-2">
            {filtered.map(s => { const p = priceFor(s, srv, country); return (
              <button key={s.name} onClick={() => setService(s)} className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left ${service.name === s.name ? "border-indigo-600 bg-indigo-50" : "border-slate-200 hover:border-slate-300"}`}>
                <span className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">{s.name.charAt(0)}</span><span><span className="block font-semibold">{s.name}</span><span className="text-xs text-slate-400">{s.category}{s.popular ? " · Popular" : ""}</span></span></span>
                <span className="font-bold">{fmt(p)}</span></button>); })}
            {filtered.length === 0 && <p className="col-span-2 py-6 text-center text-sm text-slate-500">No service matches “{query}”. Try another name.</p>}
          </div>
        </div>
        <div className="h-fit rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-20">
          <h2 className="font-bold">Order summary</h2>
          <dl className="mt-4 space-y-2 text-sm"><div className="flex justify-between"><dt className="text-slate-500">Service</dt><dd className="font-semibold">{service.name}</dd></div><div className="flex justify-between"><dt className="text-slate-500">Server</dt><dd className="font-semibold">{srv.name}</dd></div><div className="flex justify-between"><dt className="text-slate-500">Country</dt><dd className="font-semibold">{country.flag} {country.name}</dd></div><div className="flex justify-between"><dt className="text-slate-500">Validity</dt><dd>{srv.validity}</dd></div><div className="flex justify-between border-t border-slate-100 pt-2"><dt className="font-semibold">Total (fees included)</dt><dd className="text-lg font-bold">{fmt(price)}</dd></div><div className="flex justify-between"><dt className="text-slate-500">Wallet balance</dt><dd className={insufficient ? "font-bold text-red-600" : "font-semibold"}>{fmt(balance)}</dd></div></dl>
          {insufficient && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Insufficient balance. <Link href="/dashboard/wallet" className="font-semibold underline">Top up your wallet</Link> to continue.</p>}
          <button onClick={doBuy} disabled={insufficient} className="mt-4 w-full rounded-lg bg-indigo-600 py-3 font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300">Buy number — {fmt(price)}</button>
          <p className="mt-2 text-center text-xs text-slate-400">The number appears in My Numbers instantly and starts listening for SMS.</p>
        </div>
      </div>
    </div>
  );
}
