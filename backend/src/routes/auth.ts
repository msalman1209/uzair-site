import { Router } from "express";
import bcrypt from "bcryptjs";
import { db, getUserByEmail, getUserByReferralCode, publicUser } from "../db";
import { signToken, requireAuth, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, isEmail, newId, randomApiKey, referralCodeFor, unauthorized } from "../utils";

const router = Router();
const WELCOME_CREDIT = 25;

function uniqueReferralCode(name: string, email: string): string {
  for (let i = 0; i < 10; i++) {
    const code = referralCodeFor(name, email);
    if (!getUserByReferralCode(code)) return code;
  }
  return referralCodeFor(name, email) + Date.now().toString(36).toUpperCase();
}

router.post("/register", (req, res, next) => {
  try {
    const { name, email, password, referralCode } = req.body || {};
    if (!name || typeof name !== "string" || !name.trim()) throw badRequest("Name is required");
    if (!isEmail(email)) throw badRequest("A valid email is required");
    if (!password || typeof password !== "string" || password.length < 6)
      throw badRequest("Password must be at least 6 characters");
    const cleanEmail = email.toLowerCase().trim();
    if (getUserByEmail(cleanEmail)) throw new ApiError(409, "An account with this email already exists");
    let referredBy: string | null = null;
    if (referralCode && typeof referralCode === "string" && referralCode.trim()) {
      const referrer = getUserByReferralCode(referralCode.trim());
      if (!referrer) throw badRequest("Invalid referral code");
      if (referrer.email === cleanEmail) throw badRequest("You cannot refer yourself");
      referredBy = referrer.id;
    }
    const id = newId();
    const hash = bcrypt.hashSync(password, 10);
    const code = uniqueReferralCode(name.trim(), cleanEmail);
    const now = Date.now();
    db.prepare(
      "INSERT INTO users (id, name, email, password_hash, balance, referral_code, referred_by, api_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, name.trim(), cleanEmail, hash, WELCOME_CREDIT, code, referredBy, randomApiKey(), now);
    db.prepare("INSERT INTO transactions (id, user_id, type, amount, description, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      `tx-${now}-welcome`, id, "topup", WELCOME_CREDIT, "Welcome credit", now,
    );
    if (referredBy) {
      db.prepare("INSERT INTO referrals (id, referrer_id, referred_user_id, earned, created_at) VALUES (?, ?, ?, ?, ?)").run(
        newId(), referredBy, id, 0, now,
      );
    }
    const user = getUserByEmail(cleanEmail)!;
    res.status(201).json({ token: signToken(id), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.post("/login", (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!isEmail(email) || typeof password !== "string") throw badRequest("Email and password are required");
    const user = getUserByEmail(email.toLowerCase().trim());
    if (!user || !bcrypt.compareSync(password, user.password_hash)) throw unauthorized("Invalid email or password");
    res.json({ token: signToken(user.id), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.get("/me", requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: publicUser(req.user!) });
});

router.post("/forgot-password", (req, res) => {
  // Demo: no real email is sent. Always 200 so account existence is not leaked.
  res.json({ message: "If an account exists for that email, a reset link was sent (demo — no email is actually sent)." });
});

router.patch("/me", requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const { name, email, notifications } = req.body || {};
    const user = req.user!;
    const updates: string[] = [];
    const params: string[] = [];
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) throw badRequest("Name cannot be empty");
      updates.push("name = ?");
      params.push(name.trim());
    }
    if (email !== undefined) {
      if (!isEmail(email)) throw badRequest("A valid email is required");
      const clean = email.toLowerCase().trim();
      const other = getUserByEmail(clean);
      if (other && other.id !== user.id) throw badRequest("That email is already in use");
      updates.push("email = ?");
      params.push(clean);
    }
    if (notifications !== undefined) {
      if (typeof notifications !== "object" || notifications === null) throw badRequest("notifications must be an object");
      const merged = { ...JSON.parse(user.notifications || "{}"), ...notifications };
      updates.push("notifications = ?");
      params.push(JSON.stringify(merged));
    }
    if (updates.length === 0) throw badRequest("Nothing to update");
    db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(...params, user.id);
    const fresh = db.prepare("SELECT * FROM users WHERE id = ?").get(user.id) as unknown as typeof user;
    res.json({ user: publicUser(fresh) });
  } catch (e) {
    next(e);
  }
});

router.post("/change-password", requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 6)
      throw badRequest("New password must be at least 6 characters");
    const user = req.user!;
    if (!bcrypt.compareSync(currentPassword, user.password_hash)) throw unauthorized("Current password is incorrect");
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(newPassword, 10), user.id);
    res.json({ message: "Password changed" });
  } catch (e) {
    next(e);
  }
});

export default router;
