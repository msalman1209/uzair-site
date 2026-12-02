import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./config";
import { initDb } from "./db";
import { ApiError } from "./utils";
import authRoutes from "./routes/auth";
import walletRoutes from "./routes/wallet";
import catalogRoutes from "./routes/catalog";
import numbersRoutes from "./routes/numbers";
import apiKeysRoutes from "./routes/apiKeys";
import referralsRoutes from "./routes/referrals";
import publicApiRoutes from "./routes/publicApi";
import providersRoutes from "./routes/providers";
import { providerStatusPerServer } from "./providers/registry";
import { requireAuth } from "./middleware/auth";

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) => {
      // Allow no-origin (curl / server-to-server) and the frontend origins.
      if (!origin || origin === config.frontendUrl || origin === "http://localhost:3000") return cb(null, true);
      return cb(new Error("Not allowed by CORS"));
    },
  }),
);
app.use(express.json({ limit: "100kb" }));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/catalog", catalogRoutes);
app.use("/api/numbers", requireAuth, numbersRoutes);
app.use("/api/api-keys", apiKeysRoutes);
app.use("/api/referrals", referralsRoutes);
app.use("/api/providers", requireAuth, providersRoutes);
app.use("/", publicApiRoutes); // /api/v1/* (API-key auth) and /a/:token

app.use((_req, res) => res.status(404).json({ error: "Not found" }));

// Single error handler: every error becomes { error: string }.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

initDb();

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`[backend] NEXTPVA backend listening on http://localhost:${config.port}`);
    console.log(`[backend] SMS provider (default): ${config.smsProvider}`);
    for (const s of providerStatusPerServer()) {
      console.log(`[backend]   server ${s.server}: ${s.provider}${s.configured ? "" : " (not configured — simulated fallback)"}`);
    }
    if (config.smsProvider !== "simulated" && !config.icksmsApiKey) {
      console.warn("[backend] WARNING: SMS_PROVIDER is set but ICKSMS_API_KEY is empty — real numbers will fall back to simulated until the key is set in backend/.env.");
    }
    console.log(`[backend] Database: ${config.databasePath}`);
  });
}

export default app;
