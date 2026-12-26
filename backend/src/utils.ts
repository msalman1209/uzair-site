import crypto from "node:crypto";

/** Round money to 2 decimal places (balances are stored as REAL dollars). */
export const round2 = (n: number) => Math.round(n * 100) / 100;

export const newId = () => crypto.randomUUID();

export const randomToken = (len = 10) =>
  Array.from({ length: len }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

export const randomCode = () => Math.floor(100000 + Math.random() * 899999).toString();

export const randomApiKey = (prefix = "npk_") =>
  prefix +
  Array.from({ length: 24 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

export const maskApiKey = (key: string) =>
  key.length > 12 ? key.slice(0, 8) + "••••••••••••••••" + key.slice(-4) : "••••••••";

export function referralCodeFor(name: string, email: string): string {
  const base = (name || email.split("@")[0]).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "USER";
  return base + Math.floor(10 + Math.random() * 89).toString();
}

export const isEmail = (s: unknown): s is string =>
  typeof s === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** Hide the password in a MongoDB URI for safe logging, e.g. mongodb+srv://user:***@cluster/db */
export const maskMongoUri = (uri: string) => uri.replace(/\/\/([^:/?#]+):[^@/?#]*@/, "//$1:***@");

export class ApiError extends Error {
  status: number;
  /** Machine-readable error code, e.g. "price_changed" (buy quote integrity). */
  code?: string;
  /** Current computed total for code="price_changed" rejections. */
  currentTotal?: number;
  constructor(status: number, message: string, extra?: { code?: string; currentTotal?: number }) {
    super(message);
    this.status = status;
    if (extra?.code !== undefined) this.code = extra.code;
    if (extra?.currentTotal !== undefined) this.currentTotal = extra.currentTotal;
  }
}

export const badRequest = (msg: string) => new ApiError(400, msg);
export const unauthorized = (msg = "Unauthorized") => new ApiError(401, msg);
export const notFound = (msg = "Not found") => new ApiError(404, msg);
