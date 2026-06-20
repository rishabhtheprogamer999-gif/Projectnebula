# Project Nebula - Whitelist Backend

A tiny Express server that stores whitelist/credit data in a JSON file. No database setup needed.

## Run locally

```
cd backend
npm install
npm start
```

Server runs on `http://localhost:3000`.

## Deploy to Render (free)

1. Push this `backend` folder to a GitHub repo.
2. Go to https://render.com → New → Web Service → connect your repo.
3. Set:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. Click Deploy. Render gives you a URL like `https://project-nebula.onrender.com`.

⚠️ **Important:** Render's free tier has an *ephemeral* filesystem — `data/db.json` gets wiped on every redeploy or restart. This is fine for testing, but for anything real you'll eventually want a real database (ask me when you're ready, it's a small change).

## Deploy to Railway (free)

1. Push to GitHub.
2. https://railway.app → New Project → Deploy from GitHub repo.
3. Railway auto-detects Node and runs `npm start`.
4. Under Settings → add a **Volume** mounted at `/app/data` so `db.json` actually persists between restarts (Railway's free tier supports this, Render's doesn't).

## Connect your frontend and Roblox script

Once deployed, copy your URL (e.g. `https://project-nebula.onrender.com`) and paste it into:
- `script.js` → `BACKEND_URL` at the top
- `ProjectNebula.lua` → `CONFIG.BACKEND_URL`

## API Endpoints

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/user/:hwid` | Get or create a user |
| GET | `/api/packages` | List whitelist packages + prices |
| POST | `/api/earn` | Earn credits `{ hwid, task }` |
| POST | `/api/gift` | Gift credits `{ fromHwid, toToken, amount }` |
| POST | `/api/redeem` | Redeem whitelist `{ hwid, packageId }` |
| GET | `/api/check-whitelist/:hwid` | Used by the Roblox script to verify access |

## Notes

- Credit costs and durations are defined **server-side** in `server.js` (`PACKAGES`), not trusted from the client.
- The Discord task currently just trusts the client says they joined — there's no real verification. If people start abusing it, the upgrade path is Discord OAuth (happy to add later).
- Linkvertise is the same deal — right now `earnCredits()` on the frontend just calls `/api/earn` directly. To make it actually require completing an ad, you'll want Linkvertise's callback/postback API so *their* server tells *your* server it happened, rather than trusting the browser.
