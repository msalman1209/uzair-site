"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { fmt } from "@/lib/format";
import { SERVERS, normalizeServerId, serverById } from "@/lib/servers";
import Logo from "@/components/Logo";
import { getCatalog, type ApiCatalogOffer } from "@/lib/api";
import { demoCatalog } from "@/lib/demoCatalog";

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
  external?: boolean;
}

/** Global service search across all servers. Catalog loads lazily on
 *  first focus; results show service + server + real price. */
function GlobalSearch({ mobile = false }: { mobile?: boolean }) {
  const { backendMode, demoMode } = useStore();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [offers, setOffers] = useState<ApiCatalogOffer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const load = () => {
    if (offers || loading) return;
    if (demoMode) { setOffers(collectOffers(demoCatalog())); return; }
    if (!backendMode) { setFailed(true); return; }
    setLoading(true);
    getCatalog()
      .then((c) => setOffers(collectOffers(c)))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };
  const collectOffers = (catalog: { catalog?: { servers?: Record<string, { offers?: ApiCatalogOffer[] }> } }) => {
    const servers = catalog.catalog?.servers ?? {};
    const seen = new Set<string>(); const out: ApiCatalogOffer[] = [];
    for (const id of ["ltr1", "ltr2", "str1", "str2", "global"]) {
      for (const o of servers[id]?.offers ?? []) {
        const key = o.offerId || `${o.serverId}|${o.serviceId}|${o.countryCode}`;
        if (!seen.has(key)) { seen.add(key); out.push(o); }
      }
    }
    if (!out.length) for (const o of servers["all-in-one"]?.offers ?? []) out.push(o);
    return out;
  };
  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q || !offers) return [];
    return offers
      .filter((o) => o.serviceName.toLowerCase().includes(q) || o.serviceId.toLowerCase().includes(q))
      .sort((a, b) => a.price - b.price)
      .slice(0, 12);
  }, [offers, q]);
  const go = (o: ApiCatalogOffer) => {
    setOpen(false); setQuery("");
    const params = new URLSearchParams({ server: o.serverId, service: o.serviceId, country: o.countryCode, q: o.serviceName });
    if (o.offerId) params.set("offer", o.offerId);
    router.push(`/dashboard/buy?${params.toString()}`);
  };
  return (
    <div className={mobile ? "relative min-w-0 flex-1" : "relative hidden min-w-0 flex-1 max-w-md md:block"}>
      <input value={query} onFocus={() => { setOpen(true); load(); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        placeholder="Search services across all servers…" aria-label="Search services across all servers"
        className="input !rounded-full !bg-slate-50 !py-2 !pl-10 !pr-4 shadow-none focus:!bg-white" />
      <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
      {open && q && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="dropdown-panel scroll-slim left-0 right-0 max-h-96 overflow-y-auto p-2">
            {loading && <p className="px-3 py-2 text-sm text-slate-500">Loading catalog…</p>}
            {failed && !loading && <p className="px-3 py-2 text-sm text-slate-500">Catalog unavailable right now.</p>}
            {!loading && !failed && results.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">No service matches “{query}”.</p>}
            {results.map((o) => (
              <button key={o.offerId || `${o.serverId}-${o.serviceId}-${o.countryCode}`} onClick={() => go(o)}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-indigo-50">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900">{o.serviceName}</span>
                  <span className="block truncate text-xs text-slate-400">{o.serverName || serverById(o.serverId).name} · {o.countryName}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-indigo-600">{fmt(o.price)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function NotificationsBell() {
  const { notifications, unreadCount, markNotificationRead, markAllNotificationsRead } = useStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        className="icon-btn">
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" /></svg>
        {unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white ring-2 ring-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="dropdown-panel right-0 w-80 max-w-[calc(100vw-2rem)]">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <p className="text-sm font-bold text-slate-900">Notifications</p>
              {unreadCount > 0 && <button onClick={() => void markAllNotificationsRead()} className="text-xs font-semibold text-indigo-600 hover:text-indigo-700">Mark all read</button>}
            </div>
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">You&apos;re all caught up</p>
            ) : (
              <ul className="scroll-slim max-h-96 overflow-y-auto">
                {notifications.map((n) => (
                  <li key={n.id}>
                    <button onClick={() => { void markNotificationRead(n.id); setOpen(false); if (n.href) router.push(n.href); }}
                      className={`block w-full px-4 py-3 text-left transition hover:bg-indigo-50 ${n.read ? "" : "bg-indigo-50/60"}`}>
                      <span className="flex items-start gap-2">
                        {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-600" />}
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-900">{n.title}</span>
                          {n.body && <span className="mt-0.5 block text-xs leading-5 text-slate-500">{n.body}</span>}
                          <span className="mt-0.5 block text-[11px] text-slate-400">{new Date(n.createdAt).toLocaleString()}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, balance, logout } = useStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  const item = "block w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700";
  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 text-sm font-medium text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700">
        <span className="gradient-primary flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white">{user.name.charAt(0).toUpperCase()}</span>
        <span className="hidden max-w-28 truncate md:block">{user.name}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div role="menu" className="dropdown-panel right-0 w-64 p-2">
            <div className="border-b border-slate-100 px-3 py-2.5">
              <p className="truncate text-sm font-bold text-slate-900">{user.name}</p>
              <p className="truncate text-xs text-slate-400">{user.email}</p>
              <p className="mt-1 text-sm font-bold text-indigo-600">Balance {fmt(balance)}</p>
            </div>
            <Link href="/dashboard/settings" onClick={() => setOpen(false)} className={item}>Profile</Link>
            <Link href="/dashboard/wallet" onClick={() => setOpen(false)} className={item}>Wallet</Link>
            <Link href="/dashboard/api" onClick={() => setOpen(false)} className={item}>API Access</Link>
            <button onClick={() => { setOpen(false); logout(); router.push("/"); }} className="block w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-red-600 transition hover:bg-red-50">Log out</button>
          </div>
        </>
      )}
    </div>
  );
}

function LayoutInner({ children }: { children: React.ReactNode }) {
  const { user, balance, notify, ready, demoMode, siteConfig, soundEnabled, setSoundEnabled, theme, toggleTheme } = useStore();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { if (ready && !user) router.replace("/login"); }, [user, ready, router]);
  if (!ready || !user) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas">
      <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-indigo-100 border-t-violet-600" />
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
        // Support: real Telegram link from site-config when configured,
        // otherwise an honest coming-soon placeholder.
        siteConfig?.supportTelegramUrl
          ? { href: siteConfig.supportTelegramUrl, label: "Support", icon: "support", active: false, note: "Telegram", external: true }
          : { href: "#", label: "Support", icon: "support", active: false, note: "Telegram — coming soon", placeholder: true },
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
    <div className="relative flex h-full flex-col overflow-hidden border-r border-slate-200/80 bg-white text-slate-600">
      <div className="pointer-events-none absolute -top-20 right-0 h-48 w-48 rounded-full bg-violet-300/20 blur-[80px]" />
      <div className={`relative pb-1 pt-4 ${isCollapsed ? "px-3 [&>a>span:last-child]:hidden" : "px-5"}`}><Logo /></div>
      {!isCollapsed && (
        <div className="relative mx-3 mt-3 overflow-hidden rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 px-3.5 py-3 text-white shadow-glow">
          <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-24 w-24 rounded-full bg-white/15 blur-2xl" />
          <div className="relative flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-200">Wallet balance</p>
              <p className="mt-0.5 truncate font-display text-xl font-bold leading-6 tracking-tight">{fmt(balance)}</p>
            </div>
            <Link href="/dashboard/wallet" className="flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm transition hover:-translate-y-px hover:bg-indigo-50">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
              Top up
            </Link>
          </div>
        </div>
      )}
      <nav className="scroll-slim relative mt-3 min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {sections.map((section) => (
          <div key={section.title} className="mb-2.5 last:mb-1">
            {!isCollapsed && (
              <p className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{section.title}</p>
            )}
            <div className="space-y-0.5">
              {section.items.map((n) => {
                const className = `group flex items-center gap-2.5 rounded-lg px-3 py-1 text-sm leading-5 font-medium transition-all duration-200 ${isCollapsed ? "justify-center !px-2" : ""} ${n.active ? "gradient-primary font-semibold text-white shadow-primary" : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"}`;
                const inner = (
                  <>
                    <svg className={`h-[18px] w-[18px] shrink-0 ${n.active ? "text-white" : "text-slate-400 group-hover:text-indigo-600"}`} fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">{ICON_PATHS[n.icon]}</svg>
                    {!isCollapsed && (
                      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                        <span className="shrink-0">{n.label}</span>
                        {n.note && <span title={n.note} className={`truncate text-[10px] font-normal ${n.active ? "text-indigo-100" : "text-slate-400"}`}>{n.note}</span>}
                      </span>
                    )}
                    {n.active && !isCollapsed && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-white" />}
                  </>
                );
                return n.placeholder ? (
                  <a key={n.label} href="#" title="Support via Telegram is coming soon — not live yet" onClick={(e) => e.preventDefault()} className={className}>{inner}</a>
                ) : n.external ? (
                  <a key={n.label} href={n.href} target="_blank" rel="noreferrer" className={className}>{inner}</a>
                ) : (
                  <Link key={n.href + n.label} href={n.href} onClick={() => setOpen(false)} title={isCollapsed ? n.label : undefined} className={className}>{inner}</Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="relative border-t border-slate-200/80 bg-slate-50/60 px-3 py-2.5">
        <div className={`flex items-center gap-2.5 ${isCollapsed ? "flex-col justify-center gap-1" : ""}`}>
          <span className="gradient-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold text-white shadow-sm">{user.name.charAt(0).toUpperCase()}</span>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-4 text-slate-900">{user.name}</p>
              <p className="truncate text-[11px] leading-4 text-slate-400">{user.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`hidden shrink-0 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-medium text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-700 lg:flex ${isCollapsed ? "mt-2 w-full" : ""}`}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <svg className={`h-4 w-4 transition-transform ${isCollapsed ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
            {!isCollapsed && <span className="sr-only">Collapse sidebar</span>}
          </button>
        </div>
        {!isCollapsed && demoMode && (
          <p className="mt-1.5 truncate text-[11px] leading-4 text-amber-600" title="Demo mode — fake data, not real accounts or numbers.">Demo mode — fake data, not real accounts.</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      <aside className={`sticky top-0 hidden h-screen shrink-0 transition-all lg:block ${collapsed ? "w-20" : "w-64"}`}>{renderSidebar(collapsed)}</aside>
      {open && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setOpen(false)} /><aside className="absolute left-0 top-0 h-full w-72 max-w-[85vw] shadow-pop">{renderSidebar(false)}</aside></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-3 py-3 shadow-[0_1px_12px_-6px_rgba(15,23,42,0.12)] backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button onClick={() => setOpen(true)} className="icon-btn !rounded-xl lg:hidden" aria-label="Open menu">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" /></svg>
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg">{currentLabel}</h1>
              <p className="hidden text-xs text-slate-400 sm:block">Dashboard / {currentLabel}</p>
            </div>
          </div>
          <GlobalSearch />
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full bg-indigo-50 px-3.5 py-1.5 text-sm font-bold text-indigo-700 ring-1 ring-inset ring-indigo-600/15 lg:inline-flex">
              {fmt(balance)}
            </span>
            <Link href="/dashboard/wallet" className="btn-primary !px-3 !py-2 sm:!px-3.5">Deposit</Link>
            <NotificationsBell />
            <button onClick={() => setSoundEnabled(!soundEnabled)} aria-pressed={soundEnabled}
              title={soundEnabled ? "Code-received sound on" : "Code-received sound off"}
              aria-label={soundEnabled ? "Turn code-received sound off" : "Turn code-received sound on"}
              className="icon-btn">
              {soundEnabled ? (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" /></svg>
              ) : (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M17.25 9.75L19.5 12m0 0l2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6.75l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" /></svg>
              )}
            </button>
            <button onClick={toggleTheme} aria-pressed={theme === "dark"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="icon-btn">
              {theme === "dark" ? (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" /></svg>
              ) : (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21.752 15.002A9.72 9.72 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" /></svg>
              )}
            </button>
            <UserMenu />
          </div>
        </header>
        <div className="border-b border-slate-200/80 bg-white/85 px-4 py-2.5 backdrop-blur-xl md:hidden">
          <GlobalSearch mobile />
        </div>
        {notify && (
          <div className="fade-up mx-4 mt-4 flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 text-sm font-medium text-white shadow-lift sm:mx-6 lg:mx-8">
            <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            {notify}
          </div>
        )}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 sm:px-6 sm:py-5 lg:px-8 lg:py-6">{children}</main>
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
