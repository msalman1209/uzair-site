import { Router } from "express";
import { Notification } from "../db";
import { requireAuth, type AuthedRequest } from "../middleware/auth";
import { notFound } from "../utils";

const router = Router();

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const [rows, unreadCount] = await Promise.all([
      Notification.find({ user_id: req.user!.id }).sort({ created_at: -1 }).limit(100).lean(),
      Notification.countDocuments({ user_id: req.user!.id, read: false }),
    ]);
    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        href: n.href ?? null,
        read: Boolean(n.read),
        createdAt: n.created_at,
      })),
      unreadCount,
    });
  } catch (e) {
    next(e);
  }
});

router.post("/read-all", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await Notification.updateMany({ user_id: req.user!.id, read: false }, { $set: { read: true } });
    res.json({ ok: true, unreadCount: 0 });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/read", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const updated = await Notification.findOneAndUpdate(
      { id: req.params.id, user_id: req.user!.id },
      { $set: { read: true } },
      { returnDocument: "after" },
    ).lean();
    if (!updated) throw notFound("Notification not found");
    const unreadCount = await Notification.countDocuments({ user_id: req.user!.id, read: false });
    res.json({ ok: true, id: updated.id, read: true, unreadCount });
  } catch (e) {
    next(e);
  }
});

export default router;
