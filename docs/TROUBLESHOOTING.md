# DevConnect Pro — Troubleshooting Guide

Quick diagnostic solutions for common issues in local development and split **Vercel + Railway + Neon + Cloudinary** production deployments.

---

## 1. Cross-Origin Login Loops or `401 UNAUTHORIZED` After Login (Vercel -> Railway)

**Symptoms:** `POST /api/v1/auth/login` returns `200 OK`, yet `GET /api/v1/auth/me` immediately returns `401`.

**Root Cause & Fix:**
- Browsers block cross-site cookies unless `SameSite=None` and `Secure` are both set over HTTPS.
- Verify in Railway Variables that **both** `APP_URL` and `FRONTEND_URL` start with `https://` (e.g. `APP_URL=https://<service>.up.railway.app`, `FRONTEND_URL=https://<app>.vercel.app`).
- Verify `VITE_API_URL` in Vercel matches `APP_URL` exactly with **no trailing slash**.

---

## 2. `403 CORS_FORBIDDEN` or `403 CSRF_ORIGIN_MISMATCH`

**Symptoms:** Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) return `403`.

**Root Cause & Fix:**
- **Origin mismatch**: Add your exact Vercel production URL (`https://<app>.vercel.app`) to `FRONTEND_URL` on Railway, and add any preview or custom domain origins as comma-separated values in `CORS_ORIGINS`.
- **Missing `X-CSRF-Token`**: Ensure requests go through `client/src/lib/apiClient.ts`, which attaches the in-memory `csrfToken` returned by `/api/v1/auth/login`, `/register`, and `/me`.

---

## 3. `503 DATABASE_NOT_CONFIGURED` or Prisma Connection Errors on Neon

**Symptoms:** `/api/health` reports `"database": "unconfigured"` or `"database": "error"`.

**Root Cause & Fix:**
- Ensure `DATABASE_URL` is configured in Railway Variables and includes `?sslmode=require` for Neon TLS enforcement.
- If Neon suspended compute after inactivity (free-tier auto-suspend), the first query may take 1–2 seconds to wake compute; retry `/api/health` once.
- Ensure Prisma Client was generated during build (`npm run prisma:generate`) and migrations ran (`npx prisma migrate deploy --schema=server/prisma/schema.prisma`).

---

## 4. Socket.IO Notifications Not Updating in Real Time

**Symptoms:** Bell unread badge updates on refresh, not immediately.

**Root Cause & Fix:**
- Ensure `VITE_API_URL` is set in Vercel (otherwise `useSocket.ts` attempts to connect WebSockets to Vercel's static host, which does not proxy long-lived Socket.IO connections).
- Confirm Railway's `FRONTEND_URL` matches the Vercel origin so `isAllowedSocketOrigin()` permits the WebSocket handshake.
- Note that Socket.IO disconnects automatically fall back to `notifications:resync` on reconnect and REST polling from PostgreSQL.

---

## 5. GitHub OAuth Popup Closes Without Signing In

**Symptoms:** GitHub redirects back to `/api/v1/auth/github/callback`, but the Vercel tab stays logged out.

**Root Cause & Fix:**
- Verify the GitHub OAuth App **Authorization callback URL** is strictly `<APP_URL>/api/v1/auth/github/callback` (pointing to Railway, **not** Vercel).
- Verify `FRONTEND_URL` on Railway matches the Vercel browser origin so `window.opener.postMessage` targets the correct origin and `AccountSettingsPage`/`GitHubOAuthButton` accept `event.origin`.

---

## 6. Cloudinary Upload Rejected (`400` or `501 INTEGRATION_NOT_CONFIGURED`)

**Symptoms:** Avatar or project image upload fails.

**Root Cause & Fix:**
- **`501 INTEGRATION_NOT_CONFIGURED`**: Add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in Railway Variables.
- **`400` file size or invalid image**: DevConnect Pro enforces a strict **2 MB** maximum upload size and checks binary file magic bytes (PNG, JPEG, WebP, GIF only; spoofed extensions or SVG scripts are rejected).

---

## 7. TypeScript / Test Failures After Schema or Dependency Updates

```bash
npm run prisma:generate
npm run lint
npm run test:frontend
npm run test:backend
```
- If `@prisma/client` types appear stale, re-run `npm run prisma:generate`.
- Backend tests run with `NODE_OPTIONS=--experimental-vm-modules jest` (handled automatically by `npm run test:backend`).
