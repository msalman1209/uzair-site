"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
export default function Settings() {
  const { user, updateUser, changePassword, setNotify } = useStore();
  const [name, setName] = useState(user?.name || ""); const [email, setEmail] = useState(user?.email || "");
  const [emailNotif, setEmailNotif] = useState(true); const [smsNotif, setSmsNotif] = useState(true); const [lowBal, setLowBal] = useState(false);
  const [currentPw, setCurrentPw] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const saveProfile = async (e: React.FormEvent) => { e.preventDefault(); if (!name.trim() || !email.includes("@")) { setNotify("Enter a valid name and email."); return; } try { await updateUser({ name: name.trim(), email }); setNotify("Profile saved."); } catch { setNotify("Could not save profile — that email may already be in use."); } };
  const changePw = async (e: React.FormEvent) => { e.preventDefault(); if (pw.length < 6 || pw !== pw2) { setNotify("Passwords must match and be at least 6 characters."); return; } try { await changePassword(currentPw, pw); setCurrentPw(""); setPw(""); setPw2(""); setNotify("Password changed."); } catch { setNotify("Password change failed — check your current password."); } };
  const Toggle = ({ on, set, label, desc }: { on: boolean; set: (v: boolean) => void; label: string; desc: string }) => (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-4 last:border-0">
      <div>
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">{desc}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => { set(!on); setNotify(`${label} ${!on ? "enabled" : "disabled"}.`); }} className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${on ? "bg-indigo-600" : "bg-slate-300"}`}>
        <span className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-all ${on ? "ml-5" : "ml-0"}`} />
      </button>
    </div>
  );
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="page-title">Settings</h1>
        <p className="page-sub">Manage your profile, notifications and password.</p>
      </div>

      <form onSubmit={saveProfile} className="card p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-600 font-display text-lg font-bold text-white">{(user?.name || "N").charAt(0).toUpperCase()}</span>
          <div>
            <h2 className="section-title">Profile</h2>
            <p className="text-xs text-slate-400">How you appear across your dashboard.</p>
          </div>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="label">Full name
            <input value={name} onChange={e => setName(e.target.value)} className="input mt-1.5" autoComplete="name" />
          </label>
          <label className="label">Email
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} className="input mt-1.5" autoComplete="email" />
          </label>
        </div>
        <button className="btn-primary mt-5">Save profile</button>
      </form>

      <div className="card p-5 sm:p-6">
        <h2 className="section-title">Notifications</h2>
        <p className="mt-1 text-xs text-slate-400">Choose what we tell you about — we only email what matters.</p>
        <div className="mt-2">
          <Toggle on={emailNotif} set={setEmailNotif} label="Email notifications" desc="Codes, receipts and referral earnings by email." />
          <Toggle on={smsNotif} set={setSmsNotif} label="SMS received alerts" desc="Notify me the moment a code lands on a number." />
          <Toggle on={lowBal} set={setLowBal} label="Low balance warning" desc="Warn me when my wallet drops below $2.00." />
        </div>
      </div>

      <form onSubmit={changePw} className="card p-5 sm:p-6">
        <h2 className="section-title">Change password</h2>
        <p className="mt-1 text-xs text-slate-400">Use a strong password you don&apos;t use anywhere else.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="label sm:col-span-2">Current password
            <input type="password" value={currentPw} onChange={e => setCurrentPw(e.target.value)} className="input mt-1.5" autoComplete="current-password" />
          </label>
          <label className="label">New password
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} className="input mt-1.5" autoComplete="new-password" />
          </label>
          <label className="label">Confirm new password
            <input type="password" value={pw2} onChange={e => setPw2(e.target.value)} className="input mt-1.5" autoComplete="new-password" />
          </label>
        </div>
        <button className="btn-dark mt-5">Change password</button>
      </form>
    </div>
  );
}
