# DevConnect Pro — System Architecture

## Overview

DevConnect Pro is structured as a three-package TypeScript monorepo (`client`, `server`, `shared`) that supports two deployment modes seamlessly:
1. **Split Free-Tier Cloud Deployment**: React SPA hosted on **Vercel**, Express + Socket.IO API hosted on **Railway**, relational persistence on **Neon PostgreSQL**, and media assets on **Cloudinary**.
2. **Unified Local Development**: Single Node.js server (`server.ts`) binding Express API routes, Socket.IO WebSockets, and Vite HMR/static middleware on port `3000`.

---

## High-Level Topology

```mermaid
flowchart LR
    Browser["Developer Browser<br/>React 19 + TanStack Query + Zustand + Socket.IO Client"]
    Vercel["Vercel Edge / Static CDN<br/>Vite SPA Bundle (dist/)"]
    Railway["Railway Node.js Runtime<br/>Express 4 + Socket.IO 4.8 (dist/server.mjs)"]
    Neon["Neon PostgreSQL<br/>Prisma 6.19 ORM (12 Models)"]
    Cloudinary["Cloudinary Media API<br/>Optimized Avatars & Project Covers"]
    GitHub["GitHub OAuth 2.0 & REST API<br/>PKCE S256 + Public Repo Import"]

    Browser -- "HTTPS Static Assets" --> Vercel
    Browser -- "HTTPS REST API + Cookies + X-CSRF-Token" --> Railway
    Browser -- "WSS Socket.IO (user:<id> rooms)" --> Railway
    Railway -- "Parameterized SQL / Prisma" --> Neon
    Railway -- "Signed Server Upload (<=2 MB, Magic Bytes)" --> Cloudinary
    Railway -- "OAuth Token Exchange & Repo Fetch" --> GitHub
```

---

## Workspace Breakdown

```text
devconnect-pro/
├── client/                 # React 19 + Vite + React Router v7 + TanStack Query + Zustand
│   └── src/
│       ├── components/     # Auth guards, UI primitives, MarkdownRenderer, NotificationBellDropdown
│       ├── hooks/          # useSocket.ts (authenticated WebSocket sync & reconnect reconciliation)
│       ├── layouts/        # PublicLayout and WorkspaceLayout
│       ├── lib/            # apiClient.ts (VITE_API_URL + CSRF memory fallback + fetch helpers)
│       ├── pages/          # 14 lazy-loaded application pages
│       └── stores/         # Zustand stores (useAuthStore, useUiStore)
├── server/                 # Node.js + Express + Socket.IO + Prisma ORM
│   ├── prisma/
│   │   ├── schema.prisma   # 12 PostgreSQL models, enums, unique constraints, discovery indexes
│   │   └── migrations/     # 4 sequential SQL migrations
│   └── src/
│       ├── config/         # Environment & platform capability checks
│       ├── db/             # Lazy PrismaClient singleton
│       ├── lib/            # Argon2id, JWT, PKCE S256, CORS/Cookie helpers, Cloudinary uploader
│       ├── middleware/     # requireAuth/optionalAuth, double-submit CSRF, login rate limiter
│       ├── repositories/   # Domain repositories (Auth, Portfolio, Blog, Discovery, Network, Notification, Dashboard)
│       ├── routes/         # /api/health, /api/capabilities, /api/v1/*, /api/auth/github
│       └── socket/         # Socket.IO server auth & realtimeHub notification emitter
├── shared/                 # Framework-agnostic TypeScript interfaces, Zod schemas & validators
├── docs/                   # System, DB, API, user flow, test, deployment, troubleshooting & demo docs
├── vercel.json             # Vercel SPA rewrite configuration
├── railway.json            # Railway Railpack build, Prisma migrate & healthcheck config
└── server.ts               # Unified Express + Socket.IO + static/Vite runtime entrypoint
```

---

## Security & Trust Boundaries

| Boundary | Mechanism | Enforcement Point |
| :--- | :--- | :--- |
| **Authentication** | Argon2id password hashes + signed HS256 JWT (`iss: devconnect-pro`, `aud: devconnect-pro-web`) inside `HttpOnly` `devconnect_session` cookie | `server/src/middleware/auth.ts`, `server/src/lib/jwt.ts` |
| **Session Revocation** | Monotonic `User.tokenVersion` verified against PostgreSQL on every protected HTTP request and Socket.IO handshake; incremented on logout | `requireAuth`, `POST /api/v1/auth/logout`, `server/src/socket/index.ts` |
| **Split-Origin CORS & Cookies** | Explicit origin allowlist (`APP_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, or request host); `Secure; SameSite=None` cookies automatically enabled over HTTPS | `server/src/app.ts`, `server/src/lib/oauthHelpers.ts` |
| **CSRF Protection** | Origin header verification + timing-safe comparison between `devconnect_csrf` cookie and `X-CSRF-Token` header on mutating routes; JSON-returned token cached in `apiClient.ts` for split Vercel-Railway domains | `server/src/middleware/csrf.ts`, `client/src/lib/apiClient.ts` |
| **Authorization** | Owner-only mutations (`403 FORBIDDEN`) on profiles, projects, blogs, drafts; recipient-only accept/reject and endorser-only removal on connections/endorsements | All `/api/v1/*` route handlers & repository queries |
| **Rate Limiting** | Sliding-window request limiter on `/api/v1/auth/register` and `/api/v1/auth/login` returning `429 RATE_LIMIT_EXCEEDED` | `server/src/middleware/rateLimit.ts` |
| **Media Upload Validation** | Multer `2 * 1024 * 1024` byte ceiling + magic-byte signature verification (PNG, JPEG, WebP, GIF) prior to Cloudinary upload | `server/src/lib/cloudinary.ts` |
| **Markdown XSS Prevention** | Server-side URL inspection (`extractMarkdownUrls` rejects `javascript:`, `data:`, `vbscript:`) + client-side `rehype-sanitize` HTML sanitization | `shared/src/validation.ts`, `client/src/components/ui/MarkdownRenderer.tsx` |

---

## Real-Time Synchronization Architecture

Notifications never rely solely on ephemeral Socket.IO events:
1. Every connection request, connection acceptance, or skill endorsement writes a persistent `Notification` row inside PostgreSQL (within the same transaction or repository flow).
2. `realtimeHub` immediately broadcasts `notification:new` to the target user's authenticated room (`user:<recipientId>`).
3. On initial connect or Socket.IO reconnect (`useSocket.ts`), the client emits `notifications:resync` and invalidates TanStack Query notification caches, reconciling `unreadCount` and preventing duplicate events.
