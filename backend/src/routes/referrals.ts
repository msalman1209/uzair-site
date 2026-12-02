import { Router } from "express";
import { config } from "../config";
import { db, getUserByReferralCode, type ReferralRow, type UserRow } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { badRequest, round2 } from "../utils";

const router = Router();

router.get("/", requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows = db
    .prepare(
      `SELECT r.*, u.email AS referred_email, u.created_at AS joined_at
       FROM referrals r JOIN users u ON u.id = r.referred_user_id
       WHERE r.referrer_id = ? ORDER BY r.created_at DESC`,
    )
    .all(user.id) as unknown as (ReferralRow & { referred_email: string; joined_at: number })[];
  const earned = round2(rows.reduce((s, r) => s + r.earned, 0));
  res.json({
    code: user.referral_code,
    link: `${config.frontendUrl}/register?ref=${user.referral_code}`,
    commissionRate: 0.05,
    stats: { invited: rows.length, earned },
    invited: rows.map((r) => ({
      name: r.referred_email,
      date: new Date(r.joined_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
      earned: round2(r.earned),
    })),
  });
});

/** Apply a referral code to the signed-in account. Only allowed at register time:
 *  the account must not already have a referrer. (Register accepts the code directly too.) */
router.post("/apply", requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const { code } = req.body || {};
    const user = req.user!;
    if (user.referred_by) throw badRequest("A referral code has already been applied to this account");
    if (!code || typeof code !== "string") throw badRequest("Referral code is required");
    const referrer = getUserByReferralCode(code.trim()) as unknown as UserRow | undefined;
    if (!referrer) throw badRequest("Invalid referral code");
    if (referrer.id === user.id) throw badRequest("You cannot refer yourself");
    db.prepare("UPDATE users SET referred_by = ? WHERE id = ?").run(referrer.id, user.id);
    db.prepare("INSERT OR IGNORE INTO referrals (id, referrer_id, referred_user_id, earned, created_at) VALUES (?, ?, ?, ?, ?)").run(
      `ref-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, referrer.id, user.id, 0, Date.now(),
    );
    res.json({ ok: true, referrer: referrer.name });
  } catch (e) {
    next(e);
  }
});

export default router;
