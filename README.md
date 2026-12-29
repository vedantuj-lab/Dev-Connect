# DevConnect Pro

**DevConnect Pro** is a full-stack developer networking, project portfolio, technical blogging, and real-time collaboration platform engineered as an npm workspaces TypeScript monorepo (`client`, `server`, `shared`).

**Tagline:** *Build Your Identity. Share Your Knowledge. Grow Your Network.*

---

## Solution Overview

Software engineers frequently scatter their professional presence across disconnected tools: source repositories in GitHub, articles across separate blogging platforms, project demos on personal links, and networking on generic social feeds. **DevConnect Pro** unifies these workflows into one security-hardened, developer-focused platform backed by PostgreSQL, Prisma ORM, Express, Socket.IO, and React.

### How the Solution Is Designed

1. **Unified Full-Stack TypeScript Architecture (`shared` + `client` + `server`)**
   - **`shared/`**: Single source of truth for TypeScript domain contracts, Zod request/response validation schemas, profile completion calculation, and safe URL validation (`http:` / `https:` allowlists).
   - **`server/`**: Modular Express 4 API layered with repository interfaces (`Prisma*Repository`), Zod validation, Argon2id password hashing, HTTP-only JWT authentication, CSRF protection, sliding-window rate limiting, Socket.IO real-time notification delivery, and Prisma 6.19 ORM connected to PostgreSQL.
   - **`client/`**: Lazy-loaded React 19 SPA styled with Tailwind CSS v4, powered by TanStack React Query for caching/mutations, Zustand for auth/notification/realtime state, and `socket.io-client` for live notifications.

2. **Cinematic Dark Glassmorphism Design System**
   - High-contrast dark palette centered on `#000000` (primary), `#0B1020` (secondary), `#111827` (elevated surfaces), `#FFFFFF` / `#A1A1AA` typography (`Inter` weights 300–900), and `#4F8CFF` / `#8B5CF6` accents.
   - Reusable glassmorphic panels (`.glass-surface`, `.glass-panel`, `.glass-interactive`) and octagonal clipped buttons (`.btn-cut`, `.btn-cut-border`, `.btn-cut-sm`) applied consistently across the landing page, authentication screens, workspace navigation, dashboard, profiles, projects, blogs, discovery, connections, notifications, and account settings.
   - Immersive landing page featuring a muted looping background video with `preload="metadata"`, gradient overlay for legibility, automatic radial fallback on playback error, and `prefers-reduced-motion` support that unmounts the video and disables animations.

3. **Security & Data Integrity Architecture**
   - **Authentication & Sessions**: Argon2id password hashing, HS256 JWT stored in HTTP-only cookies (`devconnect_session`), server-side session revocation via `tokenVersion`, and sliding-window rate limiting on login/registration/OAuth callbacks.
   - **CSRF & Cross-Origin Defense**: Double-submit cookie (`devconnect_csrf` + `X-CSRF-Token`), safe `URL()` `Origin` header validation on `/api/*`, and Socket.IO handshake origin/JWT verification scoped strictly to `user:<id>` rooms.
   - **GitHub OAuth 2.0**: Single-use HMAC state verification + PKCE (`S256`) code challenge/verifier and verified-email account takeover protection.
   - **Media Upload Safety**: Authenticated + CSRF-protected Cloudinary upload signatures (`devconnect/` folder constraint), server-enforced 2 MB payload ceiling, and magic-byte binary MIME verification (PNG, JPEG, WebP, GIF).
   - **Markdown XSS Protection**: GFM Markdown rendering with `rehype-sanitize` and explicit rejection of unsafe protocols (`javascript:`, `data:`, `vbscript:`) at both editor validation and API persistence boundaries.

4. **Performance & Query Optimization**
   - **Code Splitting & Vendor Chunking**: All 15 client routes are `React.lazy()` code-split, and Vite manual chunking isolates `react-vendor`, `firebase-core`, `firebase-firestore`, `markdown-vendor`, `highlight-vendor`, and `socket-vendor` so every production asset stays under `500 kB`.
   - **Consolidated Backend Queries**: Dashboard statistics merge 5 individual `COUNT(*)` calls into 2 Prisma `groupBy` aggregations and pass pre-fetched viewer profile/skill data directly into peer recommendations, cutting dashboard database queries from 15 to 11.
   - **Client Caching & Debouncing**: TanStack Query defaults (`staleTime: 30s`, `refetchOnWindowFocus: false`) and 300 ms debounced discovery search prevent redundant network calls.

---

## Core Features

1. **Authentication & Account Settings**: Email/password registration and login, GitHub OAuth 2.0 linking/unlinking, HTTP-only session restoration, logout, and capability diagnostics (`/api/capabilities`).
2. **Developer Profiles & Completion Scoring**: Public/private developer profiles with headline, bio, location, technical interests, social links, skill tags, featured projects, published blogs, connections, endorsements, and live completion percentage.
3. **Project Portfolio & GitHub Import**: Full project CRUD with tech stack tags, repository/live demo links, featured toggles, image cover uploads, and non-destructive GitHub repository imports (`DRAFT` + `PRIVATE` by default).
4. **Technical Blogging Platform**: Split-view Markdown editor with syntax-highlighted code blocks, reading-time calculation, draft/publish states, unique slugs, and tag filtering.
5. **Developer Discovery & Peer Recommendations**: PostgreSQL-indexed directory search across name, username, skills, location, and interests with filters, sorting (`relevance`, `recent`, `alphabetical`), pagination, and explainable peer recommendations.
6. **Connections & Skill Endorsements**: Transactional connection request/accept/decline/remove lifecycle, mutual connection counts, and peer skill endorsements restricted to accepted connections (preventing self-endorsements and duplicate skill endorsements).
7. **Real-Time Notifications & Personalized Dashboard**: Persistent PostgreSQL notifications pushed over Socket.IO with unread counts, mark-read/mark-all-read synchronization, activity feed, and live stats.

---

## Application Routes

| Route Area | Paths |
| :--- | :--- |
| **Public** | `/`, `/login`, `/register` |
| **Workspace** | `/dashboard`, `/profile`, `/profile/edit`, `/developers/:uid` |
| **Portfolio & Blogs** | `/portfolio`, `/projects/:id`, `/blogs`, `/blogs/new`, `/blogs/:id`, `/blogs/:id/edit` |
| **Network & Settings** | `/discover`, `/connections`, `/notifications`, `/settings` |
| **Health & API** | `/api/health`, `/api/capabilities`, `/api/v1/*` |

---

## Deployment Stack

| Layer | Platform | Role |
| :--- | :--- | :--- |
| **Frontend** | **Vercel** | Serves the Vite-built React 19 SPA (`dist/`) with SPA rewrites (`vercel.json`) |
| **Backend & Real-Time** | **Railway** | Hosts the Node.js Express + Socket.IO API (`dist/server.mjs`, `railway.json`) |
| **Database** | **Neon PostgreSQL** | Serverless PostgreSQL with Prisma 6.19 ORM (`server/prisma/schema.prisma`, 12 models) |
| **Media Storage** | **Cloudinary** | Optimized avatar & project cover uploads (<= 2 MB with magic-byte checks) |
| **Repository & CI** | **GitHub** | Monorepo hosting and GitHub Actions CI verification (`.github/workflows/ci.yml`) |

---

## Monorepo Structure

```text
devconnect-pro/
├── client/                     # React 19 + Vite + Tailwind CSS v4 + TanStack Query + Zustand
│   ├── src/
│   │   ├── components/         # UI primitives, notifications bell, blog markdown, auth & upload widgets
│   │   ├── layouts/            # PublicLayout and WorkspaceLayout shells
│   │   ├── lib/                # API client, Query client, Socket.IO client, Firestore helpers
│   │   ├── pages/              # 15 lazy-loaded route pages
│   │   └── stores/             # Zustand auth, notification, and real-time stores
│   └── README.md
├── server/                     # Express 4 + Socket.IO + Prisma 6.19 PostgreSQL API
│   ├── prisma/
│   │   ├── schema.prisma       # 12 models, enums, constraints, and indexes
│   │   └── migrations/         # Sequential PostgreSQL SQL migrations
│   ├── src/
│   │   ├── lib/                # Argon2id, JWT, CSRF, PKCE OAuth helpers, Cloudinary magic-byte uploader
│   │   ├── middleware/         # Auth, CSRF, rate limiting
│   │   ├── repositories/       # Auth, portfolio, blog, discovery, network, notification, dashboard repos
│   │   ├── routes/             # /api/health, /api/capabilities, /api/v1/*, GitHub OAuth callbacks
│   │   └── socket/             # Socket.IO server & real-time notification hub
│   └── README.md
├── shared/                     # Shared TypeScript contracts, Zod schemas, profile & URL validators
├── docs/                       # Architecture, DB schema, API contracts, user flows, tests, deploy, demo
├── server.ts                   # Unified Express + Socket.IO + Vite entrypoint (port 3000)
├── src/index.css               # Global Tailwind v4 theme, glassmorphism utilities, octagonal buttons
└── package.json                # Root npm workspace scripts
```

---

## Quickstart (Local Development)

### Prerequisites
- **Node.js** `22.x` (`npm 10+`)
- **PostgreSQL** connection string (Neon serverless PostgreSQL or local PostgreSQL)
- Optional integrations: **GitHub OAuth App** (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`) and **Cloudinary** (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`)

### 1. Install Dependencies & Generate Prisma Client
```bash
npm ci
npm run prisma:generate
```

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Populate `DATABASE_URL` and `JWT_SECRET` (at least 32 random characters, e.g., `openssl rand -hex 32`). Add `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` and `CLOUDINARY_*` if enabling GitHub OAuth and image uploads, and optionally set `VITE_SOCIAL_GITHUB_URL`, `VITE_SOCIAL_LINKEDIN_URL`, and `VITE_SOCIAL_X_URL` for the landing page footer links.

### 3. Apply Database Migrations
```bash
npx prisma migrate deploy --schema=server/prisma/schema.prisma
```

### 4. Start Unified Dev Server (Port 3000)
```bash
npm run dev
```
Open `http://localhost:3000`.

---

## Available Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start unified Express + Socket.IO + Vite dev server on port 3000 |
| `npm run prisma:generate` | Generate Prisma Client from `server/prisma/schema.prisma` |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`) across all workspaces |
| `npm run lint:rules` | Validate Firestore security rules via ESLint |
| `npm run test:frontend` | Run Vitest suites across `client`, `shared`, and `firestore.rules.test.ts` |
| `npm run test:backend` | Run Jest + Supertest suites across `server` |
| `npm run test:all` | Run both Vitest and Jest test suites |
| `npm run build` | Build production frontend SPA assets into `dist/` (`vite build`) |
| `npm run build:server` | Bundle production backend server into `dist/server.mjs` (`esbuild`) |
| `npm run start:prod` | Run production Express + Socket.IO server (`NODE_ENV=production node dist/server.mjs`) |

---

## Verification Status

- **Automated Test Suites**: `npm run test:all` passes (`11` Vitest files / `39` frontend & shared tests; `8` Jest suites / `22` backend & security tests). Note: in environments where `DATABASE_URL` is unset, backend tests verify Express, Zod, JWT, Argon2id, CSRF, and authorization contracts against in-memory repository implementations, and frontend component tests stub `fetch`.
- **Static & Production Builds**: `npm run lint` (`tsc --noEmit`), `npm run build`, and `npm run build:server` all succeed cleanly with every client chunk under `500 kB`.

---

## Documentation Index

- [Architecture Documentation](docs/ARCHITECTURE.md)
- [Database Schema & ER Diagram](docs/DATABASE_SCHEMA.md)
- [API Contracts & Socket.IO Events](docs/API_CONTRACTS.md)
- [User Flows & Sequence Diagrams](docs/USER_FLOWS.md)
- [Testing Report](docs/TESTING_REPORT.md)
- [Deployment Guide (Vercel + Railway + Neon + Cloudinary)](docs/DEPLOYMENT_GUIDE.md)
- [Troubleshooting Guide](docs/TROUBLESHOOTING.md)
- [7-Minute Internship Demo Walkthrough](docs/DEMO_WALKTHROUGH_7MIN.md)
- [Security Audit Walkthrough](walkthrough.md)
- [Client Package README](client/README.md)
- [Server Package README](server/README.md)
- [Shared Package README](shared/README.md)
