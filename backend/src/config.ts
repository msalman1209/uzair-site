import "dotenv/config";
import crypto from "node:crypto";

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret:
    process.env.JWT_SECRET ||
    (() => {
      // Dev-only fallback so the server starts without a .env; never rely on
      // this in production — set JWT_SECRET in .env (see .env.example).
      console.warn("[backend] WARNING: JWT_SECRET not set, using an ephemeral dev secret. Set JWT_SECRET in backend/.env.");
      return crypto.randomBytes(32).toString("hex");
    })(),
  databasePath: process.env.DATABASE_PATH || "./data/app.sqlite",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  backendPublicUrl: process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`,
  smsProvider: process.env.SMS_PROVIDER || "simulated",
  smsProviderApiKey: process.env.SMS_PROVIDER_API_KEY || "",
};
