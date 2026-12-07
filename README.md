# NEXTPVA — Demo Clone (uzair-site)

A demo web app inspired by nextpva.com: virtual numbers for instant OTP verification.
Original implementation — copy is paraphrased, not copied wholesale from the live site.

## What it does

- **Landing page (`/`)** — hero, demo phone mockup with a live SMS code, activity feed,
  the 4 servers (Real Sim, API Server, Area Code, Global OTP), 3-step how-it-works, FAQ.
- **Auth (`/login`, `/register`, `/forgot-password`)** — with the backend running,
  real accounts: bcrypt-hashed passwords, JWT sessions. New accounts start at $0.00 — top up to buy numbers.
  If the backend is offline, demo login (any email + password) is used instead.
- **Dashboard (`/dashboard`)** — dark sidebar + light content, mobile-collapsible.
  - **Overview** — balance, active numbers, codes received, total spent, recent transactions.
  - **Buy Number** — 4 server tabs, 48+ services with search + category filter,
    15 countries, price shown before you confirm. Buying deducts from the wallet
    and creates an activation.
  - **My Numbers** — activation cards with countdown, copy number/code/API link,
    simulated SMS code arriving ~7 seconds after purchase (or via
    "Simulate incoming SMS"), cancel & refund where the server rules allow it.
  - **Wallet** — top-up modal (USDT TRC20 / BTC / ETH
    with a fake deposit address; "I have paid" credits the balance in demo),
    transaction history. New accounts start at $0.00.
  - **API Access** — generate / show / copy / regenerate an API key, curl example,
    per-number API links.
  - **Referrals** — referral link, 5% commission, stats and invited-friends demo list.
  - **Settings** — profile, notification toggles, change password (demo).

All dashboard state lives in a React context (`lib/store.tsx`). When the Node.js
backend is running, the backend is the source of truth (accounts, wallet,
numbers, API keys, referrals are stored in MongoDB); if the backend is offline,
the store falls back to its local `localStorage` demo (`uzair-site-store-v1`).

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
  (402 on insufficient balance), simulated SMS codes that auto-arrive ~7s
  after purchase, cancel & refund where server rules allow, API keys +
  public API (`GET /api/v1/numbers`, `GET /api/v1/numbers/:id/sms`,
  per-number `/a/<token>` links), and 5% referral commission credited when a
  referred user buys.
- **Test it:** `cd backend && npm run smoke:mongo` (28 end-to-end checks against a
  fresh in-memory MongoDB — no MongoDB install needed), or `npm run smoke`
  against a running backend with MongoDB configured.

## Demo nature — important

**SMS codes are simulated demo data. No real phone numbers, SMS provider,
payment processor, or backend are connected.** Top-ups, codes, and refunds are
all local demo behaviour. Do not send real crypto to any address shown.

## How to run

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build (tsc + Next build)
npm start       # serve the production build
```

## Tech

Next.js 14 (App Router), TypeScript, Tailwind CSS 3, React 18, Inter font.
Backend: Node.js 24 + Express + TypeScript + MongoDB (Mongoose), bcrypt,
JWT. No external APIs.
