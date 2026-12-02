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
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-3 last:border-0"><div><p className="font-medium">{label}</p><p className="text-xs text-slate-500">{desc}</p></div><button type="button" onClick={() => { set(!on); setNotify(`${label} ${!on ? "enabled" : "disabled"}.`); }} className={`h-6 w-11 shrink-0 rounded-full p-0.5 ${on ? "bg-indigo-600" : "bg-slate-300"}`}><span className={`block h-5 w-5 rounded-full bg-white transition-all ${on ? "ml-5" : "ml-0"}`} /></button></div>);
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Settings</h1><p className="text-sm text-slate-500">Manage your profile, notifications and password.</p></div>
      <form onSubmit={saveProfile} className="rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold">Profile</h2>
        <label className="mt-4 block text-sm font-medium">Full name<input value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
        <label className="mt-4 block text-sm font-medium">Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
        <button className="mt-5 rounded-lg bg-indigo-600 px-5 py-2.5 font-semibold text-white hover:bg-indigo-700">Save profile</button></form>
      <div className="rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold">Notifications</h2>
        <Toggle on={emailNotif} set={setEmailNotif} label="Email notifications" desc="Codes, receipts and referral earnings by email." />
        <Toggle on={smsNotif} set={setSmsNotif} label="SMS received alerts" desc="Notify me the moment a code lands on a number." />
        <Toggle on={lowBal} set={setLowBal} label="Low balance warning" desc="Warn me when my wallet drops below $2.00." /></div>
      <form onSubmit={changePw} className="rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold">Change password</h2>
        <label className="mt-4 block text-sm font-medium">Current password<input type="password" value={currentPw} onChange={e => setCurrentPw(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
        <label className="mt-4 block text-sm font-medium">New password<input type="password" value={pw} onChange={e => setPw(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
        <label className="mt-4 block text-sm font-medium">Confirm new password<input type="password" value={pw2} onChange={e => setPw2(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
        <button className="mt-5 rounded-lg bg-slate-900 px-5 py-2.5 font-semibold text-white">Change password</button></form>
    </div>
  );
}
