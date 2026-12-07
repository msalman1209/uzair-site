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
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    const user = await getUserById(payload.sub);
    if (!user) return next(unauthorized("Account not found"));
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

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: "7d" });
}
