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
| `SMS_PROVIDER` | (unset) | Explicit global provider for servers without an override: `simulated` = demo codes, no real SMS; `icksms`/`apicc` = real numbers. Unset = per-server defaults (ltr1/global `apicc`, ltr2/str1/str2 `icksms`) |
| `SMS_PROVIDER_API_KEY` | (empty) | Legacy key slot for a future generic provider |
| `ICKSMS_API_KEY` | (empty) | icksms customer-API key — generate it on the icksms dashboard API page; never share it |
| `ICKSMS_BASE_URL` | `https://icksms.com` | icksms API domain |
| `APICC_API_KEY` | (empty) | api.cc API token — generate/view it at Personal Center → API Settings; never share it |
| `APICC_BASE_URL` | `https://api.cc` | api.cc API domain |
| `PRICE_MARKUP_PERCENT` | `20` | Customer markup over live provider cost (provider $1.00 → customer $1.20 at 20) |
| `APICC_CNY_USD_RATE` | `0.14` | Env fallback CNY→USD rate for api.cc (yuan-implied) prices, used only before any live FX fetch succeeds |
| `APICC_FX_LIVE` | `1` (on) | Live CNY→USD FX: Frankfurter/ECB then open.er-api, ~4s timeout each, ~6h cache, stale-on-error. `0` forces the env rate only |
| `SMS_PROVIDER_LTR1` / `_LTR2` / `_STR1` / `_STR2` / `_GLOBAL` | (empty) | Provider per Phase 1 server: `simulated` \| `icksms` \| `apicc`. Resolution: new var → legacy var → explicit `SMS_PROVIDER` → server default |
| `SMS_PROVIDER_REAL_SIM` / `_API` / `_AREA_CODE` | (empty) | Legacy vars, still honoured: ltr2←REAL_SIM, ltr1←API, str1/str2←AREA_CODE |
| `WALLET_USDT_BEP20_ADDRESS` / `WALLET_USDT_TRC20_ADDRESS` | (empty) | Your own USDT receiving addresses — USDT only is offered (BEP20 primary; TRC20 only when set, format-checked). Other WALLET_* vars are unused |
| `ADMIN_API_KEY` | (empty) | Operator key for top-up approve/reject + pending queue + Providers admin. Until set, no top-up can be approved |
| `DASHBOARD_BANNER_TEXT` | (empty) | Dashboard banner via `GET /api/site-config`; empty = hidden |
| `SUPPORT_TELEGRAM_URL` | (empty) | Telegram support link via `GET /api/site-config`; empty = null |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` / `SMTP_SECURE` | (empty) / `587` | Password-reset email. Host+user+pass+from all required or forgot-password returns honest 503. `SMTP_SECURE=1` implicit TLS (465), `=0` STARTTLS mode, empty = implicit only on 465 |
| `TWO_FACTOR_ENCRYPTION_KEY` | (empty) | Encrypts 2FA secrets at rest (AES-256-GCM; 64-hex/base64-32/passphrase). Empty = derived from `JWT_SECRET` (rotating it breaks stored 2FA) |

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
POST /api/auth/login      { email, password, code? } -> { token, user }
                        2FA enabled + code missing/wrong -> 401 { error, code: "two_factor_required" }
GET  /api/auth/me         (Bearer)            -> { user }  (user includes notifications + twoFactorEnabled)
PATCH /api/auth/me        (Bearer) { name?, email?, notifications? } -> { user }
                        (notifications values must be booleans: email/sms/lowBalance)
POST /api/auth/change-password (Bearer) { currentPassword, newPassword }
                        -> { message, token } fresh token; other sessions invalidated
POST /api/auth/sign-out-everywhere (Bearer)   -> { message } (all tokens incl. current invalidated)
POST /api/auth/2fa/setup   (Bearer) { password } -> { secret, otpauthUrl } (secret shown once, pending)
POST /api/auth/2fa/verify  (Bearer) { code }     -> enables TOTP 2FA
POST /api/auth/2fa/disable (Bearer) { password, code } -> disables TOTP 2FA
POST /api/auth/delete-account (Bearer) { password, confirm: "DELETE" }
                        -> soft delete: email/name anonymised, API key revoked, tokens
                           invalidated, login/API refuse; activations/transactions are
                           retained for records but inaccessible
POST /api/auth/forgot-password { email }
                        -> SMTP unconfigured: 503 honest error (nothing sent);
                           configured: generic 200 + emailed reset link
                           (FRONTEND_URL/reset-password?token=..., hashed, single-use, 1h)
POST /api/auth/reset-password { token, newPassword } -> { message } (sessions invalidated)
```

```bash
curl -X POST http://localhost:4000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Muhammad","email":"you@example.com","password":"secret123"}'
```

### Wallet (Bearer)

```
GET  /api/wallet                    -> { balance,
                                         transactions: [{ id, type, amount, desc, detail, status: "completed", date }],
                                         topups: [{ id, amount, method, methodLabel, address, status, txRef, createdAt, confirmedAt }],
                                         history: [transactions + pending/rejected topups; confirmed topups once] }
GET  /api/wallet/methods            -> { methods: [USDT only: USDT_BEP20, + USDT_TRC20 when configured]
                                         each { id, label, asset, network, note, minAmount, eta,
                                                address|null, configured, available, unavailableReason|null } }
POST /api/wallet/topup              { amount, method }
                                    -> 201 { id, amount, method, methodLabel, address, status: "pending",
                                             exactAmount, autoDetect, expiresAt, note }
                                       (USDT only — other methods rejected; minimum $1)
POST /api/wallet/topup/:id/confirm  { txRef? } -> user submits "I have paid"; for auto-detect
                                       invoices this triggers an immediate chain check
POST /api/wallet/topup/:id/approve  (X-Admin-Key) -> { id, status: "confirmed", amount, balance } — operator verified the payment
POST /api/wallet/topup/:id/reject   (X-Admin-Key) -> { id, status: "rejected", amount }
GET  /api/wallet/topups/pending     (X-Admin-Key) -> manual queue: pending + detected + expired
GET|POST /api/wallet/check-payments  (Bearer CRON_SECRET or X-Admin-Key) -> force one auto-detection pass (Vercel Cron ping)
# Credit/reject also create a user notification (topup_approved / topup_rejected).
GET  /api/wallet/topup/:id          -> top-up status (also drives auto-detection)
```

Set the USDT receiving addresses in `backend/.env`
(`WALLET_USDT_BEP20_ADDRESS`, optionally `WALLET_USDT_TRC20_ADDRESS`) and the
operator key (`ADMIN_API_KEY`). Only USDT is offered; TRC20 appears only when
configured. Other `WALLET_*` vars are unused/ignored.

**Automatic detection (USDT BEP20 + TRC20):** the invoice shows a
unique exact amount (e.g. $10 → send 10.0037 USDT) to your own wallet; the
watcher (`src/services/topupWatcher.ts`) polls TronGrid (optional
`TRONGRID_API_KEY`) / public BSC RPC (`BSC_RPC_URL`, credit after
`BEP20_CONFIRMATIONS` blocks) and credits the requested USD amount once the
transfer confirms. Exact-amount + tx-hash uniqueness make double-credit
impossible; wrong amount, late payment (after `TOPUP_EXPIRY_MINUTES`,
default 120) or manual methods stay in the admin queue. The interval
watcher runs in the standalone backend; on Vercel serverless, wallet-page
polling triggers throttled checks and Vercel Cron (../vercel.json) calls
`GET /api/wallet/check-payments` every minute with
`Authorization: Bearer <CRON_SECRET>` (daily cron (Hobby-safe; per-minute needs Vercel Pro);
on Hobby use a daily schedule — see root README). `TOPUP_AUTO_DETECT=0`
disables auto-credit entirely.

### Catalog

Fully dynamic — there are no static service/country/price lists. Servers
(nextpva parity Phase 1) are scopes over provider offer **variants**
(duration tier / carrier / card type / physical vs virtual), retained in
full and deduped only when the exact variant repeats (cheapest wins):

- `all-in-one` — merged offers from the five servers below, badged by
  `serverId`/`serverName` on every offer; buys rent from the underlying server
- `ltr1` LTR 1 - LowRate Line — api.cc physical US + other api.cc countries as-is
- `ltr2` LTR 2 - Real SIM — icksms, all provider countries kept (US focus in UI)
- `str1` STR 1 - USA Carrier 1 — icksms USA T-Mobile rows
- `str2` STR 2 - USA Carrier 2 — icksms USA Verizon rows
- `global` Global OTP — api.cc virtual US + other api.cc countries

Legacy ids `real-sim`→ltr2, `api`→ltr1, `area-code`→str1 still resolve for
provider selection and buys; stored activations keep their old server id
and keep polling/cancelling via their stored provider.

Per server, services + countries + stock + prices come from that server's
provider (`listCatalogOffers()`), normalized server-side: icksms carrier
countries ("USA T-Mobile" -> US + carrier T-Mobile, "USA Verizon",
"UK-3UK" -> GB) and Chinese names (印度尼西亚 -> ID); api.cc Chinese
categories (澳大利亚 -> AU, 美国(实卡) physical / 美国(虚拟卡) virtual)
and app names (`name_en` first, Chinese suffixes/notes stripped; support
listings excluded). api.cc first-time (type 1) and renewal (type 3) cards
are both fetched as variants. Unknown provider services/countries still
flow through under their cleaned provider names. Only the server product
definitions are static (`src/servers.ts`); the US area-code dataset
(`src/data/usAreaCodes.ts`) is geographic reference only (city/state/ZIP
prefixes for the picker and state targeting — never stock).

```
GET /api/catalog -> { servers, catalog, priceFormula }
# servers: [{ id, name, tag, desc, validity, badge, refundable, features }]
#   refundable is honest: true only when that server's provider is the
#   simulated demo (real providers have no cancel/refund; no auto-refund).
# catalog: { currency: "USD", servers: { <serverId>: {
#   available, source: "live"|"simulated"|"unavailable", stale, updatedAt,
#   serviceCount, countryCount, offerCount,
#   services: [{ id, name, countries, offerCount, totalStock }],
#   countries: [{ code, name, offerCount }],
#   offers: [{ offerId, serverId, serverName, serviceId, serviceName,
#              countryCode, countryName, price, stock, validityLabel,
#              minDays, maxDays, carrierLabel,
#              numberType: "physical"|"virtual"|"unknown", operatorLabel,
#              cardType: "first-time"|"renewal"|null, durationLabel }],
#   capabilities: { quantityMax: 20, cardTypes, validityOptions:
#     [{ id, label, surchargePercent }], areaCodePicker, combo, orderTypes,
#     operatorPicker, countryPicker, durationPicker, targeting,
#     targetingSurcharges: { statePercent, areaCodesPercent } } } } }
# Provider cost/currency, markup, FX rate and provider item references
# (icksms item_key / api.cc app_id) are never included (operator-only);
# buys resolve the exact provider item server-side from offerId (or
# serverId + serviceId + countryCode + cardType).

GET /api/catalog/prefixes?serverId=&offerId=&serviceId=&countryCode=
  -> { supported, note, prefixes: [{ prefix, areaCode, city, state,
       zipPrefixes: [], stock }] }
# Provider prefix stock (icksms GET /api/v1/numbers/prefix-options?item_key=,
# api.cc POST /api/v1/buy/prefix {app_id,type,expiry}), enriched with
# city/state/ZIP-prefix reference data; unknown stays null/empty.
# supported=false + honest note when no offer/provider prefix support.
# Search/filtering is frontend-side.
```

**Live pricing** (`src/services/pricing.ts`): the customer price is the
provider's live cost converted to USD plus `PRICE_MARKUP_PERCENT`
(default **20**), rounded to cents with a $0.10 minimum:

- icksms: `max($0.10, round2(tier USDT × 1.20))` (USDT = USD 1:1)
- api.cc: `max($0.10, round2(app CNY × live FX × 1.20))`

**Live FX** (`src/services/fx.ts`): CNY→USD from
`https://api.frankfurter.app/latest?from=CNY&to=USD` (ECB), falling back
to `https://open.er-api.com/v6/latest/CNY` (`rates.USD`); ~4s timeout
each, no key, in-memory cache ~6h with single-flight, stale-on-error
(last good rate), final fallback `APICC_CNY_USD_RATE` (default 0.14).
`APICC_FX_LIVE=0` forces the env rate only. The rate is applied at
catalog/quote/buy time (never baked into the offer cache) and is
operator-only: regular users never see FX/cost; the admin Providers
endpoint and `verify-provider` print rate + source + fetched time.

**Surcharges** (shown = charged): validity 15-30 days **+10%** on LTR 1
(and All-in-One LTR 1 offers/combos; api.cc `expiry` bucket 3, random = 0);
STR state targeting **+20%** and custom area codes **+20%**, stacking.

Provider catalogs are cached per provider for ~5 minutes with single-flight
de-duplication (api.cc `app/list` allows 24/60s per token — both card
types are fetched, 2 calls per category; icksms 20/s), so page loads never
call a provider directly. Fallbacks are honest, never fake: simulated
provider synthesizes demo variants through the same interface; real
provider not configured → server unavailable (provider not called, no
static fallback); configured but fetch fails → last good cache (stale), or
with no cache the server is `available: false` and buys are blocked (503);
no in-stock offer → buy blocked (409).
`npm run verify-provider` prints config, the FX rate/source/fetched time,
and a live dynamic-offer sample for each configured provider.

### Numbers (Bearer)

```
POST /api/numbers/buy  { serverId, offerId?, serviceId?, service?,
                         countryCode?, quantity?, cardType?, validity?,
                         areaCodes?, state?, comboServiceIds?, orderType?,
                         serviceIds?, specificNumber?, expectedTotal? }
  -> 201 { activations, activation, requestedQuantity, fulfilledQuantity,
           chargedTotal, unitPrice, partialFailure }
# Shown = charged (surcharges included). Quantity 1..20 uses the provider
# quantity call where supported (icksms quantity+prefixes+min_quantity=1;
# api.cc num+prefix/type/expiry), loop fallback otherwise; only fulfilled
# numbers are charged, partialFailure is honest, zero fulfilled = error
# with no charge. 402 if balance cannot cover the quoted total.
# Combo (all-in-one/ltr1 only): api.cc multi-project app_ids, exactly 1
# number, quote = sum of provider costs marked up once (+ validity).
# Multiple (str2 only): one number per serviceIds entry; quantity is PER
# SERVICE and services x quantity is capped at 20. unitPrice is the exact
# unit for single/combo, the average per number for multiple.
# Specific: orderType "specific" / specificNumber is never rented or
# charged (400) — exact availability cannot be guaranteed.
# expectedTotal: if the computed total differs by >$0.005 (e.g. FX moved),
# 409 { error, code: "price_changed", currentTotal } before renting.
# validity: "random" | "15-30" (also ">15"); cardType: "first-time" |
# "renewal". areaCodes: ["262", ...] (provider prefixes also accepted);
# state: "WI" or "Wisconsin" (resolved to its area codes; unresolvable
# state = honest 400 before charge).
POST /api/numbers/check-specific { serverId, phone, offerId?, serviceId?,
                                   countryCode? }
  -> { canGuarantee: false, exactAvailable: null, areaCode,
       prefixStock, message }
GET  /api/numbers      -> { activations } (newest first)
GET  /api/numbers/:id  -> { activation }
POST /api/numbers/:id/cancel       -> { activation, balance } (refundable + listening + no code only;
                                      real-provider activations are non-refundable)
POST /api/numbers/:id/simulate-sms -> { activation } (demo code now; real: poll provider)
POST /api/numbers/transfer         { activationId? | phoneNumber?, email }
POST /api/numbers/:id/transfer     { email }
  -> { activation: { id, number, recipientEmail, status }, transferred: { ...same }, message }
# Transfer an own waiting/received, not-expired number to another existing
# account (not self; ambiguous phone match -> 409). Atomic; the per-number
# API token/link rotate (sender's old /a/<token> stops working); provider
# polling continues under the recipient. Both users get a $0 "transfer"
# audit transaction + notification. Activations include refunded: boolean.
# Expiry: expires_at is the provider rental end time when future (days for
# long-term rentals) and polling continues until then; 20-minute fallback
# for simulated / no-end-time rentals. Simulated codes auto-deliver after 7s.
```

### API keys (Bearer)

```
GET  /api/api-keys            -> { key|null, masked|null, prefix|null, hasKey }
POST /api/api-keys/generate   -> creates a key if none (returns existing otherwise)
POST /api/api-keys/regenerate -> { key, masked, prefix, hasKey: true } (old key stops working)
POST /api/api-keys/revoke     -> { key: null, masked: null, prefix: null, hasKey: false }
# New users start with NO key (api_key null) until they generate one.
```

### Referrals (Bearer)

```
GET  /api/referrals        -> { code, link, commissionRate: 0.05, stats: { invited, earned },
                                invited: [{ name, date, earned }],
                                history: [{ friend, purchase, earned, date }] }  (per-purchase records)
POST /api/referrals/apply  { code } -> { ok: true } (register time only; one code per account)
# When a referred user buys a number, 5% of the price is credited to the
# referrer, a per-purchase history record is stored, and the referrer gets
# a referral_earned notification.
```

### Notifications + site config

```
GET  /api/notifications           (Bearer) -> { notifications: [{ id, type, title, body, href, read, createdAt }], unreadCount }
POST /api/notifications/:id/read  (Bearer) -> { ok, id, read: true, unreadCount }
POST /api/notifications/read-all  (Bearer) -> { ok, unreadCount: 0 }
# Created on code received (respecting notifications.sms, deduped per
# activation), top-up approved/rejected, referral earned, transfer sent/received.
GET  /api/site-config             (public) -> { bannerText, supportTelegramUrl|null }
# From DASHBOARD_BANNER_TEXT (empty = banner hidden) / SUPPORT_TELEGRAM_URL.
```

### Public API (API-key auth: `X-API-Key` header or `?api_key=`)

```
GET /api/v1/balance              -> { balance, currency: "USD" }
GET /api/v1/servers              -> { servers: [defs + available, serviceCount, countryCount] }
GET /api/v1/services?server=ltr1 -> { server, serverName, available, services, offers }
                                    (customer prices only — no provider cost/markup/FX/item refs;
                                     server defaults to all-in-one)
POST /api/v1/orders              -> 201 { order, orders, chargedTotal, ... } (same body as /api/numbers/buy)
GET /api/v1/orders/:id           -> { order: { ...activation, status: waiting|received|expired|cancelled, rawStatus } }
POST /api/v1/orders/:id/cancel   -> { order, balance } (same honest cancel/refund logic)
GET /api/v1/numbers              -> { numbers: [{ id, service, number, status, code, refunded, ... }] }
GET /api/v1/numbers/:id/sms      -> { id, number, service, status, rawStatus, code }
# Rate limit: 60 requests/minute per API key -> 429 with Retry-After and
# X-RateLimit-Limit/Remaining/Reset headers on every /api/v1 response.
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
  servers: [{ server: "ltr1"|"ltr2"|"str1"|"str2"|"global", provider, configured, real }],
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
  servers: [{ server, provider, configured, real }],
  pricing: { markupPercent, apiccCnyUsdRate: <current rate>,
             apiccFx: { rate, source: "frankfurter"|"open-er-api"|"env"|"stale",
                        fetchedAt, liveEnabled } }
}
# Operator-only dashboard Providers section. Requires ADMIN_API_KEY; the
# icksms balance is fetched live only when ICKSMS_API_KEY is configured and
# the api.cc balance only when APICC_API_KEY is configured (plain number,
# yuan implied — see the currency caveat below). Never exposes any API key.
```

## Providers (icksms + api.cc + multi-provider)

Number renting is provider-agnostic. `src/providers/` holds the system:

- `providers/types.ts` — the `NumberProvider` interface every provider
  implements (`getBalance`, `listServices`, `listCountries`,
  `listCatalogOffers`, `rentNumber`, optional `rentNumbers` quantity/combo
  and `listPrefixes`, `getSms`, `cancelActivation`) plus `ProviderError`.
- `providers/registry.ts` — the registry. `providerForServer(serverId)`
  resolves new env var → legacy var → explicit `SMS_PROVIDER` → server
  default (ltr1/global apicc, ltr2/str1/str2 icksms); legacy server ids
  canonicalize first.
- `services/pricing.ts` — scopes, variants, capabilities, quotes,
  surcharges, prefixes, specific-number check. `services/buy.ts` — buy
  validation/quote/rent/partial orchestration. `services/fx.ts` — live
  CNY→USD FX. `data/usAreaCodes.ts` — area-code geographic reference.
- `providers/simulated.ts` — the demo provider (demo variants for every
  server scope, random codes, no real SMS).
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
   ICKSMS_API_KEY=<your key>     # never share it in chat, code, or GitHub — .env is gitignored
   ```
   Leave `SMS_PROVIDER` blank for live defaults (ltr2/str1/str2 = icksms),
   or set per-server overrides e.g. `SMS_PROVIDER_LTR2=icksms`. An explicit
   `SMS_PROVIDER=simulated` keeps every non-overridden server in demo mode.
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

1. The user buys; the customer price is quoted server-side from the same
   cached offers as the catalog (live provider cost + markup + surcharges;
   api.cc converted at the current live FX rate), `expectedTotal` is
   checked when sent, and the user's balance is checked first. If live
   prices are unavailable with no cache, the buy is blocked before any
   charge or provider rent.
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
   icksms nor api.cc has a cancel endpoint, and no auto-refund is
   implemented. New real activations are stored non-refundable and the
   catalog says so; simulated demo activations are refundable. See
   "No cancellation on icksms" / "No cancellation on api.cc" below.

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
| Buy | `POST /api/open/buy` (`item_key`, `quantity`, `prefixes: ["1262"]`, `min_quantity: 1` for partial fulfilment, `client_request_id` idempotency, 180s replay window) |
| Prefix options | `GET /api/v1/numbers/prefix-options?item_key=` → prefix stock (parsed loosely) |
| SMS code | `GET /api/open/code` (`number` OR `order_id`, `wait` 0–30) |
| Number details | `GET /api/open/numbers` (list; the order is picked out client-side) |
| Cancel | **Does not exist** — see below |
| Renew | `POST /api/open/renew` (8 USDT/number, +30 days) — exists, not wired yet |

Catalog variants: every duration tier of every row is retained with its
carrier (from the country label) and duration label; LTR 2 keeps all
countries, STR 1/STR 2 scope USA T-Mobile/Verizon. A buy with an
`offerId` rents that exact tier; without one, the cheapest matching
variant is quoted. The exact paths live in one map — `ENDPOINTS` at the
top of `src/providers/icksms.ts`.

### No cancellation on icksms

icksms numbers are charged on order and cannot be cancelled, swapped, or
refunded through the API — there is no cancel endpoint and the swap endpoint
is closed. Real activations are therefore sold as non-refundable
(`refundable: false` in catalog + activation); no auto-refund is
implemented, so refunding a no-code number would mean eating the provider
cost — Muhammad's decision, not implemented. Renew (`POST /api/open/renew`, 8 USDT/number,
+30 days) is also available for later if rentals need extending — the
`NumberProvider` interface has no renew method yet, so it is not wired.

### api.cc setup

1. Log in at https://api.cc, open **Personal Center → API Settings** and
   generate/view your **API Token** (permanent until reset).
2. In `backend/.env` on your own PC only, set:
   ```
   APICC_API_KEY=<your api.cc API token>
   ```
   Leave `SMS_PROVIDER` blank for live defaults (ltr1/global = api.cc), or
   set per-server overrides e.g. `SMS_PROVIDER_LTR1=apicc`. An explicit
   `SMS_PROVIDER=simulated` keeps every non-overridden server in demo mode.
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
to USD, using the live FX rate (Frankfurter/ECB → open.er-api, ~6h cache,
stale-on-error; `APICC_CNY_USD_RATE` env fallback, `APICC_FX_LIVE=0` for
env-only — see "Live FX" above).

| What | Endpoint |
| --- | --- |
| Balance | `GET /api/v1/profile/info` → `data.money` (no balance-only endpoint) |
| Countries | `GET /api/v1/app/cate` → categories (e.g. id 2 = US, id 3 = Canada), mapped to ISO codes |
| Services | `POST /api/v1/app/list` (`cate_id`, `type: 1` first-time / `type: 3` renewal — both fetched) → apps with `price` + inventory `num` |
| Buy | `POST /api/v1/buy/create` (`num`, `app_id` or combo `app_ids`, `type` 1/3, `prefix` comma string, `expiry` 0 random / 3 = 15-30 days); ~1-minute duplicate-submit protection, no charged-amount field (cost = app price) |
| Prefix options | `POST /api/v1/buy/prefix` (`app_id`, `type`, `expiry`) → prefix stock (parsed loosely) |
| SMS code | `GET /api/record?token=<per-number token>` → full SMS text in `data.code`; OTP extracted by regex. Uses the per-number token, not the account token |
| Number details | `POST /api/v1/order/api` (`ordernum`) → per-number records (status 0 = in use, 2 = expired) |
| Cancel | **Does not exist** — see below |
| Renew | `POST /api/v1/order/renewApiText` / `renewApis` (bulk, by months) — exists, not wired yet |

Catalog variants: both card types of every category are retained with
physical/virtual type and operator label from the category; LTR 1 scopes
physical US + other countries, Global virtual US + other countries. A buy
with an `offerId` rents that exact app/card type; combo sends
multi-project `app_ids` for one number. The activation stores `ordernum:token` as its
`provider_activation_id` (getSms needs the per-number token, order details
need the order number; the column is never exposed to users). The exact
paths live in one map — `ENDPOINTS` at the top of `src/providers/apicc.ts`.

### No cancellation on api.cc

api.cc numbers are charged on order and cannot be cancelled or refunded
through the API — there is no cancel/release endpoint, and no auto-refund
is implemented. Real activations are sold as non-refundable. Renew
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

npm run test:provider    # mocked provider + pricing + Phase 1 + Phase 2 tests — no real network, no key, no purchases
npm run test:phase2      # Phase 2 only: wallet methods/history, transfer, API keys + public API + rate limit,
                         # referrals, notifications, 2FA, sessions, delete, forgot/reset (fake SMTP) — in-memory Mongo
npm run test:serverless  # serves real HTTP through the Vercel handler (../api/index.ts) against in-memory MongoDB
npm run verify-provider  # read-only live check against icksms + api.cc (needs keys in .env; never buys)
```

## Deploy on Vercel (serverless)

The backend is an Express app, and on Vercel it runs as **one serverless
function** — no separate server to host. `../api/index.ts` imports the app
from `src/index.ts` and exports it as the function handler; `../vercel.json`
rewrites every `/api/*` request (and per-number `/a/<token>` links) to it,
sets `maxDuration` 60, and registers the daily check-payments cron (Hobby-safe). The frontend (Next.js, same Vercel
project) calls the backend same-origin, so no separate backend URL is needed.

- **Why it works serverlessly:** importing `src/index.ts` has no side
  effects (no DB connect, no `app.listen` — the standalone server only starts
  via `startServer()`). MongoDB connects lazily on the first request through
  the cached `connectDb()` in `src/db.ts` (warm invocations reuse the same
  connection; never a reconnect per request). There is no in-memory state
  that must survive between invocations: activations live in MongoDB, the
  simulated ~7s code delivery is time-based lazy evaluation on read
  (`services/activations.ts` — no timer), and nothing writes to the
  filesystem. (The public-API rate-limit buckets are in-memory per
  instance, so the 60/min/key limit is approximate across serverless
  instances.) Catalog/FX caches are in-memory per instance (a cold start
  simply refetches). CORS allows same-origin requests (Origin host matches the
  request Host), which is what the shared Vercel domain needs.
- **Vercel dashboard env vars** (Settings → Environment Variables):
  `MONGODB_URI` (Atlas connection string), `JWT_SECRET` (long random secret —
  required: without it each cold start invents a new secret and every user is
  logged out), `SMS_PROVIDER` (only if explicitly forcing one provider),
  `SMS_PROVIDER_LTR1/LTR2/STR1/STR2/GLOBAL` (optional overrides),
  `ICKSMS_API_KEY`, `ICKSMS_BASE_URL`,
  `APICC_API_KEY`, `APICC_BASE_URL`, `PRICE_MARKUP_PERCENT`,
  `APICC_CNY_USD_RATE`, `APICC_FX_LIVE`,
  `WALLET_USDT_BEP20_ADDRESS` (+ optional `WALLET_USDT_TRC20_ADDRESS`),
  `ADMIN_API_KEY`, `CRON_SECRET` (Vercel Cron auth),
  `DASHBOARD_BANNER_TEXT`, `SUPPORT_TELEGRAM_URL`, `SMTP_HOST/PORT/USER/PASS/FROM/SECURE`
  (password-reset email), `TWO_FACTOR_ENCRYPTION_KEY`,
  `FRONTEND_URL` + `BACKEND_PUBLIC_URL` (both = the Vercel app URL). See the
  full table + Atlas Network Access note (`0.0.0.0/0`, since serverless IPs
  change) in the root `README.md` → "Deploy on Vercel".
- **Limits:** `maxDuration` is set to 60s in `../vercel.json` (plan caps
  still apply; provider requests time out at 10s). Daily Vercel Cron (Hobby-safe; per-minute needs Pro)
  needs the Pro plan — on Hobby the `* * * * *` schedule fails deployment,
  so change it to a daily schedule there (auto-credit still works via
  wallet-page polling). First request after idle pays a cold start.
- **Local check:** `npm run test:serverless` (11 checks through the real
  handler) or `vercel dev` at the repo root (Vercel CLI, needs login).

## What is still simulated

- **SMS:** `src/providers/` — the `simulated` provider returns a random
  6-digit code and codes auto-arrive ~7s after purchase, exactly like the old
  frontend demo timer. The `icksms` (`src/providers/icksms.ts`) and `apicc`
  (`src/providers/apicc.ts`) providers are wired in against their real
  documented endpoints, but neither is **live until its key/token is set**:
  `ICKSMS_API_KEY` for ltr2/str1/str2, `APICC_API_KEY` for ltr1/global,
  `APICC_API_KEY`, in `backend/.env` (see "Providers" above; leave
  `SMS_PROVIDER` blank for the live per-server defaults), then
  `npm run verify-provider`. A real provider without its key makes its
  servers honestly unavailable — never a silent simulated fallback. The
  icksms reseller API is not connected (separate provider, later).
- **Payments:** `src/services/payments.ts` + `src/services/topupWatcher.ts`
  — USDT-only top-ups (BEP20 primary, TRC20 when configured) to the
  operator's own addresses from env, with automatic on-chain detection
  (unique exact amount; TronGrid/BSC RPC) crediting on confirmation.
  Wrong-amount/late/manual payments go to the operator queue
  (`POST /api/wallet/topup/:id/approve` with `X-Admin-Key`). No gateway.
- **Email:** forgot-password sends a real reset email only when SMTP is
  configured (`SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM/SMTP_SECURE`
  in `backend/.env`; minimal built-in SMTP client with STARTTLS/implicit TLS +
  AUTH LOGIN). Unconfigured -> honest 503, nothing sent, no fake success.
  Reset tokens are hashed at rest, single-use, 1-hour expiry.
- **2FA:** TOTP secrets are encrypted at rest (AES-256-GCM). Key from
  `TWO_FACTOR_ENCRYPTION_KEY` when set, otherwise derived from `JWT_SECRET`
  (rotating that source breaks stored 2FA secrets — set the dedicated key
  in production).
- **Card payments:** listed in wallet methods but unavailable — no payment
  gateway is connected, and card top-ups are rejected honestly.
