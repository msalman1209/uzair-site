import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { getUserByApiKey, getUserById, type UserRow } from "../db";
import { unauthorized } from "../utils";

export interface AuthedRequest extends Request {
  user?: UserRow;
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return next(unauthorized("Missing Authorization header"));
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    const user = getUserById(payload.sub);
    if (!user) return next(unauthorized("Account not found"));
    req.user = user;
    next();
  } catch {
    return next(unauthorized("Invalid or expired token"));
  }
}

/** API-key auth for the public /api/v1 API: X-API-Key header or ?api_key= (or ?key=). */
export function requireApiKey(req: AuthedRequest, _res: Response, next: NextFunction) {
  const key =
    (req.headers["x-api-key"] as string | undefined) ||
    (req.query.api_key as string | undefined) ||
    (req.query.key as string | undefined) ||
    "";
  if (!key) return next(unauthorized("Missing API key (X-API-Key header or ?api_key=)"));
  const user = getUserByApiKey(key);
  if (!user) return next(unauthorized("Invalid API key"));
  req.user = user;
  next();
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: "7d" });
}
