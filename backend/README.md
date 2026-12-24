# NEXTPVA Backend — Node.js + Express + TypeScript

Separate backend for the NEXTPVA demo clone. It is the source of truth for
accounts, wallet, numbers, API keys and referrals when it is running. The
Next.js frontend (`../`) talks to it via `lib/api.ts`; if the backend is
offline the frontend falls back to its local demo store.

**Demo nature — important:** SMS codes are simulated. Crypto top-ups use your
own configured receiving addresses and are credited only after you verify and
approve the payment. No real phone numbers, SMS provider, or payment processor
are connected. See "What is still simulated" below.

## Stack

- Node.js 24
- Express 4 + TypeScript, `bcryptjs` (password hashing), `jsonwebtoken` (JWT, 7 days),
  `cors`, `helmet`, `dotenv`
- MongoDB via Mongoose — users, wallet transactions, top-ups, activations and
  referrals live in MongoDB (see "Database" below). The old SQLite file DB is
  gone: no `node:sqlite`, no `.sqlite` file.

## Database — MongoDB

The backend needs a MongoDB to run. Pick one:

**Option A — local MongoDB** (best for a VPS / your own PC):
```bash
# install mongod (Ubuntu/Debian: https://www.mongodb.com/docs/manual/administration/install-on-linux/)
# or with Docker:
docker run -d --name mongo -p 27017:27017 mongo
# then in backend/.env:
MONGODB_URI=mongodb://127.0.0.1:27017/uzair-site
```

**Option B — MongoDB Atlas (free tier, no install):**
1. Create a free cluster at https://cloud.mongodb.com
2. Database Access → add a database user (username + password)
3. Network Access → Add IP Address → allow your IP (or `0.0.0.0/0` for testing)
4. Clusters → Connect → Drivers → copy the connection string into `backend/.env`:
   `MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority`

**Option C — no MongoDB installed (dev / tests only):**
```bash
npm run dev:mongo    # starts an in-memory MongoDB + the backend (tsx watch)
npm run smoke:mongo  # build + in-memory MongoDB + full 28-check smoke test
```
This downloads a `mongod` binary once (~70 MB, cached) and runs it locally.
Do not use it for production — the data disappears when the process stops.

> **Old SQLite data does NOT carry over.** MongoDB starts with an empty
> database. To copy the old `backend/data/app.sqlite` data once (users,
> transactions, activations, top-ups, referrals), run:
> `MONGODB_URI=<your uri> npm run migrate` (safe to re-run; already-migrated
> rows are skipped).

## How to run

```bash
cd backend
cp .env.example .env   # then edit JWT_SECRET + MONGODB_URI
npm install
npm run dev            # tsx watch — http://localhost:4000 (needs MongoDB, see above)
# or: npm run dev:mongo  (in-memory MongoDB, no install needed)
# or production:
npm run build
npm start              # node dist/index.js
```

Run the frontend alongside it (repo root):

```bash
cp .env.local.example .env.local   # NEXT_PUBLIC_API_URL=http://localhost:4000
npm install
npm run dev                        # http://localhost:3000
```

## Env vars (see `.env.example`)

| Var | Default | Notes |
| --- | --- | --- |
| `PORT` | `4000` | Backend port |
| `JWT_SECRET` | (dev fallback) | **Change in production** — long random secret |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/uzair-site` | MongoDB connection string (local mongod or Atlas) — see "Database" above |
| `FRONTEND_URL` | `http://localhost:3000` | Allowed CORS origin, referral links |
| `BACKEND_PUBLIC_URL` | `http://localhost:4000` | Base for per-number API links (`/a/<token>`) |
| `SMS_PROVIDER` | `simulated` | `simulated` = random 6-digit codes, no real SMS; `icksms` = real icksms.com numbers |
| `SMS_PROVIDER_API_KEY` | (empty) | Legacy key slot for a future generic provider |
| `ICKSMS_API_KEY` | (empty) | icksms customer-API key — generate it on the icksms dashboard API page; never share it |
| `ICKSMS_BASE_URL` | `https://icksms.com` | icksms API domain |
| `SMS_PROVIDER_REAL_SIM` | (empty = `SMS_PROVIDER`) | Provider for the Real Sim server: `simulated` \| `icksms` |
| `SMS_PROVIDER_API` | (empty = `SMS_PROVIDER`) | Provider for the API Server: `simulated` \| `icksms` |
| `SMS_PROVIDER_AREA_CODE` | (empty = `SMS_PROVIDER`) | Provider for the Area Code server: `simulated` \| `icksms` |
| `SMS_PROVIDER_GLOBAL` | (empty = `SMS_PROVIDER`) | Provider for the Global OTP server: `simulated` \| `icksms` |

## Endpoints

All responses are JSON. Errors are `{ "error": "..." }` with the HTTP status.

### Health

```
GET /api/health                                  -> { "status": "ok" }
```

### Auth (JWT Bearer)

```
POST /api/auth/register   { name, email, password, referralCode? }
                        -> 201 { token, user } — new accounts start at $0.00, own referral code
POST /api/auth/login      { email, password } -> { token, user }
GET  /api/auth/me         (Bearer)            -> { user }
POST /api/auth/forgot-password { email }      -> 200 always (demo — no email is sent)
PATCH /api/auth/me        (Bearer) { name?, email?, notifications? } -> { user }
POST /api/auth/change-password (Bearer) { currentPassword, newPassword } -> { message }
```

```bash
curl -X POST http://localhost:4000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Muhammad","email":"you@example.com","password":"secret123"}'
```

### Wallet (Bearer)

```
GET  /api/wallet                    -> { balance, transactions: [{ id, type, amount, desc, date }] }
GET  /api/wallet/methods            -> { methods: [{ id, label, address, note }] } (only methods with a configured address)
POST /api/wallet/topup              { amount, method: USDT_TRC20|BTC|ETH }
                                    -> 201 { id, amount, method, address, status: "pending" } (your own configured address)
POST /api/wallet/topup/:id/confirm  { txRef? } -> { id, status: "pending", ... } — user submits "I have paid"; NOTHING is credited
POST /api/wallet/topup/:id/approve  (X-Admin-Key) -> { id, status: "confirmed", amount, balance } — operator verified the payment
POST /api/wallet/topup/:id/reject   (X-Admin-Key) -> { id, status: "rejected", amount }
GET  /api/wallet/topups/pending     (X-Admin-Key) -> { pending: [{ id, amount, method, txRef, userEmail, ... }] }
GET  /api/wallet/topup/:id          -> top-up status
```

Set the receiving addresses in `backend/.env` (`WALLET_USDT_TRC20_ADDRESS`, optional
`WALLET_BTC_ADDRESS` / `WALLET_ETH_ADDRESS`) and the operator key (`ADMIN_API_KEY`).
A method with no address configured is not offered at all — no demo address is ever shown.

### Catalog

```
GET /api/catalog -> { servers, services, categories, countries, priceFormula }
# price = max(0.10, round2(service.base * server.priceMult * country.mult))
```

### Numbers (Bearer)

```
POST /api/numbers/buy  { service, countryCode, serverId } -> 201 { activation }
                    # price computed server-side; 402 if balance is too low
GET  /api/numbers      -> { activations } (newest first)
GET  /api/numbers/:id  -> { activation }
POST /api/numbers/:id/cancel       -> { activation, balance } (refundable + listening + no code only)
POST /api/numbers/:id/simulate-sms -> { activation } (demo: delivers a 6-digit code now)
# Auto-delivery: a listening activation older than 7s gets its code when read;
# listening activations expire 20 minutes after purchase.
```

### API keys (Bearer)

```
GET  /api/api-keys            -> { key, masked, prefix }
POST /api/api-keys/regenerate -> { key, masked, prefix } (old key stops working)
```

### Referrals (Bearer)

```
GET  /api/referrals        -> { code, link, commissionRate: 0.05, stats: { invited, earned }, invited: [] }
POST /api/referrals/apply  { code } -> { ok: true } (register time only; one code per account)
# When a referred user buys a number, 5% of the price is credited to the referrer.
```

### Public API (API-key auth: `X-API-Key` header or `?api_key=`)

```
GET /api/v1/numbers              -> { numbers: [{ id, service, number, status, code, ... }] }
GET /api/v1/numbers/:id/sms      -> { id, number, service, status, code }
GET /a/:token                    -> { number, service, status, code } (no auth; per-number shareable link)
```

```bash
curl "http://localhost:4000/api/v1/numbers" -H "X-API-Key: npk_yourkeyhere"
curl "http://localhost:4000/api/v1/numbers/<activation-id>/sms?api_key=npk_yourkeyhere"
```

### Providers

```
GET /api/providers/status (Bearer) -> {
  providers: [{ id: "simulated"|"icksms", name, real, configured }],
  servers: [{ server: "real-sim"|"api"|"area-code"|"global", provider, configured, real }],
  icksms: { configured }
}
# Signed-in user view: never includes the operator's provider balance or any API key.

GET /api/providers/admin (X-Admin-Key) -> {
  providers: [
    { id: "simulated", name, real: false, configured: true, connected: true,
      balance: null, balanceUnit: null, error: null, note },
    { id: "icksms", name, real: true, configured, connected,
      balance: <USDT|null>, balanceUnit: "USDT", error: <string|null>, baseUrl, note },
    { id: "apicc", name: "api.cc", real: true, configured: false, connected: false,
      balance: null, balanceUnit: null, error: null,
      note: "Not connected yet — API docs pending" }
  ],
  servers: [{ server, provider, configured, real }]
}
# Operator-only dashboard Providers section. Requires ADMIN_API_KEY; the
# icksms balance is fetched live only when ICKSMS_API_KEY is configured.
# api.cc is not connected yet. Never exposes any API key.
```

## Providers (icksms + multi-provider)

Number renting is provider-agnostic. `src/providers/` holds the system:

- `providers/types.ts` — the `NumberProvider` interface every provider
  implements (`getBalance`, `listServices`, `listCountries`, `rentNumber`,
  `getSms`, `cancelActivation`) plus the typed `ProviderError`.
- `providers/registry.ts` — the registry. `providerForServer(serverId)`
  picks the provider for each server from `SMS_PROVIDER_<SERVER>` env vars,
  falling back to the global `SMS_PROVIDER`.
- `providers/simulated.ts` — the demo provider (random codes, no real SMS).
- `providers/icksms.ts` — the icksms.com provider (regular customer API).

### icksms.com setup

This is the **regular customer API, not the reseller API** (the reseller API
is a separate product and will be added later as its own provider).

1. Log in at https://icksms.com, open the API docs page
   (https://icksms.com/app/apidoc), find the **"你的 API Key"** card and click
   **"Generate / Reset"** to create your key. (The key shows "Not generated
   yet" until then — no key exists on the account until you click it.)
2. In `backend/.env` on your own PC only, set:
   ```
   SMS_PROVIDER=icksms
   ICKSMS_API_KEY=<your key>     # never share it in chat, code, or GitHub — .env is gitignored
   ```
   To use icksms for only some servers instead, leave `SMS_PROVIDER=simulated`
   and set e.g. `SMS_PROVIDER_REAL_SIM=icksms`.
3. Restart the backend (`npm run dev`).
4. Check it without spending anything:
   ```bash
   npm run verify-provider   # read-only: balance + services. Never rents a number.
   ```
   Or, with the backend running and a logged-in JWT:
   ```bash
   curl http://localhost:4000/api/providers/status -H "Authorization: Bearer <token>"
   ```

### How a buy flows with a real provider

1. The user buys a number; the retail price is computed server-side from the
   catalog (unchanged) and the user's balance is checked first.
2. The backend rents the number from the provider for that server **before**
   charging the user — icksms only charges when a number is issued, and our
   user is only charged when we actually have a number for them.
3. The real number, the provider's activation id, its USDT cost
   (`provider_price`) and its rental expiry are stored on the activation row.
   What our user pays (retail price) and what the provider charged (USDT cost)
   are kept separate on purpose.
4. The SMS code is fetched by polling the provider (no simulated 7s timer for
   real numbers). The "Simulate incoming SMS" button on a real number polls
   the provider instead of inventing a code.
5. Cancelling: **icksms numbers cannot be cancelled or refunded** — icksms
   has no cancel endpoint (and number swapping via `POST /api/open/change` is
   closed, 403). The backend asks the provider first and refunds only on
   provider confirmation, so for icksms numbers a cancel attempt always fails
   with a clear "cannot be cancelled" message and no refund is given. See
   "No cancellation on icksms" below for the business decision this forces.

### Real icksms endpoints (from https://icksms.com/app/apidoc, 2026-12-05)

All amounts are USDT; auth is the `X-Api-Key` header; success is
`{"ok":true,...}`, failure is `{"detail":"reason"}` + HTTP status. Rate
limit 20 requests/second per IP (short bursts of 40, up to 20 concurrent
connections; 429 beyond). Charged only when numbers are issued; failed
requests are free; 402 when the provider balance is too low.

| What | Endpoint |
| --- | --- |
| Balance | `GET /api/open/stock` → `balance_usdt` (no dedicated balance endpoint) |
| Services | `GET /api/v1/projects/market` → `rows[]` with `price_tiers[]` (orders MUST use a tier `item_key`) |
| Countries | No endpoint — derived from the market rows |
| Buy | `POST /api/open/buy` (`item_key`, `quantity: 1`, `client_request_id` for idempotency, 180s replay window) |
| SMS code | `GET /api/open/code` (`number` OR `order_id`, `wait` 0–30) |
| Number details | `GET /api/open/numbers` (list; the order is picked out client-side) |
| Cancel | **Does not exist** — see below |
| Renew | `POST /api/open/renew` (8 USDT/number, +30 days) — exists, not wired yet |

How a buy picks its tier: the backend fetches the market, matches the row by
service name + country, and orders the **cheapest available price tier**
(a one-time OTP needs only the shortest rental; ties go to the longer
rental). The exact paths live in one map — `ENDPOINTS` at the top of
`src/providers/icksms.ts`. If a call fails, `npm run verify-provider`
reports it with a hint.

### No cancellation on icksms

icksms numbers are charged on order and cannot be cancelled, swapped, or
refunded through the API — there is no cancel endpoint and the swap endpoint
is closed. That means: a user who buys a real icksms number on a refundable
server (Global OTP / Area Code) and cancels before any code arrives will be
told the number cannot be cancelled, and will **not** be refunded. Muhammad
has to decide how to handle that — options: (a) disable the Cancel button for
real (non-simulated) numbers and say so on the number card, or (b) refund
from our own pocket when a user cancels (the provider keeps the USDT). The
code today does (a)'s safe half: it refuses the cancel and keeps the money;
the button copy is unchanged. Renew (`POST /api/open/renew`, 8 USDT/number,
+30 days) is also available for later if rentals need extending — the
`NumberProvider` interface has no renew method yet, so it is not wired.

### How to add another provider later

1. Write a class implementing `NumberProvider` in `src/providers/<name>.ts`.
2. Register it in the `factories` map in `src/providers/registry.ts`.
3. Add its env vars to `src/config.ts` and `.env.example`.
4. Point a server at it with `SMS_PROVIDER_<SERVER>=<name>`.
No changes to routes, the database, or the frontend are needed.

## Tests

```bash
npm run smoke   # backend must be running; full curl-style end-to-end run
# health -> register -> login -> me -> wallet -> catalog -> buy -> auto SMS (~8s)
# -> simulate-sms -> cancel/refund -> top-up create+submit+approve -> regenerate key
# -> public /api/v1 -> /a/:token -> referrals + 5% commission -> change-password

npm run test:provider    # mocked icksms provider tests — no real network, no key, no purchases
npm run test:serverless  # serves real HTTP through the Vercel handler (../api/index.ts) against in-memory MongoDB
npm run verify-provider  # read-only live check against icksms (needs the key in .env; never buys)
```

## Deploy on Vercel (serverless)

The backend is an Express app, and on Vercel it runs as **one serverless
function** — no separate server to host. `../api/index.ts` imports the app
from `src/index.ts` and exports it as the function handler; `../vercel.json`
rewrites every `/api/*` request to it. The frontend (Next.js, same Vercel
project) calls the backend same-origin, so no separate backend URL is needed.

- **Why it works serverlessly:** importing `src/index.ts` has no side
  effects (no DB connect, no `app.listen` — the standalone server only starts
  via `startServer()`). MongoDB connects lazily on the first request through
  the cached `connectDb()` in `src/db.ts` (warm invocations reuse the same
  connection; never a reconnect per request). There is no in-memory state
  that must survive between invocations: activations live in MongoDB, the
  simulated ~7s code delivery is time-based lazy evaluation on read
  (`services/activations.ts` — no timer), and nothing writes to the
  filesystem. CORS allows same-origin requests (Origin host matches the
  request Host), which is what the shared Vercel domain needs.
- **Vercel dashboard env vars** (Settings → Environment Variables):
  `MONGODB_URI` (Atlas connection string), `JWT_SECRET` (long random secret —
  required: without it each cold start invents a new secret and every user is
  logged out), `SMS_PROVIDER`, `ICKSMS_API_KEY`, `ICKSMS_BASE_URL`,
  `FRONTEND_URL` + `BACKEND_PUBLIC_URL` (both = the Vercel app URL). See the
  full table + Atlas Network Access note (`0.0.0.0/0`, since serverless IPs
  change) in the root `README.md` → "Deploy on Vercel".
- **Limits:** Hobby plan invocations are capped at 10s (icksms requests time
  out at 10s too); Pro raises it. First request after idle pays a cold start.
- **Local check:** `npm run test:serverless` (5 checks through the real
  handler) or `vercel dev` at the repo root (Vercel CLI, needs login).

## What is still simulated

- **SMS:** `src/providers/` — the `simulated` provider returns a random
  6-digit code and codes auto-arrive ~7s after purchase, exactly like the old
  frontend demo timer. The `icksms` provider (`src/providers/icksms.ts`) is
  wired in and multi-provider-ready, but it is **not live until the key is
  set**: set `SMS_PROVIDER=icksms` + `ICKSMS_API_KEY` in `backend/.env` (see
  "Providers" above) and confirm the endpoint paths in `ENDPOINTS` against
  the icksms API docs page — each path is still marked VERIFY. Until then,
  every server falls back to simulated with a console warning. The reseller
  API is not connected (separate provider, later).
- **Payments:** `src/services/payments.ts` — top-ups use the operator's own
  receiving addresses from env (`WALLET_USDT_TRC20_ADDRESS`, etc.) and are
  credited only after the operator verifies the payment and approves it
  (`POST /api/wallet/topup/:id/approve` with `X-Admin-Key`). The user's
  "I have paid" click only submits the payment for verification — it never
  credits anything on its own. There is no on-chain check or gateway; the
  operator's own check is the verification.
- **Email:** forgot-password always returns 200 and sends nothing; a real mail
  provider + reset tokens would be needed for actual password resets.
