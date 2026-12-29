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
  - **Wallet** — USDT-only top-up (BEP20, + TRC20 when configured) to your
    own receiving address, auto-detected on-chain and credited on
    confirmation (unique exact amount; wrong/late payments go to the manual
    admin queue),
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
  history credited when a referred user buys. Wallet top-ups are USDT only
  (BEP20 primary; TRC20 shown only when its address is set), auto-detected
  on-chain and credited on confirmation.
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

## Deploy on VPS (PM2 + nginx) — launch ka tareeqa

Poori step-by-step guide: [DEPLOY-VPS.md](DEPLOY-VPS.md) — shared-VPS-safe
(unique PM2 names `uzair-frontend`/`uzair-backend`, ports 3100/4100
localhost-only, apni alag nginx file). Vercel Hobby sirf test ke liye hai
(non-commercial terms), launch VPS par hoga.

## Deploy on Vercel (frontend + backend, one project)

Poori site **aik hi Vercel project** mein deploy hoti hai — alag backend
server nahi chahiye. Next.js frontend aur Express backend dono same domain
par chalte hain: `api/index.ts` backend ko serverless function banata hai,
`vercel.json` har `/api/*` (aur per-number link `/a/*`) request usi function
par bhejta hai, baaki sab Next.js serve karta hai. MongoDB lazily connect
hota hai aur connection warm invocations mein reuse hota hai.

### Steps (exact)

1. Repo GitHub par push karo, phir Vercel mein **Add New → Project →
   Import** ye repo select karo. Framework preset: **Next.js**. Root
   Directory: repo root (default, change mat karo). **Deploy** dabao —
   pehli deploy env vars ke baghair fail/incomplete ho sakti hai, koi baat
   nahi, agla step karke redeploy karna hai.
2. **Settings → Environment Variables** mein neeche wala block paste karo
   (Vercel ka env editor multi-line paste support karta hai), har
   `PASTE_...` wali jagah apni asal value likho, phir **Save**:

   ```env
   JWT_SECRET=PASTE_LONG_RANDOM_SECRET
   MONGODB_URI=mongodb+srv://PASTE_USER:PASTE_PASSWORD@PASTE_CLUSTER/uzair-site?retryWrites=true&w=majority
   ADMIN_API_KEY=PASTE_LONG_RANDOM_SECRET
   CRON_SECRET=PASTE_LONG_RANDOM_SECRET
   SMS_PROVIDER=
   SMS_PROVIDER_LTR1=apicc
   SMS_PROVIDER_LTR2=icksms
   SMS_PROVIDER_STR1=icksms
   SMS_PROVIDER_STR2=icksms
   SMS_PROVIDER_GLOBAL=apicc
   ICKSMS_API_KEY=PASTE_YOUR_ICKSMS_KEY
   ICKSMS_BASE_URL=https://icksms.com
   APICC_API_KEY=PASTE_YOUR_APICC_TOKEN
   APICC_BASE_URL=https://api.cc
   PRICE_MARKUP_PERCENT=20
   APICC_CNY_USD_RATE=0.14
   APICC_FX_LIVE=1
   WALLET_USDT_BEP20_ADDRESS=PASTE_YOUR_BEP20_USDT_ADDRESS
   WALLET_USDT_TRC20_ADDRESS=
   FRONTEND_URL=https://PASTE-YOUR-APP.vercel.app
   BACKEND_PUBLIC_URL=https://PASTE-YOUR-APP.vercel.app
   ```

   - Secrets generate karne ke liye:
     `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
     — `JWT_SECRET`, `ADMIN_API_KEY`, `CRON_SECRET` teeno ke liye alag
     value. `JWT_SECRET` **lazmi** hai: na ho to har cold start par naya
     secret banta hai aur sab users logout ho jate hain.
   - `SMS_PROVIDER=` khaali rakho (per-server lines upar di hain).
     `WALLET_USDT_TRC20_ADDRESS` sirf tab bharo jab Tron address ho —
     khaali ho to sirf BEP20 offer hota hai.
   - `NEXT_PUBLIC_API_URL` Vercel par **mat** set karo: frontend khud
     same-origin `/api` use karta hai.
   - Optional (jab chahiye hon tab add karo): `TWO_FACTOR_ENCRYPTION_KEY`
     (production mein set karna behtar hai, stable rakho),
     `DASHBOARD_BANNER_TEXT`, `SUPPORT_TELEGRAM_URL`,
     `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM/SMTP_SECURE`
     (password-reset email; na hon to forgot-password honestly 503 deta
     hai), `TOPUP_AUTO_DETECT=1`, `TOPUP_EXPIRY_MINUTES=120`,
     `TRONGRID_API_KEY`, `BSC_RPC_URL`, `BEP20_CONFIRMATIONS=15`.
3. **Atlas Network Access:** MongoDB Atlas → Network Access → **Add IP
   Address → Allow Access from Anywhere (`0.0.0.0/0`)**. Vercel functions
   ke IPs badalte rehte hain, aik IP allow karne se kaam nahi chalega.
4. Vercel mein **Deployments → Redeploy** karo (env vars sirf nayi deploy
   par lagte hain).
5. **Verify karo:**
   - `https://<your-app>.vercel.app/api/health` → `{"status":"ok"}`
   - Site kholo, naya account **register + login** karo, page refresh
     karke dekho session rehta hai.
   - Buy page par services/prices nazar aani chahiyein (provider keys
     sahi hon to live catalog).
   - Wallet mein chhota top-up bana kar dekho unique amount + address
     aata hai.
6. **Custom domain (optional):** Vercel → Settings → Domains mein domain
   add karo, DNS records wahan diye gaye mutabiq lagao, phir
   `FRONTEND_URL` + `BACKEND_PUBLIC_URL` naye domain par update karke
   redeploy karo.

### Auto top-up cron + plan limits (imaandaar baat)

- `vercel.json` mein cron job **daily** (`"0 0 * * *"`, Hobby-safe) hai jo
  `GET /api/wallet/check-payments` call karta hai (`CRON_SECRET` se
  protected). Auto-credit phir bhi foran hota hai kyunke wallet page khula
  honay par site khud payment check karti rehti hai; cron sirf us user ke
  liye hai jo page band karke chala gaya ho.
- **Per-minute cron sirf Vercel Pro par chalta hai.** Hobby plan par cron
  sirf din mein aik dafa allowed hai. Pro par upgrade karo to schedule
  `"* * * * *"` kar dena.
- Function `maxDuration` 60s set hai (`vercel.json`); plan ki apni cap
  is se kam ho to wahi lagegi. Provider calls ka apna 10s timeout hai,
  catalog/FX cache per-instance memory mein hai — cold start par pehli
  request ~1s zyada le sakti hai aur catalog dobara fetch hota hai, ye
  normal hai. Data MongoDB mein hai, invocations ke darmiyan kuch lost
  nahi hota.

### Local test (Vercel account ke baghair)

`cd backend && npm run test:serverless` — `api/index.ts` handler ke
through asal HTTP requests in-memory MongoDB par (11 checks: health,
register/login, catalog, cron auth, `/a/<token>`). Ya Vercel CLI se
`vercel dev` repo root par (login + linked project chahiye).

## Tech

Next.js 14 (App Router), TypeScript, Tailwind CSS 3, React 18, Inter font.
Backend: Node.js 24 + Express + TypeScript + MongoDB (Mongoose), bcrypt,
JWT. No external APIs.
