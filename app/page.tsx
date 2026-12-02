"use client";
import Link from "next/link";
import { useState } from "react";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { ACTIVITY, SERVERS } from "@/lib/data";

const FAQS = [
  { q: "What is a virtual number?", a: "A virtual phone number receives SMS online without a physical SIM card. You use it to receive a one-time verification (OTP) code when signing up for an app or service." },
  { q: "How do I pay?", a: "Top up your wallet with cryptocurrency (for example USDT or BTC). Once your deposit is confirmed, the balance is ready to spend on numbers." },
  { q: "How fast will I get my number?", a: "Immediately. The moment your purchase is confirmed, the number appears in your dashboard and starts listening for SMS." },
  { q: "What if I don't receive a code?", a: "Cancel the activation from your dashboard and the amount is refunded to your wallet, subject to the cancellation rules for that number. Numbers from the API Server and Real Sim servers are non-refundable." },
  { q: "Do I need to verify my identity?", a: "No. Signup only needs an email address. No ID documents, no KYC." },
  { q: "Can I reuse a number?", a: "Standard activation numbers are single-use for one verification. For longer-term use, check the Real Sim rental numbers in your dashboard — one number stays yours for days." },
];

export default function Home() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [demoCode, setDemoCode] = useState("483 920");
  return (
    <div className="min-h-screen">
      <SiteHeader />
      {/* Hero */}
      <section className="bg-slate-950 text-white">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-slate-700 px-3 py-1 text-xs font-medium text-emerald-300"><span className="live-dot h-2 w-2 rounded-full bg-emerald-400" /> Thousands of verifications completed every week</p>
            <h1 className="mt-5 text-4xl font-extrabold leading-tight sm:text-5xl">VoIP and Non-VoIP numbers. <span className="text-indigo-400">Verified in seconds.</span></h1>
            <p className="mt-4 max-w-lg text-lg text-slate-300">One account, four servers, thousands of numbers. Buy a number and the SMS code lands right on your screen. Share it, transfer it, reuse it, or pull it into your own tools with its API link.</p>
            <p className="mt-3 text-sm text-slate-400">Prices are final. <strong className="text-white">Fees are shown before you confirm</strong>, never added after.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/dashboard/buy" className="rounded-lg bg-indigo-600 px-6 py-3 font-semibold hover:bg-indigo-500">Buy a number</Link>
              <button onClick={() => setDemoCode(String(Math.floor(100000 + Math.random() * 899999)).replace(/(\d{3})(\d{3})/, "$1 $2"))} className="rounded-lg border border-slate-600 px-6 py-3 font-semibold hover:bg-slate-800">Demo preview — new code</button>
            </div>
            <div className="mt-8 flex gap-6 text-sm text-slate-400"><span><strong className="text-white">1,000+</strong> services</span><span><strong className="text-white">200+</strong> countries</span><span><strong className="text-white">From $0.10</strong> per number</span></div>
          </div>
          {/* Phone mockup */}
          <div className="slide-up mx-auto w-full max-w-sm rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between text-xs text-slate-400"><span>API Server · United States</span><span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">$0.10</span></div>
            <p className="mt-6 text-xs uppercase tracking-wider text-slate-400">Your number</p>
            <p className="mt-1 text-2xl font-bold tracking-wide">+1 267 791 6580</p>
            <p className="mt-5 text-xs uppercase tracking-wider text-slate-400">SMS code</p>
            <p className="mt-1 text-4xl font-extrabold tracking-[0.2em] text-emerald-400">{demoCode}</p>
            <p className="mt-3 flex items-center gap-2 text-sm text-emerald-300"><span className="live-dot h-2 w-2 rounded-full bg-emerald-400" /> Code received · 6 seconds after buying</p>
            <Link href="/register" className="mt-6 block rounded-lg bg-indigo-600 py-3 text-center font-semibold hover:bg-indigo-500">Create a free account</Link>
            <p className="mt-2 text-center text-xs text-slate-500">Email only — no ID documents.</p>
          </div>
        </div>
      </section>

      {/* Live activity */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <h2 className="text-2xl font-bold">Codes are landing</h2>
        <p className="text-sm text-slate-500">Sample activity, shown exactly as it appears in the dashboard — numbers partly hidden.</p>
        <div className="mt-5 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
          {ACTIVITY.map((a, i) => (
            <div key={i} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="w-24 text-slate-400">{a.time}</span><span className="font-semibold">{a.service}</span><span className="font-mono text-slate-600">{a.number}</span><span className="rounded bg-emerald-50 px-2 py-1 font-mono font-bold text-emerald-700">{a.code}</span><span className="text-slate-500">{a.server}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Servers */}
      <section id="servers" className="bg-slate-50 py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-3xl font-bold">Our own 4 servers, side by side</h2>
          <p className="mt-2 text-slate-500">Every number comes from our own four servers. One wallet and one search covers all of them.</p>
          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {SERVERS.map(s => (
              <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs font-bold text-indigo-700">{s.badge}</span>
                <h3 className="mt-3 text-xl font-bold">{s.name}</h3><p className="text-sm font-medium text-slate-500">{s.tag}</p>
                <p className="mt-2 text-sm text-slate-600">{s.desc}</p>
                <ul className="mt-3 space-y-1 text-sm text-slate-600">{s.features.map(f => <li key={f}>✓ {f}</li>)}</ul>
                <p className="mt-3 text-xs text-slate-400">{s.validity} · {s.refundable ? "Refundable if no code" : "Non-refundable"}</p>
                <Link href="/dashboard/buy" className="mt-4 block rounded-lg bg-slate-900 py-2 text-center text-sm font-semibold text-white hover:bg-slate-700">Buy on {s.name}</Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How */}
      <section id="how" className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <h2 className="text-3xl font-bold">Three steps, thirty seconds</h2><p className="mt-2 text-slate-500">Top up once, then every number is a few clicks away.</p>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {[{ n: 1, t: "Add balance", d: "Top up your wallet with USDT. The price you see is the price you pay, and fees are shown before you confirm." }, { n: 2, t: "Pick a service", d: "One search spans all four servers with live prices and stock. Choose, pay from balance, done." }, { n: 3, t: "Read the code", d: "The code appears on the number's card, or through your API link, inside your own tool." }].map(s => (
            <div key={s.n} className="rounded-2xl border border-slate-200 p-6"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-600 text-lg font-bold text-white">{s.n}</span><h3 className="mt-4 text-lg font-bold">{s.t}</h3><p className="mt-2 text-sm text-slate-600">{s.d}</p></div>
          ))}
        </div>
        <div className="mt-10 rounded-2xl bg-indigo-600 p-8 text-white">
          <h3 className="text-2xl font-bold">Your tools can read the codes too</h3>
          <p className="mt-2 text-indigo-100">One API key covers all four servers, so your panel, bot or script can buy numbers and read incoming codes on its own — no tab to babysit.</p>
          <Link href="/dashboard/api" className="mt-4 inline-block rounded-lg bg-white px-5 py-2.5 font-semibold text-indigo-700">See API access</Link>
        </div>
        <div className="mt-6 rounded-2xl border border-slate-200 p-8">
          <h3 className="text-2xl font-bold">Refer &amp; Earn — 5%</h3>
          <p className="mt-2 text-slate-600">Invite friends with your referral link and earn 5% of everything they spend on numbers — credited straight to your wallet, every time.</p>
          <Link href="/dashboard/referrals" className="mt-4 inline-block rounded-lg bg-slate-900 px-5 py-2.5 font-semibold text-white">Get your referral link</Link>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <h2 className="text-3xl font-bold">Frequently asked questions</h2><p className="mt-2 text-slate-500">Quick answers before you buy.</p>
        <div className="mt-6 space-y-3">
          {FAQS.map((f, i) => (
            <div key={i} className="overflow-hidden rounded-xl border border-slate-200">
              <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="flex w-full items-center justify-between px-5 py-4 text-left font-semibold hover:bg-slate-50">{f.q}<span>{openFaq === i ? "−" : "+"}</span></button>
              {openFaq === i && <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600">{f.a}</p>}
            </div>
          ))}
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}
