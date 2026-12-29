# DevConnect Pro — Server (`@devconnect/server`)

The backend package implements the Express 4 REST API, Socket.IO real-time notification server, Prisma ORM data access layer, and security controls.

---

## Tech Stack

- **Runtime**: Node.js 22 (ESM) + Express 4
- **Database**: PostgreSQL (Neon) + Prisma ORM `6.19.0`
- **Real-Time**: Socket.IO `4.8`
- **Auth & Cryptography**: `argon2` (Argon2id), `jsonwebtoken` (HS256), Node `crypto` (PKCE S256 & timing-safe CSRF)
- **Uploads**: `multer` (2 MB memory buffer limit) + magic-byte signature verification + Cloudinary Upload API
- **Testing**: Jest `30` + Supertest `7`

---

## Directory Layout

```text
server/
├── .env.example
├── prisma/
│   ├── schema.prisma       # 12 models, enums, unique constraints, and discovery indexes
│   └── migrations/
│       ├── 20261227071500_init/
│       ├── 20261227073000_profiles_portfolios_cloudinary/
│       ├── 20261227080000_developer_discovery_indexes/
│       └── 20261227083000_networking_endorsements_constraints/
└── src/
    ├── app.ts              # Express middleware stack, CORS allowlist, routers, JSON error handler
    ├── config/env.ts       # Runtime capability flags (DB, JWT, GitHub OAuth, Cloudinary)
    ├── db/prisma.ts        # Lazy PrismaClient singleton
    ├── lib/
    │   ├── cloudinary.ts   # Magic-byte validation (PNG/JPEG/WebP/GIF), <=2MB check, Cloudinary upload
    │   ├── jwt.ts          # Sign/verify HTTP-only JWTs (iss/aud/tokenVersion checks)
    │   └── oauthHelpers.ts # CORS origin allowlist, cookie flags, PKCE S256, OAuth state cache
    ├── middleware/
    │   ├── auth.ts         # requireAuth & optionalAuth session verification
    │   ├── csrf.ts         # Double-submit CSRF cookie + X-CSRF-Token + Origin enforcement
    │   └── rateLimit.ts    # Sliding-window brute-force limiter on register/login
    ├── repositories/       # Prisma repositories (Auth, Portfolio, Blog, Discovery, Network, Notification, Dashboard)
    ├── routes/             # REST routers (/api/health, /api/v1/*, /api/auth/github)
    └── socket/             # Socket.IO JWT handshake auth, user:<id> rooms, & realtimeHub
```

---

## Security Architecture

- **Passwords**: Hashed with Argon2id (never stored or returned in API responses).
- **Session Cookies**: `devconnect_session` is `HttpOnly`, signed with `JWT_SECRET`, and includes `tokenVersion` checked against PostgreSQL on every request so logout immediately revokes all active sessions.
- **Cross-Origin Cookies**: When `APP_URL` or `FRONTEND_URL` uses `https://`, cookies are emitted with `Secure; SameSite=None; Path=/` to support Vercel-to-Railway authenticated `fetch(..., { credentials: 'include' })` and Socket.IO handshakes.
- **CSRF Protection**: All state-changing `/api/v1/*` routes validate `Origin` against allowed frontend origins (`APP_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, or request host) and perform a timing-safe comparison between the `devconnect_csrf` cookie and the `X-CSRF-Token` header.
- **Cloudinary Media Security**: Enforces a hard `2 * 1024 * 1024` byte limit and inspects file magic bytes (PNG, JPEG, WebP, GIF) before uploading optimized images into `devconnect/avatars` or `devconnect/projects`.

---

## Prisma Migrations

All schema changes are tracked in `server/prisma/migrations/`. To apply migrations to a fresh Neon PostgreSQL database:

```bash
npm run prisma:generate
npx prisma migrate deploy --schema=server/prisma/schema.prisma
```

---

## Testing & Production Build (from repo root)

```bash
npm run test:backend    # Runs Jest + Supertest suites across auth, profiles, projects, blogs, discovery, networking, notifications & security
npm run build:server    # Bundles server.ts into dist/server.mjs
npm run start:prod      # Starts production API & Socket.IO server
```
