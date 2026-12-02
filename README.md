# NEXTPVA — Demo Clone (uzair-site)

A demo web app inspired by nextpva.com: virtual numbers for instant OTP verification.
Original implementation — copy is paraphrased, not copied wholesale from the live site.

## What it does

- **Landing page (`/`)** — hero, demo phone mockup with a live SMS code, activity feed,
  the 4 servers (Real Sim, API Server, Area Code, Global OTP), 3-step how-it-works, FAQ.
- **Auth (`/login`, `/register`, `/forgot-password`)** — demo login: any email + password
  works, the user is stored in `localStorage`, and you are redirected to `/dashboard`.
- **Dashboard (`/dashboard`)** — dark sidebar + light content, mobile-collapsible.
  - **Overview** — balance, active numbers, codes received, total spent, recent transactions.
  - **Buy Number** — 4 server tabs, 48+ services with search + category filter,
    15 countries, price shown before you confirm. Buying deducts from the wallet
    and creates an activation.
  - **My Numbers** — activation cards with countdown, copy number/code/API link,
    simulated SMS code arriving ~7 seconds after purchase (or via
    "Simulate incoming SMS"), cancel & refund where the server rules allow it.
  - **Wallet** — $25.00 demo starting credit, top-up modal (USDT TRC20 / BTC / ETH
    with a fake deposit address; "I have paid" credits the balance in demo),
    transaction history.
  - **API Access** — generate / show / copy / regenerate an API key, curl example,
    per-number API links.
  - **Referrals** — referral link, 5% commission, stats and invited-friends demo list.
  - **Settings** — profile, notification toggles, change password (demo).

All dashboard state lives in a React context (`lib/store.tsx`) persisted to
`localStorage` under `uzair-site-store-v1`.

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
No database, no external APIs.
