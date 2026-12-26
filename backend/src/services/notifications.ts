import { Notification, getUserById } from "../db";
import { newId } from "../utils";

/**
 * In-app notifications (bell). Created on: code received (respecting the
 * user's notifications.sms toggle, deduped per activation), top-up
 * approved/rejected, referral earned, number transfer sent/received.
 * Notification failures must never break the action that triggered them,
 * so creation errors are swallowed (duplicate dedupe keys included).
 */
export async function createNotification(input: {
  userId: string;
  type: string;
  title: string;
  body: string;
  href?: string | null;
  dedupeKey?: string | null;
}): Promise<void> {
  try {
    await Notification.create({
      id: newId(),
      user_id: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href ?? null,
      read: false,
      dedupe_key: input.dedupeKey ?? null,
      created_at: Date.now(),
    });
  } catch {
    // Duplicate dedupe key or transient DB issue — never fail the caller.
  }
}

/** Code-received notification, once per activation, honouring the sms toggle. */
export async function notifyCodeReceived(activation: {
  id: string;
  user_id: string;
  service: string;
  number: string;
}): Promise<void> {
  const user = await getUserById(activation.user_id).catch(() => undefined);
  if (!user || user.deleted_at) return;
  if (user.notifications && user.notifications.sms === false) return;
  await createNotification({
    userId: activation.user_id,
    type: "code_received",
    title: "Code received",
    body: `Your ${activation.service} code for ${activation.number} has arrived.`,
    href: "/dashboard/numbers",
    dedupeKey: `code-received:${activation.id}`,
  });
}
