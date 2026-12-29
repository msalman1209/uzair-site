// PM2 process definitions for the VPS deployment (see DEPLOY-VPS.md).
//
// SHARED-VPS SAFETY: app names are unique (uzair-frontend / uzair-backend)
// and ports are dedicated (3100 / 4100, localhost only). Starting this file
// touches ONLY these two apps — other PM2 apps on the server are untouched.
// Never run `pm2 kill` / `pm2 delete all` on a shared server.
//
// Usage (from the repo root, after building frontend + backend):
//   pm2 start ecosystem.config.cjs
//   pm2 list            <- verify uzair-* online AND other apps still online
//   pm2 save            <- ONLY at the very end, after that verification
const path = require("path");
const root = __dirname;

module.exports = {
  apps: [
    {
      name: "uzair-frontend",
      cwd: root,
      // Run Next.js directly (no npm wrapper) so PM2 signals reach the server.
      script: path.join(root, "node_modules", "next", "dist", "bin", "next"),
      args: "start -p 3100 -H 127.0.0.1",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        // NOTE: NEXT_PUBLIC_API_URL is intentionally NOT set. The frontend
        // then calls same-origin relative /api/... and nginx routes those
        // to the backend — no domain is baked into the build, so changing
        // the domain later needs NO rebuild. (It is a build-time variable:
        // also make sure no .env.local with NEXT_PUBLIC_API_URL exists on
        // the VPS before `npm run build`.)
      },
      out_file: path.join(root, "logs", "frontend-out.log"),
      error_file: path.join(root, "logs", "frontend-error.log"),
      merge_logs: true,
      time: true,
    },
    {
      name: "uzair-backend",
      cwd: path.join(root, "backend"),
      script: path.join(root, "backend", "dist", "index.js"),
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      // Secrets/config live in backend/.env on the server only (never in
      // git, never in chat). The app also loads it via dotenv as a fallback.
      env_file: path.join(root, "backend", ".env"),
      env: {
        NODE_ENV: "production",
        PORT: 4100,
        // Localhost only: nginx is the only public entry point.
        HOST: "127.0.0.1",
        TRUST_PROXY: "1",
      },
      out_file: path.join(root, "logs", "backend-out.log"),
      error_file: path.join(root, "logs", "backend-error.log"),
      merge_logs: true,
      time: true,
    },
  ],
};
