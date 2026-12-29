# DevConnect Pro — Free-Tier Production Deployment Guide

This guide walks step-by-step through deploying **DevConnect Pro** using **free tiers only** across **GitHub**, **Neon PostgreSQL**, **Cloudinary**, **Railway**, and **Vercel**.

---

## Target Production Topology

| Component | Service | URL Placeholder | Config File |
| :--- | :--- | :--- | :--- |
| **Source & CI** | GitHub | `https://github.com/<your-username>/devconnect-pro` | `.github/workflows/ci.yml` |
| **Database** | Neon PostgreSQL (Free Tier) | `postgresql://...@...neon.tech/neondb?sslmode=require` | `server/prisma/schema.prisma` |
| **Media CDN** | Cloudinary (Free Tier) | `CLOUDINARY_CLOUD_NAME` | `server/src/lib/cloudinary.ts` |
| **Backend API + Socket.IO** | Railway (Free Tier) | `https://<your-railway-service>.up.railway.app` | `railway.json` |
| **Frontend SPA** | Vercel (Hobby Free Tier) | `https://<your-app>.vercel.app` | `vercel.json` |

> **Important:** Because Vercel serves the React SPA on `*.vercel.app` and Railway serves the Express + Socket.IO server on `*.up.railway.app`, this project configures cross-origin CORS (`FRONTEND_URL`), `SameSite=None; Secure` HTTP-only cookies, and in-memory `X-CSRF-Token` forwarding automatically.

---

## Step 1: Push Monorepo to GitHub

1. Create a new GitHub repository named **`devconnect-pro`** (do not initialize with a conflicting README).
2. Confirm no real `.env` file is staged (`git status` should never list `.env`, `.env.local`, or secret keys).
3. Push the repository:
   ```bash
   git init
   git add .
   git commit -m "Prepare DevConnect Pro for production deployment"
   git branch -M main
   git remote add origin https://github.com/<your-username>/devconnect-pro.git
   git push -u origin main
   ```
4. Verify the **DevConnect Pro CI** workflow passes under the GitHub **Actions** tab.

---

## Step 2: Provision Neon PostgreSQL & Apply Migrations

1. Sign in to **Neon** (free tier) and create a project named `devconnect-pro`.
2. Copy the **Connection String** (ensure `?sslmode=require` is included).
3. From your local machine (or let Railway's `startCommand` execute automatically during deploy), run:
   ```bash
   export DATABASE_URL="postgresql://<user>:<password>@<host>.neon.tech/neondb?sslmode=require"
   npm run prisma:generate
   npx prisma migrate deploy --schema=server/prisma/schema.prisma
   ```
4. Confirm all 4 migrations are applied cleanly (`20261227071500_init` through `20261227083000_networking_endorsements_constraints`).

---

## Step 3: Create Cloudinary Free Account

1. Log in to **Cloudinary** (Programmable Media free plan).
2. Copy **Cloud Name**, **API Key**, and **API Secret** from the Dashboard.
3. Images uploaded through DevConnect Pro are strictly server-validated (`<= 2 MB` and PNG/JPEG/WebP/GIF magic bytes) and stored under `devconnect/avatars` and `devconnect/projects`.

---

## Step 4: Deploy Backend & Socket.IO Server to Railway

1. Create a new **Railway** project -> **Deploy from GitHub repo** -> select `devconnect-pro`.
2. Railway automatically detects `railway.json`:
   - **Build Command**: `npm run prisma:generate && npm run build && npm run build:server`
   - **Start Command**: `npx prisma migrate deploy --schema=server/prisma/schema.prisma && npm run start:prod`
   - **Health Check Path**: `/api/health`
3. Generate a 64-character hex JWT secret locally:
   ```bash
   openssl rand -hex 32
   ```
4. Under **Railway Service -> Variables**, configure:
   - `NODE_ENV` = `production`
   - `PORT` = `3000` (Railway may override `$PORT` automatically; `server.ts` reads `process.env.PORT`)
   - `DATABASE_URL` = your Neon connection string
   - `JWT_SECRET` = generated random string (>= 32 chars)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - `APP_URL` = `https://<your-railway-service>.up.railway.app` (generate public domain in Railway Networking settings first)
   - `FRONTEND_URL` = `https://<your-app>.vercel.app` (update once Vercel URL is created in Step 5)
5. Trigger deploy and verify `GET https://<your-railway-service>.up.railway.app/api/health` returns:
   ```json
   {
     "ok": true,
     "status": "healthy",
     "service": "devconnect-pro-api",
     "environment": "production",
     "database": "connected"
   }
   ```

---

## Step 5: Deploy Frontend SPA to Vercel

1. Sign in to **Vercel** (Hobby free tier) -> **Add New Project** -> import `devconnect-pro`.
2. Vercel detects `vercel.json` (`framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`, SPA catch-all rewrite).
3. Under **Environment Variables**, set:
   - `VITE_API_URL` = `https://<your-railway-service>.up.railway.app` (no trailing slash)
4. Deploy and copy your assigned production URL: `https://<your-app>.vercel.app`.
5. **Sync Railway `FRONTEND_URL`**: Go back to Railway -> **Variables** and set `FRONTEND_URL` = `https://<your-app>.vercel.app` (plus `CORS_ORIGINS` if using custom domains or Vercel previews), then redeploy Railway so CORS and cookie headers allow your Vercel origin.

---

## Step 6: Configure GitHub OAuth App (Optional)

1. In GitHub -> **Settings -> Developer settings -> OAuth Apps -> New OAuth App**:
   - **Homepage URL**: `https://<your-app>.vercel.app`
   - **Authorization callback URL**: `https://<your-railway-service>.up.railway.app/api/v1/auth/github/callback`
2. Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` to **Railway -> Variables** and redeploy.

---

## Step 7: Post-Deployment Two-Account Smoke Test

1. Visit `https://<your-app>.vercel.app` and verify no console CORS errors appear.
2. Register Account A (`alex@devconnect.dev`) and Account B (`priya@devconnect.dev`) in separate browser windows/incognito sessions.
3. Update profiles, upload an avatar (confirm Cloudinary URL persists across page reload), create and feature a project, publish a technical Markdown article, discover Account B from Account A, send & accept a connection request, endorse a skill, and verify real-time notification delivery via the notification bell.
