"use client";
import Link from "next/link";
import { useStore } from "@/lib/store";
import Logo from "@/components/Logo";

const LINKS = [
  { href: "#servers", label: "Servers" },
  { href: "#how", label: "How it works" },
  { href: "#faq", label: "FAQ" },
];

export default function SiteHeader() {
  const { user } = useStore();
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 shadow-[0_1px_12px_-6px_rgba(15,23,42,0.12)] backdrop-blur-xl">
      <div className="mx-auto flex h-[4.25rem] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 text-sm font-medium text-slate-600 md:flex">
          {LINKS.map(l => (
            <a key={l.href} href={l.href} className="rounded-full px-3.5 py-2 transition-colors hover:bg-indigo-50 hover:text-indigo-700">{l.label}</a>
          ))}
          <Link href="/dashboard/buy" className="rounded-full px-3.5 py-2 transition-colors hover:bg-indigo-50 hover:text-indigo-700">Buy a number</Link>
        </nav>
        <div className="flex items-center gap-2">
          {user ? (
            <Link href="/dashboard" className="btn-primary !px-4 !py-2">Dashboard
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
            </Link>
          ) : (
            <>
              <Link href="/login" className="btn-ghost hidden sm:inline-flex">Log in</Link>
              <Link href="/register" className="btn-primary !px-4 !py-2">Get started</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
