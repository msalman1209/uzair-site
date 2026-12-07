// One-off migration: copy data from the old SQLite file
// (backend/data/app.sqlite) into MongoDB (MONGODB_URI from .env).
// Run: MONGODB_URI=mongodb://127.0.0.1:27017/uzair-site node scripts/migrate-sqlite-to-mongo.mjs
// Safe to re-run: rows are inserted with ordered:false and duplicate-key
// errors (already-migrated ids) are skipped. The SQLite file is never modified.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import mongoose from "mongoose";
import "dotenv/config";

const SQLITE_PATH = path.resolve(process.env.SQLITE_PATH || "./data/app.sqlite");
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/uzair-site";

if (!fs.existsSync(SQLITE_PATH)) {
  console.log(`No SQLite file at ${SQLITE_PATH} — nothing to migrate.`);
  process.exit(0);
}

const db = new DatabaseSync(SQLITE_PATH, { readOnly: true });
const tables = ["users", "transactions", "activations", "topups", "referrals"];
const existing = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
for (const t of tables) {
  if (!existing.has(t)) console.log(`(table ${t} missing — skipped)`);
}

await mongoose.connect(MONGODB_URI);
const coll = (name) => mongoose.connection.collection(name);

function fixNotifications(row) {
  if (typeof row.notifications === "string") {
    try {
      row.notifications = JSON.parse(row.notifications);
    } catch {
      row.notifications = { email: true, sms: true, lowBalance: false };
    }
  }
  return row;
}

let total = 0;
for (const t of tables) {
  if (!existing.has(t)) continue;
  const rows = db.prepare(`SELECT * FROM ${t}`).all();
  if (rows.length === 0) {
    console.log(`${t}: 0 rows`);
    continue;
  }
  if (t === "users") rows.forEach(fixNotifications);
  const docs = rows.map(({ ...r }) => r);
  try {
    const res = await coll(t).insertMany(docs, { ordered: false });
    console.log(`${t}: migrated ${res.insertedCount} rows`);
    total += res.insertedCount;
  } catch (e) {
    // BulkWriteError: some rows may have failed (duplicates) — count the ones that landed.
    const inserted = e.result?.insertedCount ?? e.insertedCount ?? 0;
    const dupes = (e.writeErrors || []).filter((w) => w.code === 11000).length;
    console.log(`${t}: migrated ${inserted} rows (${dupes} already present, skipped)`);
    total += inserted;
    if (e.writeErrors && e.writeErrors.some((w) => w.code !== 11000)) throw e;
  }
}

console.log(`Done. ${total} rows migrated into MongoDB.`);
await mongoose.disconnect();
db.close();
