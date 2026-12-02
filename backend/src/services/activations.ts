import { db, publicActivation, type ActivationRow } from "../db";
import { randomCode } from "../utils";

/**
 * Server-side version of the old frontend timer:
 * - a "listening" activation older than 7s gets its (simulated) code delivered
 * - a "listening" activation past its 20-minute expiry becomes "expired"
 * Runs lazily whenever an activation is read, so no background job is needed.
 */
export function refreshActivation(row: ActivationRow): ActivationRow {
  if (row.status !== "listening") return row;
  const now = Date.now();
  if (now > row.expires_at) {
    db.prepare("UPDATE activations SET status = 'expired' WHERE id = ?").run(row.id);
    return { ...row, status: "expired" };
  }
  if (now - row.created_at > 7000) {
    const code = randomCode();
    db.prepare("UPDATE activations SET status = 'received', code = ? WHERE id = ?").run(code, row.id);
    return { ...row, status: "received", code };
  }
  return row;
}

export function refreshAndPublic(row: ActivationRow) {
  return publicActivation(refreshActivation(row));
}
