import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { getUserByApiKey, getUserById, type UserRow } from "../db";
import { unauthorized } from "../utils";

export interface AuthedRequest extends Request {
  user?: UserRow;
}

export async function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return next(unauthorized("Missing Authorization header"));
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string; tv?: number };
    const user = await getUserById(payload.sub);
    if (!user || user.deleted_at) return next(unauthorized("Account not found"));
    // Token version: bumped on password change / sign-out-everywhere /
    // account deletion. Old tokens without a version count as version 0,
    // so they stay valid only while the account version is still 0.
    if ((payload.tv ?? 0) !== (user.token_version ?? 0))
      return next(unauthorized("Session expired — please log in again"));
    req.user = user;
    next();
  } catch (e) {
    // JsonWebTokenError covers both invalid and expired tokens
    // (TokenExpiredError extends it).
    if (e instanceof jwt.JsonWebTokenError) return next(unauthorized("Invalid or expired token"));
    return next(e);
  }
}

/** API-key auth for the public /api/v1 API: X-API-Key header or ?api_key= (or ?key=). */
export async function requireApiKey(req: AuthedRequest, _res: Response, next: NextFunction) {
  const key =
    (req.headers["x-api-key"] as string | undefined) ||
    (req.query.api_key as string | undefined) ||
    (req.query.key as string | undefined) ||
    "";
  if (!key) return next(unauthorized("Missing API key (X-API-Key header or ?api_key=)"));
  try {
    const user = await getUserByApiKey(key);
    if (!user) return next(unauthorized("Invalid API key"));
    req.user = user;
    next();
  } catch (e) {
    return next(e);
  }
}

/** Admin-key auth for operator-only actions (top-up approve/reject):
 *  X-Admin-Key header must equal ADMIN_API_KEY from backend/.env.
 *  Until ADMIN_API_KEY is set, every admin action is refused. */
function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function requireAdminKey(req: Request, _res: Response, next: NextFunction) {
  const key = (req.headers["x-admin-key"] as string | undefined) || "";
  if (!config.adminApiKey) return next(unauthorized("Admin key is not configured (set ADMIN_API_KEY in backend/.env)"));
  if (!safeEqual(key, config.adminApiKey)) return next(unauthorized("Invalid admin key"));
  next();
}

/** Cron-or-admin auth for POST/GET /api/wallet/check-payments.
 *  Vercel Cron calls with `Authorization: Bearer <CRON_SECRET>`; the operator
 *  (or an external scheduler) may use X-Admin-Key instead. Either secret
 *  must be configured and match — with neither set, every call is refused. */
export function requireCronOrAdminKey(req: Request, _res: Response, next: NextFunction) {
  const auth = (req.headers.authorization as string | undefined) || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (config.cronSecret && safeEqual(bearer, config.cronSecret)) return next();
  const adminKey = (req.headers["x-admin-key"] as string | undefined) || "";
  if (config.adminApiKey && safeEqual(adminKey, config.adminApiKey)) return next();
  return next(unauthorized("Invalid cron secret or admin key"));
}

export function signToken(userId: string, tokenVersion = 0): string {
  return jwt.sign({ sub: userId, tv: tokenVersion }, config.jwtSecret, { expiresIn: "7d" });
}
