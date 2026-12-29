import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { config } from "./config";
import { connectDb } from "./db";
import { ApiError, maskMongoUri } from "./utils";
import authRoutes from "./routes/auth";
import walletRoutes from "./routes/wallet";
import catalogRoutes from "./routes/catalog";
import numbersRoutes from "./routes/numbers";
import apiKeysRoutes from "./routes/apiKeys";
import referralsRoutes from "./routes/referrals";
import publicApiRoutes from "./routes/publicApi";
import providersRoutes from "./routes/providers";
import notificationsRoutes from "./routes/notifications";
import siteConfigRoutes from "./routes/siteConfig";
import { providerStatusPerServer } from "./providers/registry";
import { requireAuth } from "./middleware/auth";
import { startTopupWatcher } from "./services/topupWatcher";
import { logWalletAddressWarnings } from "./services/payments";

// NOTE: importing this module has no side effects — it only builds the
// Express app. Nothing connects to MongoDB and nothing listens here, so a
// serverless handler (or a test) can import the app and call connectDb()
// itself. The standalone server is started by startServer() below, which
// only runs when this file is the entry point (node dist/index.js / tsx watch).
const app = express();
if (config.trustProxy) app.set("trust proxy", 1);

app.use(helmet());

// CORS (custom, replaces the `cors` package — it cannot see the request, so
// it cannot allow same-origin requests). Allowed origins:
//   - no Origin header (curl / server-to-server calls),
//   - the configured FRONTEND_URL and http://localhost:3000 (local dev),
//   - SAME-ORIGIN requests: the Origin host matches the request's Host
//     header. This is what makes the Vercel deployment work, where frontend
//     and backend share one domain that is not known ahead of time
//     (the Vercel app URL or a custom domain). The host comparison is
//     scheme-agnostic, so it works behind proxies that terminate TLS.
app.use((req, res, next) => {
  const origin = req.headers.origin as string | undefined;
  const host = req.headers.host;
  let sameOrigin = false;
  if (origin && host) {
    try {
      sameOrigin = new URL(origin).host === host;
    } catch {
      sameOrigin = false;
    }
  }
  const allowed =
    !origin || origin === config.frontendUrl || origin === "http://localhost:3000" || sameOrigin;
  if (origin && allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    if (origin && allowed) {
      res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,PUT,PATCH,POST,DELETE");
      const reqHeaders = req.headers["access-control-request-headers"];
      res.setHeader(
        "Access-Control-Allow-Headers",
        typeof reqHeaders === "string" && reqHeaders ? reqHeaders : "Content-Type, Authorization, X-Api-Key",
      );
      res.setHeader("Access-Control-Max-Age", "86400");
    }
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: "100kb" }));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/catalog", catalogRoutes);
app.use("/api/numbers", requireAuth, numbersRoutes);
app.use("/api/api-keys", apiKeysRoutes);
app.use("/api/referrals", referralsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/site-config", siteConfigRoutes);
// Provider routes apply their own auth per endpoint: JWT for /status,
// X-Admin-Key for the operator-only /admin view.
app.use("/api/providers", providersRoutes);
app.use("/", publicApiRoutes); // /api/v1/* (API-key auth) and /a/:token

app.use((_req, res) => res.status(404).json({ error: "Not found" }));

// Single error handler: every error becomes { error: string } (plus
// code/currentTotal for buy price-integrity rejections).
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    const body: Record<string, unknown> = { error: err.message };
    if (err.code !== undefined) body.code = err.code;
    if (err.currentTotal !== undefined) body.currentTotal = err.currentTotal;
    return res.status(err.status).json(body);
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

/** Standalone server entry point: connect to MongoDB, then listen. */
export async function startServer() {
  await connectDb();
  // Automatic top-up detection interval (standalone backend only;
  // serverless relies on opportunistic checks + the cron endpoint).
  logWalletAddressWarnings();
  startTopupWatcher();
  console.log(`[backend] Database: MongoDB ${maskMongoUri(config.mongodbUri)}`);
  app.listen(config.port, config.host, () => {
    console.log(`[backend] NEXTPVA backend listening on http://${config.host}:${config.port}`);
    console.log(
      `[backend] SMS provider (global): ${config.smsProviderExplicit ? config.smsProvider : "(not set — per-server defaults)"}`,
    );
    for (const s of providerStatusPerServer()) {
      console.log(`[backend]   server ${s.server}: ${s.provider}${s.configured ? "" : " (not configured — server unavailable)"}`);
    }
  });
  return app;
}

if (require.main === module) {
  startServer().catch((e) => {
    console.error("[backend] Failed to connect to MongoDB:", e instanceof Error ? e.message : e);
    console.error("[backend] Set MONGODB_URI in backend/.env (see .env.example) and make sure MongoDB is running.");
    process.exit(1);
  });
}

export default app;
