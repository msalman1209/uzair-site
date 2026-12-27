# NEXTPVA (uzair-site)

A web app inspired by nextpva.com: virtual numbers for instant OTP verification.
Original implementation — copy is paraphrased, not copied wholesale from the live site.

## What it does

- **Landing page (`/`)** — hero, example phone mockup, live catalog highlights,
  the five servers (LTR 1 - LowRate Line, LTR 2 - Real SIM, STR 1 - USA Carrier 1,
  STR 2 - USA Carrier 2, Global OTP) plus the combined All in One view, each card
  with live service/country counts and from-price, 3-step how-it-works, FAQ.
  No automatic-refund promise anywhere: cancellation is subject to provider/server rules.
- **Auth (`/login`, `/register`, `/forgot-password`)** — with the backend running,
  real accounts: bcrypt-hashed passwords, JWT sessions. New accounts start at $0.00 — top up to buy numbers.
  If the backend is offline, login is impossible and the site shows a
  "Server unavailable" notice with a Retry button — there is no silent demo
  fallback (see "Offline behaviour" below).
- **Dashboard (`/dashboard`)** — dark sidebar + light content, mobile-collapsible.
  - **Overview (Dashboard)** — balance, active numbers, codes received, total spent,
    recent transactions, quick-buy cards for all six server views.
  - **Buy Numbers** (`/dashboard/buy?server=<id>`) — sidebar sections OVERVIEW /
    SERVERS (All in One + the five servers) / ACCOUNT (My Numbers, Wallet, History,
    API Access, Refer & Earn, Support placeholder, Profile) plus the admin Providers
    section. Left buy panel + right live Your Numbers panel (received/waiting counts,
    Refresh, search, copy actions); bookmark/favourite services persist per user email.
    Services, countries, stock and prices are fully dynamic from `GET /api/catalog`
    (offers carry `offerId/serverId/carrierLabel/numberType/operatorLabel/cardType/
    durationLabel`, plus per-server `capabilities`); no static catalog lists.
    Per server: All in One combined offers with server badges, Single (carrier chips,
    card type, validity 15–30 days +10%, area-code picker from
    `GET /api/catalog/prefixes`, quantity 1–20) and Combo (LTR 1 physical bundle,
    quantity fixed at 1); LTR 1 grid + sticky order bar, validity >15 days +10%,
    optional area-code picker; LTR 2 service cards + duration tiers; STR 1 state
    (+20%) and custom area codes (+20%, additive — +40% combined); STR 2 Single / Multiple
    (quantity per service, 20 total cap) / Specific (check via
    `POST /api/numbers/check-specific` — an exact number can never be guaranteed,
    only area-code stock is shown, and exact-number buying stays disabled);
    Global OTP service-first, then real countries with dial codes and an operator
    picker. Buying sends `expectedTotal` (the UI-computed total); if the backend
    replies `409 price_changed` with `currentTotal`, the UI shows
    "Price changed to $X — review and buy again", refreshes the catalog and never
    silently retries or charges. After buying you stay on the page and the numbers
    appear in Your Numbers; partial fulfilment is reported as such.
  - **My Numbers** — activation cards with expiry label/progress over the real
    `createdAt → expiresAt` window (days for rentals, 20 minutes for simulated
    numbers), copy number/code/API link,
    simulated SMS code arriving ~7 seconds after purchase (or via
    "Simulate incoming SMS"), cancel & refund where the server rules allow it.
  - **Wallet** — top-up modal (USDT TRC20 / BTC / ETH
    to your own configured receiving address; "I have paid" only submits the
    payment for verification — the balance is credited after you approve it),
    transaction history. New accounts start at $0.00.
  - **API Access** — generate / show / copy / regenerate an API key, curl example,
    per-number API links.
  - **History** — simple wallet transaction history (type/detail/amount/date).
  - **Refer & Earn** — referral link, 5% commission, stats and invited-friends list.
  - **Profile** (`/dashboard/settings`) — profile, notification toggles, change password.
  - **Support** — honest placeholder ("Telegram — coming soon") until a real link exists.

All dashboard state lives in a React context (`lib/store.tsx`). When the Node.js
backend is running, the backend is the source of truth (accounts, wallet,
numbers, API keys, referrals are stored in MongoDB).

## Offline behaviour — no silent demo fallback

If the backend health check fails, the site enters an honest **offline** state:
a persistent "Server unavailable — please try again in a few minutes." banner
with a **Retry** button (re-runs the health check and recovers when the backend
is back), no fake user/balance/numbers, and login/register/buy/top-up cannot
succeed. Any stale demo state in `localStorage` (`uzair-site-store-v1`) is
cleared, so an old fake session can never reappear as a logged-in user.

A localStorage demo mode exists **only** behind the explicit build-time flag
`NEXT_PUBLIC_DEMO_MODE=1` (UI preview without a backend). Even then, a
persistent "Demo mode — fake data, not real accounts" banner is shown on every
page. Default (flag unset or `0`) = no demo, ever. Never set this flag on a
live/production deployment.

## Pricing — live provider prices + markup

Customer prices are calculated server-side (`backend/src/services/pricing.ts`)
and served by `GET /api/catalog`; the buy page renders them and the buy flow
charges from the same cached source.

- When a server's provider is real and configured (icksms / api.cc key set),
  the price is the provider's live cost converted to USD **plus
  `PRICE_MARKUP_PERCENT`** (default **20** — provider $1.00 → customer $1.20),
  rounded to cents with a $0.10 minimum. icksms prices are USDT (treated as
  USD 1:1); api.cc prices are yuan-implied and converted with
  `APICC_CNY_USD_RATE` (default 0.14, keep it current yourself).
- **api.cc CNY→USD conversion:** with `APICC_FX_LIVE` enabled (backend env),
  the backend fetches a live CNY→USD rate (Frankfurter/ECB, then Open ER API)
  and falls back to the last good rate, then to `APICC_CNY_USD_RATE`. With live
  FX off, `APICC_CNY_USD_RATE` (default `0.14`) is used directly — keep it
  current yourself. The rate, source and last-fetched time are shown only on
  the admin Providers page; customers only ever see final USD prices.
- Provider prices are cached server-side for ~5 minutes (single-flight), so
  page loads never call a provider directly.
- If a configured provider's prices cannot be fetched, the last good cache
  is served; with no cache, that server shows "Temporarily unavailable" and
  buys are blocked — a guessed/below-cost price is never sold.
- While no provider key is configured for a real provider, that server is
  honestly unavailable — there are no static fallback prices. The simulated
  provider synthesizes demo offers through the same interface (explicit
  simulated/demo config only). Provider cost and the markup are never shown to
  customers; `npm run verify-provider` (in `backend/`) prints a live price
  sample with provider cost → USD → customer price for the operator.

## Backend (Node.js)

A separate Express + TypeScript backend lives in `backend/` — see
[`backend/README.md`](backend/README.md) for the full endpoint list.

- **Stack:** Node.js 24, Express, TypeScript, MongoDB (Mongoose), bcrypt password
  hashing, JWT auth (7 days). The backend needs MongoDB: local `mongod`, a free
  MongoDB Atlas cluster (`MONGODB_URI` in `backend/.env`), or `npm run dev:mongo`
  for an in-memory MongoDB (dev/tests only). Old SQLite data does NOT carry over
  (see `backend/README.md` → Database; `npm run migrate` copies it once).
- **Run both servers:**
  ```bash
  cd backend && npm install && npm run dev   # http://localhost:4000
  # in another terminal, repo root:
  cp .env.local.example .env.local           # NEXT_PUBLIC_API_URL=http://localhost:4000
  npm install && npm run dev                 # http://localhost:3000
  ```
- **What it does:** register/login with hashed passwords (new accounts start at $0.00),
  wallet + simulated crypto top-ups, server-side pricing and buying
  (402 on insufficient balance; 409 `price_changed` when `expectedTotal` no
  longer matches the current quote), simulated SMS codes that auto-arrive ~7s
  after purchase, cancel & refund only where server rules allow (no automatic
  refund is promised), number transfer between accounts, in-app
  notifications, API keys (new users start with none — generate/revoke on
  the API Access page) + public API (`/api/v1/balance`, `/servers`,
  `/services`, `/orders`, `/numbers`, 60 req/min per key; customer prices
  only, never provider cost), per-number `/a/<token>` links, TOTP 2FA,
  sign-out-everywhere, soft account deletion, SMTP password reset (honest
  503 until SMTP env is set), and 5% referral commission with per-purchase
  history credited when a referred user buys. Wallet lists all 8 top-up
  methods (USDT TRC20/BEP20, USDC BEP20, BTC, ETH, LTC, SOL, Card); crypto
  is available only when its `WALLET_*_ADDRESS` env is set, and Card stays
  unavailable (not set up yet — no gateway).
- **Providers section (`/dashboard/providers`)** — admin-only sidebar page
  guarded by `ADMIN_API_KEY` (kept only in browser session storage). It shows
  Simulated, icksms (live USDT balance only when `ICKSMS_API_KEY` is configured)
  and api.cc (live balance only when `APICC_API_KEY` is configured; amounts are
  plain numbers, yuan implied — the api.cc docs name no currency code), plus
  which provider serves each server (All in One + the five), plus admin-only
  pricing/FX: markup %, the current CNY→USD rate, its source
  (Frankfurter/ECB live, Open ER API live, env fallback, or stale last-good),
  last-fetched time and whether live FX is on. Regular users never see the rate.
  No API key is ever shown.
- **Test it:** `cd backend && npm run smoke:mongo` (35 end-to-end checks against a
  fresh in-memory MongoDB — no MongoDB install needed), or `npm run smoke`
  against a running backend with MongoDB configured.

## Demo nature — important

**SMS codes are simulated demo data until a real provider key is set.** The
icksms and api.cc providers are wired in against their real documented
endpoints, but neither is live until its key/token is configured
(`ICKSMS_API_KEY` / `APICC_API_KEY` in `backend/.env`, see
`backend/README.md` → "Providers"). Top-ups use your own configured receiving
addresses and are credited only after you verify and approve the payment —
never send crypto to an address until you have set your own in `backend/.env`.

## How to run

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build (tsc + Next build)
npm start       # serve the production build
```

## Deploy on Vercel (frontend + backend, one project)

The backend is an Express app served as a Vercel serverless function, so the
whole site deploys as **one Vercel project** — no separate backend server.

- **Entry point:** `api/index.ts` imports the Express app (`backend/src/index`)
  and exports it as the function handler. `vercel.json` rewrites every
  `/api/*` request to that function; everything else is served by Next.js.
  MongoDB connects lazily per invocation via the cached `connectDb()` in
  `backend/src/db.ts` (first request connects, later requests reuse it).
- **Deploy steps:**
  1. Push the repo to GitHub, then in Vercel: **Add New → Project → Import**
     this repo. Framework preset: **Next.js**. Root Directory: the repo root
     (default — do not change it). Deploy.
  2. In the Vercel dashboard (**Settings → Environment Variables**), set:
     | Var | Value |
     | --- | --- |
     | `MONGODB_URI` | Your MongoDB Atlas connection string, e.g. `mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority` |
     | `JWT_SECRET` | A long random secret — generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. **Required on Vercel**: without it every cold start invents a new secret and all users get logged out. |
     | `SMS_PROVIDER` | `simulated` (default), `icksms` or `apicc` |
     | `ICKSMS_API_KEY` | Only if `SMS_PROVIDER=icksms` — generate it on the icksms API docs page (https://icksms.com/app/apidoc, "你的 API Key" card → Generate/Reset) |
     | `ICKSMS_BASE_URL` | `https://icksms.com` (default) |
     | `APICC_API_KEY` | Only if `SMS_PROVIDER=apicc` — generate/view the API Token at api.cc → Personal Center → API Settings |
     | `APICC_BASE_URL` | `https://api.cc` (default) |
     | `PRICE_MARKUP_PERCENT` | Customer markup over live provider cost (default `20`) |
     | `APICC_CNY_USD_RATE` | Fallback CNY→USD rate for api.cc prices (default `0.14`; keep current) |
     | `APICC_FX_LIVE` | Enable live CNY→USD fetching (Frankfurter/ECB → Open ER API → stale last-good → `APICC_CNY_USD_RATE` fallback) |
     | `WALLET_USDT_TRC20_ADDRESS` (+ `WALLET_USDT_BEP20_ADDRESS`, `WALLET_USDC_BEP20_ADDRESS`, `WALLET_BTC_ADDRESS`, `WALLET_ETH_ADDRESS`, `WALLET_LTC_ADDRESS`, `WALLET_SOL_ADDRESS`) | Your own crypto receiving addresses; a method is available only when its address is set (Card is not set up yet) |
     | `ADMIN_API_KEY` | Operator key for approving/rejecting top-ups after you verify payment |
     | `TOPUP_AUTO_DETECT` | Automatic top-up detection for USDT TRC20 + USDT/USDC BEP20 (unique exact amount + blockchain polling, credited on confirmation; default on, `0` = manual only). Optional: `TOPUP_EXPIRY_MINUTES` (120), `TOPUP_POLL_SECONDS` (20), `TRONGRID_API_KEY`, `BSC_RPC_URL`, `BEP20_CONFIRMATIONS` (15). On Vercel, cron-ping `POST /api/wallet/check-payments` (X-Admin-Key) every minute |
     | `DASHBOARD_BANNER_TEXT` | Dashboard banner text (empty/unset = hidden) |
     | `SUPPORT_TELEGRAM_URL` | Telegram support link (unset = none shown) |
     | `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` / `SMTP_SECURE` | Password-reset email; all of host/user/pass/from required, otherwise forgot-password honestly returns 503 |
     | `TWO_FACTOR_ENCRYPTION_KEY` | Encrypts 2FA secrets at rest; unset = derived from `JWT_SECRET` (set it in production and keep it stable) |
     | `FRONTEND_URL` | Your Vercel app URL, e.g. `https://uzair-site.vercel.app` (CORS allow-list; same-origin requests work without it) |
     | `BACKEND_PUBLIC_URL` | Same as `FRONTEND_URL` — used for per-number API links (`/a/<token>`) |
     Do **not** set `NEXT_PUBLIC_API_URL` on Vercel: the frontend defaults to
     same-origin `/api` when it is unset, so the browser calls the function on
     the same domain. (Local dev still uses `.env.local` with
     `NEXT_PUBLIC_API_URL=http://localhost:4000`.)
  3. **Atlas Network Access:** Vercel functions run from changing IPs, so in
     Atlas → Network Access, allow `0.0.0.0/0` (all IPs). Restricting to one
     IP will not work for serverless. (For local dev you can allow just your
     own IP instead.)
  4. Redeploy after changing env vars, then check
     `https://<your-app>.vercel.app/api/health` → `{"status":"ok"}`.
- **Limits to know:** on the Vercel Hobby plan a function invocation is
  capped at 10 seconds — a slow provider call (providers have a 10s request
  timeout) can hit that; the Pro plan raises it. Cold starts add ~1s on the
  first request after idle. Data lives in MongoDB, so nothing is lost between
  invocations; the simulated ~7s SMS delivery is time-based (evaluated when
  the number is read), not a timer, so it works serverlessly.
- **Test the function locally (no Vercel account needed):**
  `cd backend && npm run test:serverless` — serves real HTTP through
  `api/index.ts` against an in-memory MongoDB (5 checks). Or install the
  Vercel CLI (`npm i -g vercel`), run `vercel dev` at the repo root, and open
  http://localhost:3000 (needs `vercel login` + a linked project, and
  `MONGODB_URI` reachable from your machine).

## Tech

Next.js 14 (App Router), TypeScript, Tailwind CSS 3, React 18, Inter font.
Backend: Node.js 24 + Express + TypeScript + MongoDB (Mongoose), bcrypt,
JWT. No external APIs.
