"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { getCatalog, type ApiCatalog } from "@/lib/api";
import { flagForCountry, fmt } from "@/lib/format";
import { SERVERS } from "@/lib/servers";

const FAQS = [
  { q: "What is a virtual number?", a: "A virtual phone number receives SMS online without a physical SIM card. You use it to receive a one-time verification (OTP) code when signing up for an app or service." },
  { q: "How do I pay?", a: "Top up your wallet with cryptocurrency (for example USDT or BTC). Once your deposit is confirmed, the balance is ready to spend on numbers." },
  { q: "How fast will I get my number?", a: "Immediately. The moment your purchase is confirmed, the number appears in your dashboard and starts listening for SMS." },
  { q: "What if I don't receive a code?", a: "There is no automatic refund. Cancellation and any refund are subject to the provider and server rules for that number, so check the service carefully before buying." },
  { q: "Do I need to verify my identity?", a: "No. Signup only needs an email address. No ID documents, no KYC." },
  { q: "Can I reuse a number?", a: "Short-term numbers (STR 1, STR 2, Global OTP) are for one verification. For longer-term use, LTR 1 rentals and LTR 2 Real SIM duration tiers keep one number yours for the rental term shown on the offer." },
];

const SERVER_ICONS: Record<string, React.ReactNode> = {
  "all-in-one": (<svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" /></svg>),
  ltr1: (<svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>),
  ltr2: (<svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" /></svg>),
  str1: (<svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" /></svg>),
  str2: (<svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" /></svg>),
  global: (<svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418" /></svg>),
};

export default function Home() {
  const router = useRouter();
  // Referral links land on /?ref=CODE — forward to registration with it.
  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get("ref");
      if (ref) router.replace(`/register?ref=${encodeURIComponent(ref)}`);
    } catch { /* ignore */ }
  }, [router]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [demoCode, setDemoCode] = useState("483 920");
  const [catalog, setCatalog] = useState<ApiCatalog | null>(null);
  useEffect(() => {
    let cancelled = false;
    getCatalog().then((c) => { if (!cancelled) setCatalog(c); }).catch(() => { if (!cancelled) setCatalog(null); });
    return () => { cancelled = true; };
  }, []);
  const liveStats = useMemo(() => {
    const servers = Object.values(catalog?.catalog?.servers ?? {});
    const services = new Set<string>();
    const countries = new Set<string>();
    let minPrice: number | null = null;
    const seenOffers = new Set<string>();
    const highlights = servers.flatMap((server) => server.offers ?? []).filter((offer) => {
      const key = offer.offerId || `${offer.serverId}|${offer.serviceId}|${offer.countryCode}`;
      if (seenOffers.has(key)) return false;
      seenOffers.add(key);
      return true;
    });
    for (const server of servers) {
      for (const service of server.services ?? []) services.add(service.id);
      for (const country of server.countries ?? []) countries.add(country.code);
    }
    for (const offer of highlights) minPrice = minPrice === null ? offer.price : Math.min(minPrice, offer.price);
    return {
      serviceCount: services.size,
      countryCount: countries.size,
      minPrice,
      highlights: [...highlights].sort((a, b) => a.price - b.price).slice(0, 6),
      serverMeta: (id: string) => {
        const entry = catalog?.catalog?.servers?.[id];
        const list = entry?.offers?.length ? entry.offers
          : id === "all-in-one"
            ? ["ltr1", "ltr2", "str1", "str2", "global"].flatMap((s) => catalog?.catalog?.servers?.[s]?.offers ?? [])
            : [];
        if (!list.length) return null;
        return {
          services: entry?.serviceCount ?? new Set(list.map((o) => o.serviceId)).size,
          countries: entry?.countryCount ?? new Set(list.map((o) => o.countryCode)).size,
          minPrice: Math.min(...list.map((o) => o.price)),
        };
      },
    };
  }, [catalog]);
  return (
    <div className="min-h-screen bg-white">
      <SiteHeader />

      {/* Hero */}
      <section className="hero-surface relative overflow-hidden border-b border-indigo-100/70">
        <div className="bg-grid-light pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -top-32 left-1/2 h-96 w-[42rem] max-w-[110vw] -translate-x-1/2 rounded-full bg-violet-400/20 blur-[120px]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:py-24">
          <div className="fade-up">
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 shadow-sm backdrop-blur">
              <span className="live-dot h-2 w-2 rounded-full bg-emerald-500" /> Live provider catalog — current stock and prices
            </p>
            <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-slate-900 sm:text-5xl lg:text-[3.4rem]">
              VoIP and Non-VoIP numbers. <span className="text-gradient">Verified in seconds.</span>
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-8 text-slate-600">One account, five servers plus All in One, live provider numbers. Buy a number and the SMS code lands right on your screen. Share it, transfer it, reuse it, or pull it into your own tools with its API link.</p>
            <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
              <svg className="h-4 w-4 shrink-0 text-emerald-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              Prices are final. <strong className="font-semibold text-slate-900">Fees are shown before you confirm</strong>, never added after.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/dashboard/buy" className="btn-primary !px-6 !py-3 !text-base">Buy a number
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
              </Link>
              <button onClick={() => setDemoCode(String(Math.floor(100000 + Math.random() * 899999)).replace(/(\d{3})(\d{3})/, "$1 $2"))} className="btn-outline !px-6 !py-3 !text-base">Demo preview — new code</button>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-10 gap-y-4 border-t border-indigo-100 pt-6">
              {[{ v: liveStats.serviceCount ? liveStats.serviceCount.toLocaleString() : "—", l: "live services" }, { v: liveStats.countryCount ? liveStats.countryCount.toLocaleString() : "—", l: "live countries" }, { v: liveStats.minPrice !== null ? `From ${fmt(liveStats.minPrice)}` : "Live prices", l: "per number" }].map(s => (
                <div key={s.l}><p className="font-display text-2xl font-bold tracking-tight text-slate-900">{s.v}</p><p className="mt-0.5 text-xs font-semibold uppercase tracking-wider text-slate-500">{s.l}</p></div>
              ))}
            </div>
          </div>

          {/* Phone mockup */}
          <div className="fade-up mx-auto w-full max-w-sm [animation-delay:120ms]">
            <div className="float-y relative overflow-hidden rounded-[2rem] border border-slate-200/80 bg-white p-5 shadow-lift ring-1 ring-indigo-100 sm:p-6">
              <div aria-hidden className="gradient-primary absolute inset-x-0 top-0 h-1.5" />
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1.5"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" /> LTR 2 - Real SIM · United States</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">{liveStats.minPrice !== null ? `From ${fmt(liveStats.minPrice)}` : "Live price"}</span>
              </div>
              <div className="mt-6 rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200/70">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Your number</p>
                <p className="mt-1 font-mono text-[1.4rem] font-bold tracking-wide text-slate-900">+1 267 791 6580</p>
              </div>
              <div className="mt-4 rounded-2xl bg-emerald-50 p-4 ring-1 ring-inset ring-emerald-600/15">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">SMS code</p>
                <p className="mt-1 font-mono text-4xl font-extrabold tracking-[0.18em] text-emerald-600">{demoCode}</p>
                <p className="mt-2.5 flex items-center gap-2 text-sm font-medium text-emerald-700"><span className="live-dot h-2 w-2 rounded-full bg-emerald-500" /> Code received · 6 seconds after buying</p>
              </div>
              <Link href="/register" className="btn-primary mt-5 w-full !py-3">Create a free account</Link>
              <p className="mt-3 text-center text-xs text-slate-400">Email only — no ID documents.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Live catalog highlights */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Live catalog</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Current offers</h2>
            <p className="mt-2 text-slate-500">Services, countries, stock and prices refresh from the provider catalog.</p>
          </div>
          <span className="badge-emerald"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live data</span>
        </div>
        <div className="card mt-8 overflow-hidden">
          {liveStats.highlights.length === 0 ? (
            <div className="empty-state m-4"><p className="text-sm font-medium text-slate-500">Live catalog is temporarily unavailable — please check the buy page in a few minutes.</p></div>
          ) : liveStats.highlights.map((offer, i) => (
            <div key={`${offer.serviceId}-${offer.countryCode}-${i}`} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-slate-100 px-4 py-4 text-sm transition-colors last:border-0 hover:bg-indigo-50/50 sm:px-5">
              <span className="gradient-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold text-white shadow-sm">{offer.serviceName.charAt(0)}</span>
              <span className="font-semibold text-slate-900">{offer.serviceName}</span>
              <span className="text-slate-600">{flagForCountry(offer.countryCode)} {offer.countryName}</span>
              <span className="text-xs text-slate-400">{offer.stock !== null ? `${offer.stock.toLocaleString()} in stock` : "Stock not reported"}</span>
              {offer.serverName && <span className="badge-indigo !px-1.5 !py-0.5 !text-[10px]">{offer.serverName}</span>}
              <span className="ml-auto rounded-lg bg-emerald-50 px-2.5 py-1 font-mono text-[13px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">{fmt(offer.price)}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Servers */}
      <section id="servers" className="scroll-mt-20 border-y border-slate-200/60 bg-canvas py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <p className="eyebrow">Five servers + All in One · One wallet</p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Five servers plus All in One, side by side</h2>
          <p className="mt-3 max-w-2xl text-slate-500">LTR 1, LTR 2, STR 1, STR 2 and Global OTP — or browse them combined in All in One. One wallet covers all of them, and counts/prices below are the live catalog, not marketing numbers.</p>
          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {SERVERS.map(s => (
              <div key={s.id} className={`card card-hover relative flex flex-col p-6 sm:p-7 ${s.id === "all-in-one" ? "shadow-glow ring-2 ring-indigo-500/70" : ""}`}>
                {s.id === "all-in-one" && <span className="gradient-primary absolute -top-3 left-5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white shadow-primary">All servers combined</span>}
                <div className="flex items-center justify-between">
                  <span className="icon-chip !h-11 !w-11 bg-gradient-to-br from-indigo-50 to-violet-50 text-indigo-600 ring-indigo-600/10">{SERVER_ICONS[s.id]}</span>
                  <span className="badge-indigo">{s.badge}</span>
                </div>
                <h3 className="mt-5 font-display text-xl font-bold tracking-tight text-slate-900">{s.name}</h3>
                <p className="text-sm font-medium text-slate-500">{s.tag}</p>
                <p className="mt-2.5 flex-1 text-sm leading-6 text-slate-600">{s.desc}</p>
                <ul className="mt-4 space-y-2 text-sm text-slate-600">
                  {s.features.map(f => (
                    <li key={f} className="flex gap-2">
                      <svg className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                      {f}
                    </li>
                  ))}
                </ul>
                <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-400">
                  {s.validity} · No automatic refund — cancellation subject to provider/server rules
                  {(() => { const meta = liveStats.serverMeta(s.id); return meta ? <><br />{meta.services.toLocaleString()} services · {meta.countries.toLocaleString()} countries · from {fmt(meta.minPrice)}</> : <><br />Live catalog unavailable right now</>; })()}
                </p>
                <Link href={`/dashboard/buy?server=${s.id}`} className={`${s.id === "all-in-one" ? "btn-primary" : "btn-outline"} mt-5 w-full`}>Buy on {s.name}</Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How */}
      <section id="how" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24">
        <p className="eyebrow">How it works</p>
        <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Three steps, thirty seconds</h2>
        <p className="mt-3 text-slate-500">Top up once, then every number is a few clicks away.</p>
        <div className="relative mt-12 grid gap-5 md:grid-cols-3">
          <div className="absolute left-0 right-0 top-6 hidden border-t-2 border-dashed border-indigo-200 md:block" aria-hidden />
          {[{ n: 1, t: "Add balance", d: "Top up your wallet with USDT. The price you see is the price you pay, and fees are shown before you confirm." }, { n: 2, t: "Pick a service", d: "All in One spans all five servers with live prices and stock. Choose, pay from balance, done." }, { n: 3, t: "Read the code", d: "The code appears on the number's card, or through your API link, inside your own tool." }].map(s => (
            <div key={s.n} className="card card-hover relative p-6 sm:p-7">
              <span className="gradient-primary relative z-10 flex h-11 w-11 items-center justify-center rounded-full font-display text-base font-bold text-white shadow-primary ring-4 ring-indigo-50">{s.n}</span>
              <h3 className="mt-5 font-display text-lg font-bold tracking-tight text-slate-900">{s.t}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{s.d}</p>
            </div>
          ))}
        </div>

        <div className="relative mt-14 overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 p-8 text-white shadow-glow sm:p-12">
          <div className="bg-grid-dark pointer-events-none absolute inset-0 opacity-60" />
          <div className="relative max-w-2xl">
            <h3 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Your tools can read the codes too</h3>
            <p className="mt-3 leading-6 text-indigo-100">One API key covers all five servers, so your panel, bot or script can buy numbers and read incoming codes on its own — no tab to babysit.</p>
            <Link href="/dashboard/api" className="mt-7 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-indigo-700 shadow-sm transition hover:-translate-y-px hover:bg-indigo-50 hover:shadow-md">See API access
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
            </Link>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-5 rounded-3xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-violet-50 p-8 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div>
            <h3 className="font-display text-2xl font-bold tracking-tight text-slate-900">Refer &amp; Earn — 5%</h3>
            <p className="mt-2 max-w-xl leading-6 text-slate-600">Invite friends with your referral link and earn 5% of everything they spend on numbers — credited straight to your wallet, every time.</p>
          </div>
          <Link href="/dashboard/referrals" className="btn-primary shrink-0 !px-5 !py-2.5">Get your referral link</Link>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-4xl scroll-mt-20 px-4 pb-20 sm:px-6">
        <p className="eyebrow">FAQ</p>
        <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Frequently asked questions</h2>
        <p className="mt-2 text-slate-500">Quick answers before you buy.</p>
        <div className="mt-10 space-y-3">
          {FAQS.map((f, i) => (
            <div key={i} className={`overflow-hidden rounded-2xl border bg-white transition-all duration-200 ${openFaq === i ? "border-indigo-300 shadow-card ring-4 ring-indigo-500/10" : "border-slate-200/80 shadow-card hover:border-indigo-200"}`}>
              <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold text-slate-900 transition hover:bg-indigo-50/50 sm:px-6 sm:py-5">
                {f.q}
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-all ${openFaq === i ? "gradient-primary rotate-180 text-white shadow-primary" : "bg-slate-100 text-slate-500"}`}>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>
                </span>
              </button>
              {openFaq === i && <p className="fade-up border-t border-slate-100 bg-slate-50/60 px-5 py-4 text-sm leading-6 text-slate-600 sm:px-6">{f.a}</p>}
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 px-8 py-14 text-center text-white shadow-glow sm:px-12 sm:py-16">
          <div className="bg-grid-dark pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute -top-20 left-1/2 h-56 w-[36rem] max-w-[110vw] -translate-x-1/2 rounded-full bg-violet-300/30 blur-[100px]" />
          <div className="relative">
            <h2 className="font-display text-3xl font-bold tracking-tight">Ready to verify in seconds?</h2>
            <p className="mx-auto mt-3 max-w-xl text-indigo-100">Create a free account, top up once, and your first number is a few clicks away.</p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link href="/register" className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-base font-semibold text-indigo-700 shadow-md transition hover:-translate-y-px hover:bg-indigo-50">Create a free account</Link>
              <Link href="/dashboard/buy" className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-6 py-3 text-base font-semibold text-white backdrop-blur transition hover:-translate-y-px hover:bg-white/20">Buy a number</Link>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
