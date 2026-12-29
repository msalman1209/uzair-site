# NEXTPVA — VPS par deploy karna (PM2 + nginx)

Ye guide site ko apne VPS par live karne ke liye hai (Vercel Pro nahi lena).
Frontend + backend dono aik hi domain par chalenge:

```
https://your-domain.com/        -> frontend (Next.js, port 3100, sirf localhost)
https://your-domain.com/api/    -> backend  (Express, port 4100, sirf localhost)
https://your-domain.com/a/...   -> backend  (per-number API links)
```

> ⚠️ **Shared VPS hai — ye usool har step par:**
> - Sirf **apni** cheezein add karo: PM2 apps `uzair-frontend` /
>   `uzair-backend`, ports **3100 / 4100**, nginx file
>   `/etc/nginx/sites-available/uzair`.
> - Kisi doosri site ki nginx file, PM2 app ya certbot config ko
>   **overwrite mat karo** (pehle aik dafa copy karne se SSL ur gaya tha).
> - Har step ke neeche "Blast radius" likha hai — kya asar par sakta hai.
> - `pm2 save` sab se **aakhir mein**, jab confirm ho jaye ke baaki apps
>   bhi chal rahi hain.

---

## 0. Pehle check (kuch change nahi hota)

```bash
node -v          # v20 ya us se naya chahiye
pm2 -v           # PM2 installed hai?
nginx -v
pm2 list         # abhi konsi apps chal rahi hain — note kar lo
ss -tlnp | grep -E ':(3100|4100)\b'   # ye ports khaali honay chahiyein (koi output nahi)
```

Agar 3100/4100 par pehle se kuch chal raha hai to ruk jao aur batao —
ports badal kar dein ge, kisi ki app band nahi karni.

*Blast radius: zero, sirf parhna hai.*

## 1. Code lao (testing branch)

```bash
cd /var/www            # ya jahan tumhari baaki sites hain
git clone -b testing https://github.com/msalman1209/uzair-site.git uzair-site
cd uzair-site
```

*Blast radius: sirf naya folder banta hai, baaki sites untouched.*

## 2. Env files banao (secrets sirf server par, chat mein kabhi nahi)

Backend:

```bash
cp deploy/backend.env.example backend/.env
nano backend/.env
```

Har `<...>` wali jagah khud bharo: `JWT_SECRET`, `ADMIN_API_KEY`,
`TWO_FACTOR_ENCRYPTION_KEY` (server par generate karo:
`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`),
Atlas `MONGODB_URI`, provider keys (`ICKSMS_API_KEY`, `APICC_API_KEY`),
client ka `WALLET_USDT_BEP20_ADDRESS`, aur `FRONTEND_URL` /
`BACKEND_PUBLIC_URL` mein apna asal domain.

Database: **MongoDB Atlas** recommended hai. Atlas → Network Access mein
sirf **VPS ka IP** allow karo (`0.0.0.0/0` nahi — VPS ka IP fixed hai).
Ya VPS par local mongod ho to `mongodb://127.0.0.1:27017/uzair-site`.

Frontend ke liye **koi env file nahi chahiye**: `NEXT_PUBLIC_API_URL` set
na honay par frontend khud same-domain `/api/...` call karta hai, is liye
domain build mein bake nahi hota — baad mein domain badlo to rebuild bhi
nahi chahiye. Bas ye confirm kar lo ke repo root mein `.env.local`
**na ho** (ho to hata do, warna purana localhost address build mein
ghus jayega), aur `NEXT_PUBLIC_DEMO_MODE` kabhi set mat karna live par.

*Blast radius: sirf is project ki files.*

## 3. Build karo

```bash
npm install
npm run build            # frontend (.next)
cd backend && npm install && npm run build && cd ..   # backend (dist)
```

*Blast radius: sirf is folder mein build files. Doosri sites par asar nahi
(haan, build ke waqt CPU thora use hoga).*

## 4. PM2 se start karo

```bash
pm2 start ecosystem.config.cjs
pm2 list
```

`pm2 list` mein `uzair-frontend` + `uzair-backend` **online** honay
chahiyein **aur baaki purani apps bhi waisi hi online** — ye confirm
kiye baghair aagay mat barho. Masla ho to logs dekho:

```bash
pm2 logs uzair-backend --lines 50
pm2 logs uzair-frontend --lines 50
curl -s http://127.0.0.1:4100/api/health    # {"status":"ok"} aana chahiye
curl -sI http://127.0.0.1:3100 | head -1    # HTTP/1.1 200
```

Abhi `pm2 save` **nahi** karna.

*Blast radius: sirf do nayi apps start hoti hain (localhost ports par,
bahir se nazar nahi aati). Doosri apps untouched.*

## 5. nginx mein apni site add karo (nayi file, purani files ko haath nahi)

Pehle backup, phir nayi file:

```bash
sudo cp -a /etc/nginx/sites-available /root/nginx-backup-$(date +%F)
sudo cp deploy/nginx-uzair.conf.example /etc/nginx/sites-available/uzair
sudo nano /etc/nginx/sites-available/uzair   # your-domain.com ki jagah asal domain
sudo ln -s /etc/nginx/sites-available/uzair /etc/nginx/sites-enabled/uzair
sudo nginx -t
```

`nginx -t` **successful** ho tabhi:

```bash
sudo systemctl reload nginx
```

`nginx -t` fail ho to reload bilkul mat karo — error parho, file theek
karo, phir test karo. Reload se baaki sites band nahi hoti.

Domain ka DNS pehle VPS IP par point karna chahiye (A record), warna
agla SSL step fail hoga.

*Blast radius: aik nayi server block add hoti hai. `nginx -t` pass honay
ke baad reload baaki sites ko drop nahi karta.*

## 6. SSL (certbot sirf is domain ke liye)

```bash
sudo certbot --nginx -d your-domain.com -d www.your-domain.com
sudo nginx -t && sudo systemctl reload nginx
```

Certbot sirf `uzair` wali server block edit karega. Doosri sites ke
certificates ko haath nahi lagega. Renewal certbot ka apna timer sambhalta
hai, kuch karne ki zaroorat nahi.

*Blast radius: sirf is domain ka certificate + is ki server block.*

## 7. Verify checklist (live honay ke baad)

- [ ] `https://your-domain.com` khulta hai, landing page sahi hai
- [ ] `https://your-domain.com/api/health` → `{"status":"ok"}`
- [ ] Register → login → **page refresh** → login yaad rehta hai
- [ ] Buy page par asal services/prices aate hain (provider keys theek hain)
- [ ] Wallet page par sirf USDT BEP20 dikhta hai, address sahi hai
- [ ] Chhoti top-up ($1) bhej kar dekho — payment confirm hotay hi
      balance khud credit ho jaye (VPS par watcher har 20 second check
      karta hai, cron ki zaroorat nahi)
- [ ] `pm2 list` mein baaki purani apps ab bhi online hain

Sab theek ho tab, aur sirf tab:

```bash
pm2 save
```

Is se reboot ke baad apps khud wapas aayengi. Agar PM2 ka startup service
pehle se set hai (doosri sites reboot par khud aati hain) to bas
`pm2 save` kaafi hai — `pm2 startup` dobara mat chalao.

*Blast radius: `pm2 save` current process list save karta hai — is liye
ye tabhi karo jab list mein saari apps (purani + nayi) online hon.*

## 8. Firewall

Sirf **80/443** public honay chahiyein. Ports 3100/4100 apps khud
`127.0.0.1` par bandhi hain, bahir se khulti hi nahi — phir bhi check
kar lo ke ufw/security-group mein 3100/4100 open na hon.

## 9. Update karna (naya code aaye to)

```bash
cd /var/www/uzair-site
git pull origin testing
npm install && npm run build
cd backend && npm install && npm run build && cd ..
pm2 reload ecosystem.config.cjs   # sirf uzair-* apps reload hoti hain
pm2 list                          # sab online confirm karo
```

*Blast radius: sirf uzair apps chand second restart hoti hain.*

## 10. Rollback / masla ho to

```bash
pm2 logs uzair-backend --lines 100     # pehle wajah dekho
git log --oneline -5                   # pichla commit dekho
git checkout <pichla-commit>           # phir step 9 wale build + reload
```

Site band karni paray to sirf apni apps:
`pm2 stop uzair-frontend uzair-backend` — doosri sites chalti rahengi.
**`pm2 kill` / `pm2 delete all` kabhi nahi** (shared server hai).

## 11. Backup

- Database Atlas par hai to Atlas ke apne backups on rakho
  (Atlas → Backup). Local mongod ho to waqtan fawaqtan:
  `mongodump --uri="mongodb://127.0.0.1:27017/uzair-site" --out=/root/backup-$(date +%F)`
- `backend/.env` ki aik copy apne paas mehfooz jagah rakho (chat mein
  nahi) — server ur jaye to secrets yahi se wapas milenge.

---

**Docker?** Nahi rakha — shared VPS par PM2 hi supported tareeqa hai
(baaki sites bhi waisay hi chal rahi hain, aik hi system asaan rehta hai).
