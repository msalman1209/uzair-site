import { Router } from "express";
import bcrypt from "bcryptjs";
import { Referral, User, getUserByEmail, getUserById, getUserByReferralCode, publicUser } from "../db";
import { signToken, requireAuth, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, isEmail, newId, randomApiKey, referralCodeFor, unauthorized } from "../utils";

const router = Router();

async function uniqueReferralCode(name: string, email: string): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = referralCodeFor(name, email);
    if (!(await getUserByReferralCode(code))) return code;
  }
  return referralCodeFor(name, email) + Date.now().toString(36).toUpperCase();
}

router.post("/register", async (req, res, next) => {
  try {
    const { name, email, password, referralCode } = req.body || {};
    if (!name || typeof name !== "string" || !name.trim()) throw badRequest("Name is required");
    if (!isEmail(email)) throw badRequest("A valid email is required");
    if (!password || typeof password !== "string" || password.length < 6)
      throw badRequest("Password must be at least 6 characters");
    const cleanEmail = email.toLowerCase().trim();
    if (await getUserByEmail(cleanEmail)) throw new ApiError(409, "An account with this email already exists");
    let referredBy: string | null = null;
    if (referralCode && typeof referralCode === "string" && referralCode.trim()) {
      const referrer = await getUserByReferralCode(referralCode.trim());
      if (!referrer) throw badRequest("Invalid referral code");
      if (referrer.email === cleanEmail) throw badRequest("You cannot refer yourself");
      referredBy = referrer.id;
    }
    const id = newId();
    const hash = bcrypt.hashSync(password, 10);
    const code = await uniqueReferralCode(name.trim(), cleanEmail);
    const now = Date.now();
    // New accounts start at $0.00 — no welcome credit.
    await User.create({
      id,
      name: name.trim(),
      email: cleanEmail,
      password_hash: hash,
      balance: 0,
      referral_code: code,
      referred_by: referredBy,
      api_key: randomApiKey(),
      notifications: { email: true, sms: true, lowBalance: false },
      created_at: now,
    });
    if (referredBy) {
      await Referral.create({ id: newId(), referrer_id: referredBy, referred_user_id: id, earned: 0, created_at: now });
    }
    const user = await getUserByEmail(cleanEmail);
    res.status(201).json({ token: signToken(id), user: publicUser(user!) });
  } catch (e) {
    next(e);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!isEmail(email) || typeof password !== "string") throw badRequest("Email and password are required");
    const user = await getUserByEmail(email.toLowerCase().trim());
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

router.patch("/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { name, email, notifications } = req.body || {};
    const user = req.user!;
    const updates: Record<string, unknown> = {};
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) throw badRequest("Name cannot be empty");
      updates.name = name.trim();
    }
    if (email !== undefined) {
      if (!isEmail(email)) throw badRequest("A valid email is required");
      const clean = email.toLowerCase().trim();
      const other = await getUserByEmail(clean);
      if (other && other.id !== user.id) throw badRequest("That email is already in use");
      updates.email = clean;
    }
    if (notifications !== undefined) {
      if (typeof notifications !== "object" || notifications === null) throw badRequest("notifications must be an object");
      updates.notifications = { ...user.notifications, ...notifications };
    }
    if (Object.keys(updates).length === 0) throw badRequest("Nothing to update");
    await User.updateOne({ id: user.id }, { $set: updates });
    const fresh = await getUserById(user.id);
    res.json({ user: publicUser(fresh!) });
  } catch (e) {
    next(e);
  }
});

router.post("/change-password", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 6)
      throw badRequest("New password must be at least 6 characters");
    const user = req.user!;
    if (!bcrypt.compareSync(currentPassword, user.password_hash)) throw unauthorized("Current password is incorrect");
    await User.updateOne({ id: user.id }, { $set: { password_hash: bcrypt.hashSync(newPassword, 10) } });
    res.json({ message: "Password changed" });
  } catch (e) {
    next(e);
  }
});

export default router;
