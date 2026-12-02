import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  balance: number;
  referral_code: string;
  referred_by: string | null;
  api_key: string;
  notifications: string; // JSON: { email, sms, lowBalance }
  created_at: number;
}

export interface TxRow {
  id: string;
  user_id: string;
  type: "topup" | "purchase" | "refund" | "referral";
  amount: number;
  description: string;
  created_at: number;
}

export interface ActivationRow {
  id: string;
  user_id: string;
  service: string;
  country: string;
  country_code: string;
  server: string;
  server_name: string;
  number: string;
  price: number;
  status: "listening" | "received" | "expired" | "cancelled";
  code: string | null;
  created_at: number;
  expires_at: number;
  api_link: string;
  api_token: string;
  refundable: number; // 0 | 1
  /** Provider that rented this number: "simulated" | "icksms" | ... (see providers/registry.ts). */
  provider: string;
  /** The provider's own activation id (for getSms / cancel). Null for simulated. */
  provider_activation_id: string | null;
  /** What the provider charged, in USDT. Null when unknown / simulated. */
  provider_price: number | null;
  /** Provider rental expiry (ms epoch). Null when the provider gives none. */
  provider_expires_at: number | null;
}

export interface TopupRow {
  id: string;
  user_id: string;
  amount: number;
  method: string;
  address: string;
  status: "pending" | "confirmed";
  created_at: number;
  confirmed_at: number | null;
}

export interface ReferralRow {
  id: string;
  referrer_id: string;
  referred_user_id: string;
  earned: number;
  created_at: number;
}

const dbPath = path.resolve(config.databasePath);
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      balance REAL NOT NULL DEFAULT 25,
      referral_code TEXT NOT NULL UNIQUE,
      referred_by TEXT,
      api_key TEXT NOT NULL UNIQUE,
      notifications TEXT NOT NULL DEFAULT '{"email":true,"sms":true,"lowBalance":false}',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      description TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      service TEXT NOT NULL,
      country TEXT NOT NULL,
      country_code TEXT NOT NULL,
      server TEXT NOT NULL,
      server_name TEXT NOT NULL,
      number TEXT NOT NULL,
      price REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'listening',
      code TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      api_link TEXT NOT NULL,
      api_token TEXT NOT NULL UNIQUE,
      refundable INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS topups (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      confirmed_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      referrer_id TEXT NOT NULL,
      referred_user_id TEXT NOT NULL UNIQUE,
      earned REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_act_user ON activations(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_act_token ON activations(api_token);
  `);
  // Migration-safe: add provider columns to pre-existing DBs (no-ops when present).
  const actCols = db.prepare("PRAGMA table_info(activations)").all() as { name: string }[];
  const actNames = new Set(actCols.map((c) => c.name));
  if (!actNames.has("provider")) db.exec("ALTER TABLE activations ADD COLUMN provider TEXT NOT NULL DEFAULT 'simulated'");
  if (!actNames.has("provider_activation_id")) db.exec("ALTER TABLE activations ADD COLUMN provider_activation_id TEXT");
  if (!actNames.has("provider_price")) db.exec("ALTER TABLE activations ADD COLUMN provider_price REAL");
  if (!actNames.has("provider_expires_at")) db.exec("ALTER TABLE activations ADD COLUMN provider_expires_at INTEGER");
}

export function getUserById(id: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as UserRow | undefined;
}

export function getUserByEmail(email: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as unknown as UserRow | undefined;
}

export function getUserByApiKey(key: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE api_key = ?").get(key) as unknown as UserRow | undefined;
}

export function getUserByReferralCode(code: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE referral_code = ?").get(code.toUpperCase()) as unknown as UserRow | undefined;
}

export function addTransaction(userId: string, type: TxRow["type"], amount: number, description: string) {
  const id = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  db.prepare("INSERT INTO transactions (id, user_id, type, amount, description, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    id, userId, type, amount, description, Date.now(),
  );
  return id;
}

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    balance: u.balance,
    referralCode: u.referral_code,
    notifications: JSON.parse(u.notifications || "{}"),
    createdAt: u.created_at,
  };
}

export function publicActivation(a: ActivationRow) {
  return {
    id: a.id,
    service: a.service,
    country: a.country,
    countryCode: a.country_code,
    server: a.server,
    serverName: a.server_name,
    number: a.number,
    price: a.price,
    status: a.status,
    code: a.code,
    createdAt: a.created_at,
    expiresAt: a.expires_at,
    apiLink: a.api_link,
    refundable: a.refundable === 1,
  };
}
