import Link from "next/link";
import Logo from "@/components/Logo";

export default function SiteFooter() {
  return (
    <footer className="border-t border-slate-200/80 bg-white text-slate-500">
      <div aria-hidden className="gradient-primary h-1" />
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Logo />
          <p className="mt-4 max-w-sm text-sm leading-6">Virtual numbers for instant OTP verification. One account, five servers plus All in One, live provider catalog.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <span className="badge-indigo">Live services</span>
            <span className="badge-indigo">Live countries</span>
            <span className="badge-violet">Live prices &amp; stock</span>
          </div>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-slate-900">Servers</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>All in One</li>
            <li>LTR 1 - LowRate Line</li>
            <li>LTR 2 - Real SIM</li>
            <li>STR 1 - USA Carrier 1</li>
            <li>STR 2 - USA Carrier 2</li>
            <li>Global OTP</li>
          </ul>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-slate-900">Product</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link href="/dashboard/buy" className="transition-colors hover:text-indigo-600">Buy a number</Link></li>
            <li><Link href="/dashboard/wallet" className="transition-colors hover:text-indigo-600">Top up wallet</Link></li>
            <li><Link href="/dashboard/api" className="transition-colors hover:text-indigo-600">API access</Link></li>
            <li><Link href="/dashboard/referrals" className="transition-colors hover:text-indigo-600">Refer &amp; Earn</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-display text-sm font-bold text-slate-900">Account</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link href="/login" className="transition-colors hover:text-indigo-600">Log in</Link></li>
            <li><Link href="/register" className="transition-colors hover:text-indigo-600">Create account</Link></li>
            <li><Link href="/forgot-password" className="transition-colors hover:text-indigo-600">Forgot password</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-200/80 bg-slate-50/60">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-400 sm:flex-row sm:px-6">
          <span>© 2026 NEXTPVA. Services, countries, stock and prices are refreshed from the live provider catalog.</span>
          <span>Email only — no ID documents.</span>
        </div>
      </div>
    </footer>
  );
}
