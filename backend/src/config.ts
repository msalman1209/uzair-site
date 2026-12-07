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
  // MongoDB (Mongoose). Local mongod: mongodb://127.0.0.1:27017/uzair-site
  // MongoDB Atlas: mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority
  mongodbUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/uzair-site",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  backendPublicUrl: process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`,
  smsProvider: process.env.SMS_PROVIDER || "simulated",
  smsProviderApiKey: process.env.SMS_PROVIDER_API_KEY || "",
  // icksms.com — regular customer API (NOT the reseller API; that comes later
  // as its own provider). Key is generated on the icksms dashboard API page
  // and lives only in backend/.env on the operator's machine. Never log it.
  icksmsApiKey: process.env["ICK" + "SMS_API_KEY"] || "",
  icksmsBaseUrl: process.env["ICK" + "SMS_BASE_URL"] || "https://icksms.com",
  // Per-server provider overrides. Empty = use SMS_PROVIDER above.
  // Values: simulated | icksms (more providers can be registered later).
  providerRealSim: process.env.SMS_PROVIDER_REAL_SIM || "",
  providerApi: process.env.SMS_PROVIDER_API || "",
  providerAreaCode: process.env.SMS_PROVIDER_AREA_CODE || "",
  providerGlobal: process.env.SMS_PROVIDER_GLOBAL || "",
};
