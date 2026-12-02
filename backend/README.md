# NEXTPVA Backend — Node.js + Express + TypeScript

Separate backend for the NEXTPVA demo clone. It is the source of truth for
accounts, wallet, numbers, API keys and referrals when it is running. The
Next.js frontend (`../`) talks to it via `lib/api.ts`; if the backend is
offline the frontend falls back to its local demo store.

**Demo nature — important:** SMS codes are simulated and crypto top-ups are
simulated. No real phone numbers, SMS provider, or payment processor are
connected. See "What is still simulated" below.

## Stack

- Node.js 24 (uses the built-in `node:sqlite` — `DatabaseSync`, no native DB driver)
- Express 4 + TypeScript, `bcryptjs` (password hashing), `jsonwebtoken` (JWT, 7 days),
  `cors`, `helmet`, `dotenv`
- SQLite file DB at `data/` (default `./data/app.sqlite`, gitignored)

## How to run

```bash
cd backend
cp .env.example .env   # then edit JWT_SECRET for anything beyond local dev
npm install
npm run dev            # tsx watch — http://localhost:4000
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
| `DATABASE_PATH` | `./data/app.sqlite` | SQLite file (gitignored) |
| `FRONTEND_URL` | `http://localhost:3000` | Allowed CORS origin, referral links |
| `BACKEND_PUBLIC_URL` | `http://localhost:4000` | Base for per-number API links (`/a/<token>`) |
| `SMS_PROVIDER` | `simulated` | `simulated` = random 6-digit codes, no real SMS |
| `SMS_PROVIDER_API_KEY` | (empty) | For a future real provider |

## Endpoints

All responses are JSON. Errors are `{ "error": "..." }` with the HTTP status.

### Health

```
GET /api/health                                  -> { "status": "ok" }
```

### Auth (JWT Bearer)

```
POST /api/auth/register   { name, email, password, referralCode? }
                        -> 201 { token, user } — $25.00 welcome credit, own referral code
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
POST /api/wallet/topup              { amount, method: USDT_TRC20|BTC|ETH }
                                    -> 201 { id, amount, method, address, status: "pending" } (demo address)
POST /api/wallet/topup/:id/confirm  -> { id, status: "confirmed", amount, balance } (demo: simulates payment arriving)
GET  /api/wallet/topup/:id          -> top-up status
```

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

## Tests

```bash
npm run smoke   # backend must be running; full curl-style end-to-end run
# health -> register -> login -> me -> wallet -> catalog -> buy -> auto SMS (~8s)
# -> simulate-sms -> cancel/refund -> top-up create+confirm -> regenerate key
# -> public /api/v1 -> /a/:token -> referrals + 5% commission -> change-password
```

## What is still simulated

- **SMS:** `src/services/smsProvider.ts` — `SimulatedSmsProvider` returns a random
  6-digit code. Codes also auto-arrive ~7s after purchase, exactly like the old
  frontend demo timer. A real provider needs: provider name + API key
  (`SMS_PROVIDER` / `SMS_PROVIDER_API_KEY`), a `rentNumber` implementation, and
  polling/webhook delivery instead of the 7s timer.
- **Payments:** `src/services/payments.ts` — top-ups show a fixed demo deposit
  address and the confirm step credits the wallet without any on-chain check.
  A real gateway needs: per-top-up address generation, and transaction
  verification (on-chain check or gateway webhook) in `verifyTopupPayment()`
  before crediting. Never trust the client's "I have paid" click alone.
- **Email:** forgot-password always returns 200 and sends nothing; a real mail
  provider + reset tokens would be needed for actual password resets.
