import { Router } from "express";
import { config } from "../config";
import { Referral, User, getUserByReferralCode } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { badRequest, round2 } from "../utils";

const router = Router();

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.user!;
    const rows = await Referral.find({ referrer_id: user.id }).sort({ created_at: -1 }).lean();
    const referredIds = rows.map((r) => r.referred_user_id);
    const referredUsers = await User.find({ id: { $in: referredIds } }).lean();
    const byId = new Map(referredUsers.map((u) => [u.id, u]));
    const earned = round2(rows.reduce((s, r) => s + r.earned, 0));
    res.json({
      code: user.referral_code,
      link: `${config.frontendUrl}/register?ref=${user.referral_code}`,
      commissionRate: 0.05,
      stats: { invited: rows.length, earned },
      invited: rows.map((r) => {
        const u = byId.get(r.referred_user_id);
        return {
          name: u ? u.email : r.referred_user_id,
          date: new Date(u ? u.created_at : r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
          earned: round2(r.earned),
        };
      }),
    });
  } catch (e) {
    next(e);
  }
});

/** Apply a referral code to the signed-in account. Only allowed at register time:
 *  the account must not already have a referrer. (Register accepts the code directly too.) */
router.post("/apply", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { code } = req.body || {};
    const user = req.user!;
    if (user.referred_by) throw badRequest("A referral code has already been applied to this account");
    if (!code || typeof code !== "string") throw badRequest("Referral code is required");
    const referrer = await getUserByReferralCode(code.trim());
    if (!referrer) throw badRequest("Invalid referral code");
    if (referrer.id === user.id) throw badRequest("You cannot refer yourself");
    await User.updateOne({ id: user.id }, { $set: { referred_by: referrer.id } });
    await Referral.updateOne(
      { referred_user_id: user.id },
      { $setOnInsert: { id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, referrer_id: referrer.id, referred_user_id: user.id, earned: 0, created_at: Date.now() } },
      { upsert: true },
    );
    res.json({ ok: true, referrer: referrer.name });
  } catch (e) {
    next(e);
  }
});

export default router;
