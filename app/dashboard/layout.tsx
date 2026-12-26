"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/format";
import { SERVERS, normalizeServerId, serverById } from "@/lib/servers";
import Logo from "@/components/Logo";

const ICON_PATHS: Record<string, React.ReactNode> = {
  overview: (<path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />),
  server: (<path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />),
  numbers: (<path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />),
  wallet: (<path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />),
  history: (<path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />),
  api: (<path strokeLinecap="round" strokeLinejoin="round" d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5" />),
  providers: (<path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />),
  referrals: (<path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941" />),
  support: (<path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />),
  profile: (<path strokeLinecap="round" strokeLinejoin="round" d="M17.982 18.725A7.488 7.488 0 0012 15.75a7.488 7.488 0 00-5.982 2.975m11.963 0a9 9 0 10-11.963 0m11.963 0A8.966 8.966 0 0112 21a8.966 8.966 0 01-5.982-2.275M15 9.75a3 3 0 11-6 0 3 3 0 016 0z" />),
};

interface NavItem {
  href: string;
  label: string;
  icon: string;
  active: boolean;
  note?: string;
  placeholder?: boolean;
}

function LayoutInner({ children }: { children: React.ReactNode }) {
  const { user, balance, logout, notify, ready, backendMode, demoMode } = useStore();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { if (ready && !user) router.replace("/login"); }, [user, ready, router]);
  if (!ready || !user) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas">
      <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-slate-200 border-t-indigo-600" />
      <p className="text-sm font-medium text-slate-500">Loading dashboard…</p>
    </div>
  );

  const buyServer = normalizeServerId(searchParams.get("server"));
  const sections: { title: string; items: NavItem[] }[] = [
    {
      title: "Overview",
      items: [{ href: "/dashboard", label: "Dashboard", icon: "overview", active: pathname === "/dashboard" }],
    },
    {
      title: "Servers",
      items: SERVERS.map((s) => ({
        href: `/dashboard/buy?server=${s.id}`,
        label: s.name,
        icon: "server",
        active: pathname === "/dashboard/buy" && buyServer === s.id,
      })),
    },
    {
      title: "Account",
      items: [
        { href: "/dashboard/numbers", label: "My Numbers", icon: "numbers", active: pathname === "/dashboard/numbers" },
        { href: "/dashboard/wallet", label: "Wallet", icon: "wallet", active: pathname === "/dashboard/wallet" },
        { href: "/dashboard/history", label: "History", icon: "history", active: pathname === "/dashboard/history" },
        { href: "/dashboard/api", label: "API Access", icon: "api", active: pathname === "/dashboard/api" },
        { href: "/dashboard/referrals", label: "Refer & Earn", icon: "referrals", active: pathname === "/dashboard/referrals" },
        // Support is an honest placeholder until the Telegram link exists.
        { href: "#", label: "Support", icon: "support", active: false, note: "Telegram — coming soon", placeholder: true },
        { href: "/dashboard/settings", label: "Profile", icon: "profile", active: pathname === "/dashboard/settings" },
      ],
    },
    {
      title: "Admin",
      items: [{ href: "/dashboard/providers", label: "Providers", icon: "providers", active: pathname === "/dashboard/providers" }],
    },
  ];

  const currentLabel =
    pathname === "/dashboard/buy" ? `Buy Numbers — ${serverById(buyServer).name}`
    : pathname === "/dashboard" ? "Dashboard"
    : pathname === "/dashboard/history" ? "History"
    : pathname === "/dashboard/settings" ? "Profile"
    : pathname === "/dashboard/referrals" ? "Refer & Earn"
    : pathname === "/dashboard/numbers" ? "My Numbers"
    : pathname === "/dashboard/wallet" ? "Wallet"
    : pathname === "/dashboard/api" ? "API Access"
    : pathname === "/dashboard/providers" ? "Providers"
    : "Dashboard";

  const renderSidebar = (isCollapsed: boolean) => (
    <div className="relative flex h-full flex-col overflow-hidden bg-[#0a0f1e] text-slate-300">
      <div className="pointer-events-none absolute -top-20 right-0 h-48 w-48 rounded-full bg-indigo-600/25 blur-[80px]" />
      <div className={`relative pb-2 pt-5 ${isCollapsed ? "px-3 [&>a>span:last-child]:hidden" : "px-5"}`}><Logo dark /></div>
      {!isCollapsed && (
        <div className="relative mx-4 mt-4 rounded-2xl bg-gradient-to-br from-indigo-600 to-indigo-800 p-4 text-white shadow-lg shadow-indigo-950/40">
          <p className="text-xs font-medium text-indigo-200">Wallet balance</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-tight">{fmt(balance)}</p>
          <Link href="/dashboard/wallet" className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/25">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
            Top up
          </Link>
        </div>
      )}
      <nav className="scroll-slim relative mt-4 flex-1 overflow-y-auto px-3 pb-2">
        {sections.map((section) => (
          <div key={section.title} className="mb-4">
            {!isCollapsed && (
              <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">{section.title}</p>
            )}
            <div className="space-y-1">
              {section.items.map((n) => {
                const className = `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${n.active ? "bg-indigo-600 text-white shadow-lg shadow-indigo-950/40" : "text-slate-400 hover:bg-white/5 hover:text-white"}`;
                const inner = (
                  <>
                    <svg className={`h-5 w-5 shrink-0 ${n.active ? "text-white" : "text-slate-500 group-hover:text-slate-300"}`} fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">{ICON_PATHS[n.icon]}</svg>
                    {!isCollapsed && (
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{n.label}</span>
                        {n.note && <span className="block truncate text-[11px] font-normal text-slate-500">{n.note}</span>}
                      </span>
                    )}
                    {n.active && !isCollapsed && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-white" />}
                  </>
                );
                return n.placeholder ? (
                  <a key={n.label} href="#" title="Support via Telegram is coming soon — not live yet" onClick={(e) => e.preventDefault()} className={className}>{inner}</a>
                ) : (
                  <Link key={n.href + n.label} href={n.href} onClick={() => setOpen(false)} title={isCollapsed ? n.label : undefined} className={className}>{inner}</Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="relative border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 font-display text-sm font-bold text-white">{user.name.charAt(0).toUpperCase()}</span>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
            </div>
          )}
        </div>
        {!isCollapsed && (demoMode ? (
          <p className="mt-3 text-[11px] leading-5 text-amber-400">Demo mode — fake data, not real accounts or numbers.</p>
        ) : backendMode ? (
          <p className="mt-3 text-[11px] leading-5 text-slate-500">Live catalog — services, countries, stock and prices refresh from the provider.</p>
        ) : null)}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="mt-3 hidden w-full items-center justify-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white lg:flex"
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <svg className={`h-4 w-4 transition-transform ${isCollapsed ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
          {!isCollapsed && "Collapse sidebar"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      <aside className={`sticky top-0 hidden h-screen shrink-0 transition-all lg:block ${collapsed ? "w-20" : "w-64"}`}>{renderSidebar(collapsed)}</aside>
      {open && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setOpen(false)} /><aside className="absolute left-0 top-0 h-full w-72 shadow-2xl">{renderSidebar(false)}</aside></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setOpen(true)} className="btn-outline !px-3 !py-2 lg:hidden" aria-label="Open menu">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" /></svg>
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg">{currentLabel}</h1>
              <p className="hidden text-xs text-slate-400 sm:block">Dashboard / {currentLabel}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-1.5 text-sm font-bold text-white shadow-sm sm:inline-flex">
              <svg className="h-3.5 w-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" /></svg>
              {fmt(balance)}
            </span>
            <Link href="/dashboard/settings" className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">{user.name.charAt(0).toUpperCase()}</span>
              <span className="hidden max-w-28 truncate md:block">{user.name}</span>
            </Link>
            <button onClick={() => { logout(); router.push("/"); }} className="btn-outline !px-3 !py-2">Log out</button>
          </div>
        </header>
        {notify && (
          <div className="fade-up mx-4 mt-4 flex items-center gap-2.5 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-medium text-white shadow-md sm:mx-6 lg:mx-8">
            <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            {notify}
          </div>
        )}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-canvas text-sm font-medium text-slate-500">Loading dashboard…</div>}>
      <LayoutInner>{children}</LayoutInner>
    </Suspense>
  );
}
