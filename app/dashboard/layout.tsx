"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/data";
const NAV = [
  { href: "/dashboard", label: "Overview", icon: "◈" },
  { href: "/dashboard/buy", label: "Buy Number", icon: "+" },
  { href: "/dashboard/numbers", label: "My Numbers", icon: "☎" },
  { href: "/dashboard/wallet", label: "Wallet", icon: "$" },
  { href: "/dashboard/api", label: "API Access", icon: "</>" },
  { href: "/dashboard/referrals", label: "Referrals", icon: "↗" },
  { href: "/dashboard/settings", label: "Settings", icon: "⚙" },
];
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, balance, logout, notify, ready } = useStore();
  const pathname = usePathname(); const router = useRouter(); const [open, setOpen] = useState(false);
  useEffect(() => { if (ready && !user) router.replace("/login"); }, [user, ready, router]);
  if (!ready || !user) return <div className="flex min-h-screen items-center justify-center text-slate-500">Loading dashboard…</div>;
  const sidebar = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-300">
      <Link href="/" className="flex items-center gap-2 px-5 py-4"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-lg font-bold text-white">N</span><span className="text-lg font-extrabold text-white">NEXT<span className="text-indigo-400">PVA</span></span></Link>
      <div className="mx-4 rounded-xl bg-slate-900 p-3"><p className="text-xs text-slate-400">Wallet balance</p><p className="text-xl font-bold text-white">{fmt(balance)}</p><Link href="/dashboard/wallet" className="mt-2 block rounded-lg bg-indigo-600 py-1.5 text-center text-sm font-semibold text-white hover:bg-indigo-500">+ Top up</Link></div>
      <nav className="mt-4 flex-1 space-y-1 px-3">
        {NAV.map(n => <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${pathname === n.href ? "bg-indigo-600 text-white" : "hover:bg-slate-800 hover:text-white"}`}><span className="w-5 text-center">{n.icon}</span>{n.label}</Link>)}
      </nav>
      <div className="border-t border-slate-800 p-4 text-xs text-slate-500">Demo build — codes are simulated.<br />No real SMS provider connected.</div>
    </div>
  );
  return (
    <div className="flex min-h-screen bg-slate-100">
      <aside className="hidden w-64 shrink-0 lg:block">{sidebar}</aside>
      {open && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} /><aside className="absolute left-0 top-0 h-full w-64">{sidebar}</aside></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3"><button onClick={() => setOpen(true)} className="rounded-lg border border-slate-200 px-3 py-1.5 lg:hidden">☰ Menu</button><span className="font-semibold">{NAV.find(n => n.href === pathname)?.label || "Dashboard"}</span></div>
          <div className="flex items-center gap-3">
            <span className="hidden rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-700 sm:block">{fmt(balance)}</span>
            <Link href="/dashboard/settings" className="flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">{user.name.charAt(0).toUpperCase()}</span><span className="hidden sm:block">{user.name}</span></Link>
            <button onClick={() => { logout(); router.push("/"); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">Log out</button>
          </div>
        </header>
        {notify && <div className="slide-up mx-4 mt-4 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white sm:mx-6">{notify}</div>}
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
