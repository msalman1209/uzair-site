"use client";
import Link from "next/link";
import { useStore } from "@/lib/store";
export default function SiteHeader() {
  const { user } = useStore();
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-lg font-bold text-white">N</span><span className="text-lg font-extrabold tracking-tight">NEXT<span className="text-indigo-600">PVA</span></span></Link>
        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
          <a href="#servers" className="hover:text-slate-900">Servers</a><a href="#how" className="hover:text-slate-900">How it works</a><a href="#faq" className="hover:text-slate-900">FAQ</a><Link href="/dashboard/buy" className="hover:text-slate-900">Buy a number</Link>
        </nav>
        <div className="flex items-center gap-2">
          {user ? <Link href="/dashboard" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Dashboard →</Link> : (<>
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">Log in</Link>
            <Link href="/register" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Get started</Link></>)}
        </div>
      </div>
    </header>
  );
}
