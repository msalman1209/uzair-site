import Link from "next/link";
export default function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-4 sm:px-6">
        <div><div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white">N</span><span className="font-extrabold">NEXTPVA</span></div><p className="mt-3 text-sm text-slate-500">Virtual numbers for instant OTP verification. One account, four servers, thousands of numbers.</p></div>
        <div><h4 className="text-sm font-bold">Servers</h4><ul className="mt-3 space-y-2 text-sm text-slate-500"><li>Real Sim — Non-VoIP</li><li>API Server</li><li>Area Code</li><li>Global OTP</li></ul></div>
        <div><h4 className="text-sm font-bold">Product</h4><ul className="mt-3 space-y-2 text-sm text-slate-500"><li><Link href="/dashboard/buy" className="hover:text-slate-900">Buy a number</Link></li><li><Link href="/dashboard/wallet" className="hover:text-slate-900">Top up wallet</Link></li><li><Link href="/dashboard/api" className="hover:text-slate-900">API access</Link></li><li><Link href="/dashboard/referrals" className="hover:text-slate-900">Refer &amp; Earn</Link></li></ul></div>
        <div><h4 className="text-sm font-bold">Account</h4><ul className="mt-3 space-y-2 text-sm text-slate-500"><li><Link href="/login" className="hover:text-slate-900">Log in</Link></li><li><Link href="/register" className="hover:text-slate-900">Create account</Link></li><li><Link href="/forgot-password" className="hover:text-slate-900">Forgot password</Link></li></ul></div>
      </div>
      <div className="border-t border-slate-200 py-4 text-center text-xs text-slate-400">Demo clone built for illustration — SMS codes are simulated. No real phone numbers or SMS provider are connected. © 2026 NEXTPVA demo.</div>
    </footer>
  );
}
