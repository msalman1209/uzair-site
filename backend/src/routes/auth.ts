import { Router } from "express";
import bcrypt from "bcryptjs";
import { config } from "../config";
import { Referral, User, getUserByEmail, getUserById, getUserByReferralCode, publicUser } from "../db";
import { signToken, requireAuth, type AuthedRequest } from "../middleware/auth";
import { ApiError, badRequest, isEmail, newId, referralCodeFor, unauthorized } from "../utils";
import { decryptSecret, encryptSecret, generateTotpSecret, otpauthUrl, verifyTotp } from "../services/totp";
import { isSmtpConfigured, sendPasswordResetEmail } from "../services/email";
import { consumePasswordResetToken, createPasswordResetToken } from "../services/passwordReset";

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
      if (!referrer || referrer.deleted_at) throw badRequest("Invalid referral code");
      if (referrer.email === cleanEmail) throw badRequest("You cannot refer yourself");
      referredBy = referrer.id;
    }
    const id = newId();
    const code = await uniqueReferralCode(name.trim(), cleanEmail);
    const now = Date.now();
    // New accounts start at $0.00 with NO API key (generate one on the
    // API Access page) and 2FA off.
    await User.create({
      id,
      name: name.trim(),
      email: cleanEmail,
      password_hash: bcrypt.hashSync(password, 10),
      balance: 0,
      referral_code: code,
      referred_by: referredBy,
      api_key: null,
      token_version: 0,
      two_factor_enabled: false,
      two_factor_secret_enc: null,
      two_factor_pending_secret_enc: null,
      deleted_at: null,
      notifications: { email: true, sms: true, lowBalance: false },
      created_at: now,
    });
    if (referredBy) {
      await Referral.create({ id: newId(), referrer_id: referredBy, referred_user_id: id, earned: 0, created_at: now });
    }
    const user = await getUserByEmail(cleanEmail);
    res.status(201).json({ token: signToken(id, 0), user: publicUser(user!) });
  } catch (e) {
    next(e);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const code = (req.body || {}).code ?? (req.body || {}).twoFactorCode ?? (req.body || {}).totpCode;
    if (!isEmail(email) || typeof password !== "string") throw badRequest("Email and password are required");
    const user = await getUserByEmail(email.toLowerCase().trim());
    if (!user || user.deleted_at || !bcrypt.compareSync(password, user.password_hash))
      throw unauthorized("Invalid email or password");
    if (user.two_factor_enabled) {
      const secret = decryptSecret(user.two_factor_secret_enc);
      if (code === undefined || code === null || code === "") {
        throw new ApiError(401, "Two-factor code required", { code: "two_factor_required" });
      }
      if (!secret || !verifyTotp(secret, code)) {
        throw new ApiError(401, "Invalid two-factor code", { code: "two_factor_required" });
      }
    }
    res.json({ token: signToken(user.id, user.token_version ?? 0), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.get("/me", requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: publicUser(req.user!) });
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
      if (typeof notifications !== "object" || notifications === null || Array.isArray(notifications))
        throw badRequest("notifications must be an object");
      const allowed = ["email", "sms", "lowBalance"] as const;
      const merged = { ...user.notifications };
      for (const [key, value] of Object.entries(notifications)) {
        if (!(allowed as readonly string[]).includes(key)) throw badRequest(`Unknown notification setting "${key}"`);
        if (typeof value !== "boolean") throw badRequest(`notifications.${key} must be true or false`);
        merged[key as (typeof allowed)[number]] = value;
      }
      updates.notifications = merged;
    }
    if (Object.keys(updates).length === 0) throw badRequest("Nothing to update");
    await User.updateOne({ id: user.id }, { $set: updates });
    const fresh = await getUserById(user.id);
    res.json({ user: publicUser(fresh!) });
  } catch (e) {
    next(e);
  }
});

/** Change password: other sessions are invalidated (token version bump);
 *  the current session gets a fresh token in the response. */
router.post("/change-password", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 6)
      throw badRequest("New password must be at least 6 characters");
    const user = req.user!;
    if (!bcrypt.compareSync(currentPassword, user.password_hash)) throw unauthorized("Current password is incorrect");
    const updated = await User.findOneAndUpdate(
      { id: user.id },
      { $set: { password_hash: bcrypt.hashSync(newPassword, 10) }, $inc: { token_version: 1 } },
      { returnDocument: "after" },
    ).lean();
    res.json({
      message: "Password changed",
      token: signToken(user.id, updated!.token_version ?? 0),
    });
  } catch (e) {
    next(e);
  }
});

/** Invalidate every existing token, including the current session's. */
router.post("/sign-out-everywhere", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await User.updateOne({ id: req.user!.id }, { $inc: { token_version: 1 } });
    res.json({ message: "Signed out everywhere" });
  } catch (e) {
    next(e);
  }
});

// --- Two-factor auth (TOTP) -------------------------------------------------
// Setup returns the secret ONCE (pending, encrypted at rest); verify with a
// code from the authenticator app enables it. The secret is never returned
// again after setup.

router.post("/2fa/setup", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { password } = req.body || {};
    const user = req.user!;
    if (typeof password !== "string" || !bcrypt.compareSync(password, user.password_hash))
      throw unauthorized("Password is incorrect");
    if (user.two_factor_enabled) throw new ApiError(409, "Two-factor authentication is already enabled");
    const secret = generateTotpSecret();
    await User.updateOne(
      { id: user.id },
      { $set: { two_factor_pending_secret_enc: encryptSecret(secret) } },
    );
    res.json({ secret, otpauthUrl: otpauthUrl(secret, user.email) });
  } catch (e) {
    next(e);
  }
});

router.post("/2fa/verify", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { code } = req.body || {};
    const user = req.user!;
    if (user.two_factor_enabled) throw new ApiError(409, "Two-factor authentication is already enabled");
    const secret = decryptSecret(user.two_factor_pending_secret_enc);
    if (!secret) throw badRequest("Start two-factor setup first");
    if (!verifyTotp(secret, code)) throw badRequest("Invalid two-factor code");
    await User.updateOne(
      { id: user.id },
      {
        $set: {
          two_factor_enabled: true,
          two_factor_secret_enc: user.two_factor_pending_secret_enc,
          two_factor_pending_secret_enc: null,
        },
      },
    );
    const fresh = await getUserById(user.id);
    res.json({ message: "Two-factor authentication enabled", user: publicUser(fresh!) });
  } catch (e) {
    next(e);
  }
});

router.post("/2fa/disable", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { password, code } = req.body || {};
    const user = req.user!;
    if (!user.two_factor_enabled) throw badRequest("Two-factor authentication is not enabled");
    if (typeof password !== "string" || !bcrypt.compareSync(password, user.password_hash))
      throw unauthorized("Password is incorrect");
    const secret = decryptSecret(user.two_factor_secret_enc);
    if (!secret || !verifyTotp(secret, code)) throw badRequest("Invalid two-factor code");
    await User.updateOne(
      { id: user.id },
      {
        $set: {
          two_factor_enabled: false,
          two_factor_secret_enc: null,
          two_factor_pending_secret_enc: null,
        },
      },
    );
    const fresh = await getUserById(user.id);
    res.json({ message: "Two-factor authentication disabled", user: publicUser(fresh!) });
  } catch (e) {
    next(e);
  }
});

/**
 * Delete account (soft delete): email/name anonymised, API key revoked,
 * 2FA secrets cleared, all tokens invalidated, login/API refuse. The
 * account row, activations and transactions are retained for records but
 * are inaccessible (no login, no API key, anonymised identity).
 */
router.post("/delete-account", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { password, confirm } = req.body || {};
    const user = req.user!;
    if (confirm !== "DELETE") throw badRequest('Type DELETE to confirm account deletion');
    if (typeof password !== "string" || !bcrypt.compareSync(password, user.password_hash))
      throw unauthorized("Password is incorrect");
    await User.updateOne(
      { id: user.id },
      {
        $set: {
          deleted_at: Date.now(),
          name: "Deleted user",
          email: `deleted+${user.id}@deleted.invalid`,
          referral_code: `DELETED${user.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16).toUpperCase()}`,
          api_key: null,
          two_factor_enabled: false,
          two_factor_secret_enc: null,
          two_factor_pending_secret_enc: null,
        },
        $inc: { token_version: 1 },
      },
    );
    res.json({ message: "Account deleted" });
  } catch (e) {
    next(e);
  }
});

/**
 * Forgot password. Honest states only: SMTP not configured -> 503 (no fake
 * "sent"); configured -> generic 200 whether or not the account exists,
 * with a hashed single-use 1-hour token emailed as a reset link.
 */
router.post("/forgot-password", async (req, res, next) => {
  try {
    if (!isSmtpConfigured()) {
      throw new ApiError(
        503,
        "Password reset email is not configured on this server. Please contact support to reset your password.",
      );
    }
    const { email } = req.body || {};
    if (isEmail(email)) {
      const user = await getUserByEmail(email.toLowerCase().trim());
      if (user && !user.deleted_at) {
        const token = await createPasswordResetToken(user.id);
        const resetUrl = `${config.frontendUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
        try {
          await sendPasswordResetEmail(user.email, resetUrl);
        } catch {
          throw new ApiError(502, "Could not send the password reset email — please try again later.");
        }
      }
    }
    res.json({ message: "If an account exists for that email, a reset link was sent." });
  } catch (e) {
    next(e);
  }
});

router.post("/reset-password", async (req, res, next) => {
  try {
    const { token } = req.body || {};
    const newPassword = (req.body || {}).newPassword ?? (req.body || {}).password;
    if (typeof newPassword !== "string" || newPassword.length < 6)
      throw badRequest("New password must be at least 6 characters");
    const userId = await consumePasswordResetToken(token);
    if (!userId) throw badRequest("This reset link is invalid or has expired");
    const user = await getUserById(userId);
    if (!user || user.deleted_at) throw badRequest("This reset link is invalid or has expired");
    await User.updateOne(
      { id: userId },
      { $set: { password_hash: bcrypt.hashSync(newPassword, 10) }, $inc: { token_version: 1 } },
    );
    res.json({ message: "Password reset — please log in with your new password" });
  } catch (e) {
    next(e);
  }
});

export default router;
