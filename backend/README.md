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
| `SMS_PROVIDER` | `simulated` | `simulated` = random 6-digit codes, no real SMS; `icksms` = real icksms.com numbers; `apicc` = real api.cc numbers |
| `SMS_PROVIDER_API_KEY` | (empty) | Legacy key slot for a future generic provider |
| `ICKSMS_API_KEY` | (empty) | icksms customer-API key — generate it on the icksms dashboard API page; never share it |
| `ICKSMS_BASE_URL` | `https://icksms.com` | icksms API domain |
| `APICC_API_KEY` | (empty) | api.cc API token — generate/view it at Personal Center → API Settings; never share it |
| `APICC_BASE_URL` | `https://api.cc` | api.cc API domain |
| `PRICE_MARKUP_PERCENT` | `20` | Customer markup over live provider cost (provider $1.00 → customer $1.20 at 20) |
| `APICC_CNY_USD_RATE` | `0.14` | Approximate CNY→USD rate for converting api.cc (yuan-implied) prices; keep current |
| `SMS_PROVIDER_REAL_SIM` | (empty = `SMS_PROVIDER`) | Provider for the Real Sim server: `simulated` \| `icksms` \| `apicc` |
| `SMS_PROVIDER_API` | (empty = `SMS_PROVIDER`) | Provider for the API Server: `simulated` \| `icksms` \| `apicc` |
| `SMS_PROVIDER_AREA_CODE` | (empty = `SMS_PROVIDER`) | Provider for the Area Code server: `simulated` \| `icksms` \| `apicc` |
| `SMS_PROVIDER_GLOBAL` | (empty = `SMS_PROVIDER`) | Provider for the Global OTP server: `simulated` \| `icksms` \| `apicc` |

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

Fully dynamic (Muhammad's instruction 2026-12-26: "static data remove kero
or sarea dynamic kero") — there are no static service/country/price lists.
Per server, services + countries + stock + prices come from that server's
provider (`listCatalogOffers()`), normalized server-side: icksms carrier
countries ("USA T-Mobile" -> US, "UK-3UK" -> GB) and Chinese names
(印度尼西亚 -> ID); api.cc Chinese categories (澳大利亚 -> AU, 印尼 -> ID,
英国 -> GB, 香港 -> HK, 加拿大 -> CA, 美国(实卡)/(虚拟卡) -> US) and app
names (`name_en` first, Chinese suffixes/notes stripped; support listings
excluded). Unknown provider services/countries still flow through under
their cleaned provider names — aliases are normalization, not an allow-list.
Only our 4 server product definitions are static (`src/servers.ts`).

```
GET /api/catalog -> { servers, catalog, priceFormula }
# catalog: { currency: "USD", servers: { <serverId>: {
#   available, source: "live"|"simulated"|"unavailable", stale, updatedAt,
#   serviceCount, countryCount, offerCount,
#   services: [{ id, name, countries, offerCount }],
#   countries: [{ code, name, offerCount }],
#   offers: [{ serviceId, serviceName, countryCode, countryName,
#              price, stock, validityLabel?, minDays?, maxDays? }] } } }
# Provider cost, currency, markup and provider item references
# (icksms item_key / api.cc app_id) are never included (operator-only);
# buys resolve the exact provider item server-side from
# serverId + serviceId + countryCode.
```

**Live pricing** (`src/services/pricing.ts`, Muhammad's decision 2026-12-26):
the customer price is the provider's live cost converted to USD plus
`PRICE_MARKUP_PERCENT` (default **20**), rounded to cents with a $0.10 minimum:

- icksms: `max($0.10, round2(cheapest in-stock tier USDT × 1.20))` (USDT = USD 1:1; tier fields are `price`/`available_count`)
- api.cc: `max($0.10, round2(cheapest in-stock app CNY × APICC_CNY_USD_RATE × 1.20))`

Provider catalogs are cached per provider for ~5 minutes with single-flight
de-duplication (api.cc `app/list` allows 24/60s per token; icksms 20/s), so
page loads never call a provider directly. The buy flow quotes from the
same cached offers and rents the exact provider item quoted, so the charged
price is the catalog price. Fallbacks are honest, never fake: simulated
provider synthesizes demo offers through the same interface; real provider
not configured → server unavailable (provider not called, no static
fallback); configured but fetch fails → last good cache (stale), or with no
cache the server is `available: false` and buys are blocked (503); no
in-stock offer for a combination → buy blocked (409).
`npm run verify-provider` prints a live dynamic-offer sample (provider cost
-> USD -> customer price) for each configured provider, plus a raw debug
sample when matching returns zero.

### Numbers (Bearer)

```
POST /api/numbers/buy  { serviceId, countryCode, serverId } -> 201 { activation }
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
  providers: [{ id: "simulated"|"icksms"|"apicc", name, real, configured }],
  servers: [{ server: "real-sim"|"api"|"area-code"|"global", provider, configured, real }],
  icksms: { configured },
  apicc: { configured }
}
# Signed-in user view: never includes the operator's provider balances or any API key.

GET /api/providers/admin (X-Admin-Key) -> {
  providers: [
    { id: "simulated", name, real: false, configured: true, connected: true,
      balance: null, balanceUnit: null, error: null, note },
    { id: "icksms", name, real: true, configured, connected,
      balance: <USDT|null>, balanceUnit: "USDT", error: <string|null>, baseUrl, note },
    { id: "apicc", name: "api.cc", real: true, configured, connected,
      balance: <number|null>, balanceUnit: "CNY", error: <string|null>, baseUrl, note }
  ],
  servers: [{ server, provider, configured, real }]
}
# Operator-only dashboard Providers section. Requires ADMIN_API_KEY; the
# icksms balance is fetched live only when ICKSMS_API_KEY is configured and
# the api.cc balance only when APICC_API_KEY is configured (plain number,
# yuan implied — see the currency caveat below). Never exposes any API key.
```

## Providers (icksms + api.cc + multi-provider)

Number renting is provider-agnostic. `src/providers/` holds the system:

- `providers/types.ts` — the `NumberProvider` interface every provider
  implements (`getBalance`, `listServices`, `listCountries`, `rentNumber`,
  `getSms`, `cancelActivation`) plus the typed `ProviderError`.
- `providers/registry.ts` — the registry. `providerForServer(serverId)`
  picks the provider for each server from `SMS_PROVIDER_<SERVER>` env vars,
  falling back to the global `SMS_PROVIDER`.
- `providers/simulated.ts` — the demo provider (random codes, no real SMS).
- `providers/icksms.ts` — the icksms.com provider (regular customer API).
- `providers/apicc.ts` — the api.cc provider (API v1).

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

1. The user buys a number; the customer price is quoted server-side from
   the same cached pricing source as the catalog (live provider cost +
   `PRICE_MARKUP_PERCENT` when the provider is configured; static catalog
   otherwise — see "Catalog" above) and the user's balance is checked
   first. If live prices are unavailable with no cache, the buy is blocked
   before any charge or provider rent.
2. The backend rents the number from the provider for that server **before**
   charging the user — providers only charge when a number is issued, and our
   user is only charged when we actually have a number for them.
3. The real number, the provider's activation id, its cost
   (`provider_price` — USDT for icksms, raw implied-CNY for api.cc) and its
   rental expiry are stored on the activation row. What our user pays
   (retail price) and what the provider charged are kept separate on purpose.
4. The SMS code is fetched by polling the provider (no simulated 7s timer for
   real numbers). The "Simulate incoming SMS" button on a real number polls
   the provider instead of inventing a code.
5. Cancelling: **real numbers cannot be cancelled or refunded** — neither
   icksms nor api.cc has a cancel endpoint (icksms number swapping via
   `POST /api/open/change` is also closed, 403). The backend asks the
   provider first and refunds only on provider confirmation, so for real
   numbers a cancel attempt always fails with a clear "cannot be cancelled"
   message and no refund is given. See "No cancellation on icksms" /
   "No cancellation on api.cc" below for the business decision this forces.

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

### api.cc setup

1. Log in at https://api.cc, open **Personal Center → API Settings** and
   generate/view your **API Token** (permanent until reset).
2. In `backend/.env` on your own PC only, set:
   ```
   SMS_PROVIDER=apicc
   APICC_API_KEY=<your api.cc API token>
   ```
   To use api.cc for only some servers instead, leave `SMS_PROVIDER=simulated`
   and set e.g. `SMS_PROVIDER_GLOBAL=apicc`.
3. Restart the backend (`npm run dev`).
4. Check it without spending anything:
   ```bash
   npm run verify-provider   # read-only: balance + services for both providers. Never rents a number.
   ```

### Real api.cc endpoints (from https://api.cc/user/account/apiDocs, API v1)

Auth is the `Authorization` header carrying the raw API token (Bearer also
works). Every response is an envelope `{code, msg, time, data}` — code 1 =
success, 0 = failure, 401 = invalid token, 429 = rate limited — and the
HTTP status is usually 200 even on errors, so the body code is always
checked. Rate limits: IP 120/60s, token 60/60s (exceeding = 10-minute ban),
buy/create 10/60s, app/list 24/60s, order/api 40/60s; the adapter keeps a
~150ms gap between calls and never bursts.

**Currency caveat:** price/money are plain numbers and the docs name no
currency code; the only currency mentioned is yuan in a fee example, so
amounts are implied CNY. Balances are shown raw (labelled CNY with this
caveat) and `provider_price` on an api.cc activation is the raw app price,
**not** USDT like icksms. Only the customer-price calculation converts CNY
to USD, using the operator-maintained `APICC_CNY_USD_RATE` setting
(default 0.14 — keep it current; there is no live FX lookup).

| What | Endpoint |
| --- | --- |
| Balance | `GET /api/v1/profile/info` → `data.money` (no balance-only endpoint) |
| Countries | `GET /api/v1/app/cate` → categories (e.g. id 2 = US, id 3 = Canada), mapped to ISO codes |
| Services | `POST /api/v1/app/list` (`cate_id`, `type: 1` = First-time Purchase Card) → apps with `price` + inventory `num` |
| Buy | `POST /api/v1/buy/create` (`num: 1`, `app_id`, `type: 1`); ~1-minute duplicate-submit protection, no charged-amount field (cost = app price) |
| SMS code | `GET /api/record?token=<per-number token>` → full SMS text in `data.code`; OTP extracted by regex. Uses the per-number token, not the account token |
| Number details | `POST /api/v1/order/api` (`ordernum`) → per-number records (status 0 = in use, 2 = expired) |
| Cancel | **Does not exist** — see below |
| Renew | `POST /api/v1/order/renewApiText` / `renewApis` (bulk, by months) — exists, not wired yet |

How a buy picks its app: the backend resolves the country to a category,
lists that category's apps, matches by service slug, and orders the
**cheapest in-stock app**. The activation stores `ordernum:token` as its
`provider_activation_id` (getSms needs the per-number token, order details
need the order number; the column is never exposed to users). The exact
paths live in one map — `ENDPOINTS` at the top of `src/providers/apicc.ts`.

### No cancellation on api.cc

api.cc numbers are charged on order and cannot be cancelled or refunded
through the API — there is no cancel/release endpoint. Same consequence as
icksms above: a cancel attempt on a real api.cc number always fails with a
clear "cannot be cancelled" message and no refund is given. Renew
(`POST /api/v1/order/renewApiText` / `renewApis`) is available for later if
rentals need extending — the `NumberProvider` interface has no renew method
yet, so it is not wired.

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

npm run test:provider    # mocked icksms + api.cc provider tests — no real network, no key, no purchases
npm run test:serverless  # serves real HTTP through the Vercel handler (../api/index.ts) against in-memory MongoDB
npm run verify-provider  # read-only live check against icksms + api.cc (needs keys in .env; never buys)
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
  `APICC_API_KEY`, `APICC_BASE_URL`, `PRICE_MARKUP_PERCENT`,
  `APICC_CNY_USD_RATE`,
  `FRONTEND_URL` + `BACKEND_PUBLIC_URL` (both = the Vercel app URL). See the
  full table + Atlas Network Access note (`0.0.0.0/0`, since serverless IPs
  change) in the root `README.md` → "Deploy on Vercel".
- **Limits:** Hobby plan invocations are capped at 10s (provider requests
  time out at 10s too); Pro raises it. First request after idle pays a cold start.
- **Local check:** `npm run test:serverless` (5 checks through the real
  handler) or `vercel dev` at the repo root (Vercel CLI, needs login).

## What is still simulated

- **SMS:** `src/providers/` — the `simulated` provider returns a random
  6-digit code and codes auto-arrive ~7s after purchase, exactly like the old
  frontend demo timer. The `icksms` (`src/providers/icksms.ts`) and `apicc`
  (`src/providers/apicc.ts`) providers are wired in against their real
  documented endpoints, but neither is **live until its key/token is set**:
  `SMS_PROVIDER=icksms` + `ICKSMS_API_KEY`, or `SMS_PROVIDER=apicc` +
  `APICC_API_KEY`, in `backend/.env` (see "Providers" above), then
  `npm run verify-provider`. Until then, every server falls back to
  simulated with a console warning. The icksms reseller API is not connected
  (separate provider, later).
- **Payments:** `src/services/payments.ts` — top-ups use the operator's own
  receiving addresses from env (`WALLET_USDT_TRC20_ADDRESS`, etc.) and are
  credited only after the operator verifies the payment and approves it
  (`POST /api/wallet/topup/:id/approve` with `X-Admin-Key`). The user's
  "I have paid" click only submits the payment for verification — it never
  credits anything on its own. There is no on-chain check or gateway; the
  operator's own check is the verification.
- **Email:** forgot-password always returns 200 and sends nothing; a real mail
  provider + reset tokens would be needed for actual password resets.
