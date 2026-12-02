import Link from "next/link";
import Logo from "@/components/Logo";

const POINTS = [
  { t: "1,000+ services", d: "WhatsApp, Telegram, Google, TikTok and more — one search covers them all." },
  { t: "Four servers", d: "Real Sim, API Server, Area Code and Global OTP under one wallet." },
  { t: "Codes in seconds", d: "Buy a number and the SMS code lands on your dashboard instantly." },
  { t: "No KYC", d: "Email only. No ID documents, no waiting." },
];

export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-white">
      {/* Brand panel */}
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-slate-950 p-10 text-white lg:flex xl:p-12">
        <div className="bg-grid-dark pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -top-24 right-0 h-72 w-72 rounded-full bg-indigo-600/30 blur-[100px]" />
        <div className="relative">
          <Logo dark />
        </div>
        <div className="relative">
          <p className="eyebrow !text-indigo-400">Virtual numbers · Instant OTP</p>
          <h2 className="mt-4 font-display text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            Verified in seconds.<br />No SIM. No waiting.
          </h2>
          <ul className="mt-8 space-y-5">
            {POINTS.map(p => (
              <li key={p.t} className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{p.t}</p>
                  <p className="mt-0.5 text-sm leading-5 text-slate-400">{p.d}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>WhatsApp · United States</span>
              <span className="badge-emerald"><span className="live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live</span>
            </div>
            <p className="mt-3 font-mono text-lg font-bold tracking-wide text-white">+1 267 791 6580</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-[0.2em] text-emerald-400">483 920</p>
          </div>
          <p className="mt-4 text-xs text-slate-500">Demo preview — SMS codes are simulated in this build.</p>
        </div>
      </div>
      {/* Form side */}
      <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><Logo /></div>
          {children}
        </div>
      </div>
    </div>
  );
}
