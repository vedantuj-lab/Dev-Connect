# DevConnect Pro — API Contracts

## Health & Capabilities

- `GET /api/health` -> `200 OK`: `{ ok: true, status: 'healthy' | 'degraded', service: 'devconnect-pro-api', environment: string, database: 'connected' | 'unconfigured' | 'error', timestamp: string, uptimeSeconds: number }` (runs lightweight `SELECT 1` database check when `DATABASE_URL` is configured).
- `GET /api/capabilities` -> `200 OK`: Returns `PlatformCapabilities` detailing active vs unconfigured integrations (`githubOAuth`, `cloudinary`, `postgresPrisma`, `jwtEmailAuth`).

## Authentication & Session API (`/api/v1/auth`)

Uses Argon2id password hashing, JWT (`issuer: devconnect-pro`, `audience: devconnect-pro-web`, 7d TTL) stored in `devconnect_session` (`HttpOnly`, `SameSite=None; Secure` over HTTPS or `SameSite=Lax` on local HTTP), `devconnect_csrf` double-submit CSRF protection (`X-CSRF-Token` + `Origin` validated against `APP_URL`, `FRONTEND_URL`, and `CORS_ORIGINS`), and sliding-window login/registration rate limiting (`429 RATE_LIMIT_EXCEEDED`). For split Vercel-to-Railway origins, `apiClient.ts` caches the JSON-returned `csrfToken` in memory so `X-CSRF-Token` stays populated across domains.

- `POST /api/v1/auth/register`
  - Validates `registerInputSchema`.
  - Returns `201 Created` `{ user: AuthenticatedUser, csrfToken, expiresAt }` with `Set-Cookie: devconnect_session=...; HttpOnly`.
  - Returns `400 VALIDATION_ERROR`, `409 DUPLICATE_ACCOUNT` (email/username), `429 RATE_LIMIT_EXCEEDED`, or `503 DATABASE_NOT_CONFIGURED` if `DATABASE_URL` is absent.
- `POST /api/v1/auth/login`
  - Validates `loginInputSchema` and verifies Argon2id password hash.
  - Returns `200 OK` `{ user: AuthenticatedUser, csrfToken, expiresAt }`.
  - Returns `401 INVALID_CREDENTIALS`, `429 RATE_LIMIT_EXCEEDED`, or `503 DATABASE_NOT_CONFIGURED`.
- `POST /api/v1/auth/logout`
  - Enforces CSRF (`X-CSRF-Token` matching `devconnect_csrf` + same-origin check).
  - Increments `User.tokenVersion` in PostgreSQL to revoke active tokens and clears session cookies.
- `GET /api/v1/auth/me` (Protected)
  - Verifies HTTP-only `devconnect_session` cookie (or `Authorization: Bearer`) and `tokenVersion`.
  - Returns `200 OK` `{ user: AuthenticatedUser, csrfToken }`, `401 UNAUTHORIZED`/`SESSION_REVOKED`/`INVALID_TOKEN`, or `503 DATABASE_NOT_CONFIGURED`.
- `GET /api/v1/auth/github` (PKCE + CSRF state)
  - Returns `302` redirect or `200` `{ url }` (`?mode=json`) with S256 `code_challenge`, `state`, and `HttpOnly` `oauth_state_nonce` cookie. Returns `501 INTEGRATION_NOT_CONFIGURED` if GitHub credentials are missing.
- `GET /api/v1/auth/github/callback`
  - Validates state + `oauth_state_nonce`, exchanges code with `code_verifier` (server-side only), verifies identity via `/user` and `/user/emails`, links/creates `User` + `Profile` + `OAuthAccount`, and issues `devconnect_session` HTTP-only cookie.

## Protected Resource Example

- `GET /api/v1/activity` (Protected) -> Returns authenticated user's PostgreSQL `Activity` audit entries.

## Developer Profiles & Skills (`/api/v1/profiles`)

- `GET /api/v1/profiles/:identifier` -> Returns `FullDeveloperProfile` (avatar, headline, bio, location, interests, GitHub/LinkedIn/website links, skills, featured projects, published articles, connections, endorsements, completion score). Rejects private profiles for non-owners (`403`).
- `PUT /api/v1/profiles/me` (Protected + CSRF) -> Updates own profile fields, links, and technical interests. (`PUT /api/v1/profiles/:userId` returns `403 FORBIDDEN` for non-owners.)
- `POST /api/v1/profiles/me/avatar` (Protected + CSRF + `multipart/form-data`) -> Validates <= 2 MB and real image magic bytes (PNG/JPEG/WebP/GIF), uploads optimized avatar via Cloudinary, stores `avatarUrl` + `avatarPublicId` in PostgreSQL.
- `POST /api/v1/profiles/me/skills` & `DELETE /api/v1/profiles/me/skills/:skillId` (Protected + CSRF) -> Add or remove skills.

## Project Portfolio & GitHub Import (`/api/v1/projects`)

- `GET /api/v1/projects` -> Lists projects; supports `?tech=...`, `?featured=true`, `?mine=true`, `?status=...`, `?ownerId=...`.
- `GET /api/v1/projects/:id` -> Returns project detail (enforces `403` for non-owners on private/draft projects).
- `POST /api/v1/projects` (Protected + CSRF) -> Creates project (`title`, `summary`, `description`, `techStack`, `repositoryUrl`, `liveUrl`, `imageUrl`, `imagePublicId`, `status`, `visibility`, `featured`).
- `PUT /api/v1/projects/:id` / `PATCH /api/v1/projects/:id/feature` / `DELETE /api/v1/projects/:id` (Protected + CSRF, owner-only `403`) -> Full project edit, featuring toggle, and deletion.
- `POST /api/v1/projects/:id/image` & `POST /api/v1/uploads/image` (Protected + CSRF) -> Validates <= 2 MB + image magic bytes, uploads optimized image to Cloudinary, persists asset metadata.
- `GET /api/v1/github/repositories` (Protected) -> Fetches public repositories using linked OAuth token or `?username=<handle>`.
- `POST /api/v1/projects/import-github` (Protected + CSRF) -> Creates an editable `DRAFT` (`PRIVATE`, unfeatured) project from repository metadata—never auto-published.
- `POST /api/uploads/cloudinary-signature` -> Returns signed Cloudinary parameters when `CLOUDINARY_*` env vars are present, or `501` `{ code: 'INTEGRATION_NOT_CONFIGURED' }`.

## Technical Blogging (`/api/v1/blogs`)

- `GET /api/v1/blogs` -> Lists published articles (`?q=...`, `?tag=...`, `?authorId=...`); `?mine=true` (Protected) returns the authenticated author's drafts and published articles (`?status=DRAFT|PUBLISHED`). Drafts never appear in public feeds.
- `GET /api/v1/blogs/:idOrSlug` -> Returns a single article by ID or unique slug. Enforces `403 FORBIDDEN` when a non-author requests a `DRAFT` article.
- `POST /api/v1/blogs` (Protected + CSRF) -> Creates a draft or published article (`title`, optional `slug`, `summary`, `content`, `tags`, `status`), computes `readingTimeMinutes`, sets `publishedAt` on publish, and rejects unsafe Markdown URLs (`400 UNSAFE_MARKDOWN_URL`).
- `PUT /api/v1/blogs/:id` (Protected + CSRF, author-only `403`) -> Updates article fields, tags, slug, and status.
- `PATCH /api/v1/blogs/:id/publish` (Protected + CSRF, author-only `403`) -> Transitions article between `DRAFT` and `PUBLISHED` (`publishedAt` set when published).
- `DELETE /api/v1/blogs/:id` (Protected + CSRF, author-only `403`) -> Deletes an article authored by the current user.

## Developer Discovery & Recommendations (`/api/v1/developers`)

- `GET /api/v1/developers` -> Database-backed paginated search and filtering across public developer profiles (`?q=...` matching name, username, skills, location, interests; `?skill=...`; `?location=...`; `?interest=...`; `?openToWork=true`; `?sort=relevance|recent|alphabetical`; `?page=1&limit=12`). Returns `{ developers, pagination, facets, sort }`, including top skills, featured project, and authenticated viewer's connection state.
- `GET /api/v1/developers/recommendations` (Protected) -> Returns deterministic, explainable peer recommendations (`401` if unauthenticated) scored across shared skills, complementary skills, shared interests, and mutual connections while excluding the current user, private profiles, and existing `ACCEPTED`, `PENDING`, or `DECLINED` connections.
- `POST /api/v1/connections/request` (Protected + CSRF) -> Sends a connection request (`{ recipientId }`) and records a persistent notification.

## Networking & Skill Endorsements (`/api/v1/connections`, `/api/v1/endorsements`)

- `GET /api/v1/connections` (Protected) -> Returns `{ accepted, incoming, sent }` with peer profile details and `mutualConnections` / `mutualCount`.
- `GET /api/v1/connections/mutual/:targetUserId` (Protected) -> Returns mutual accepted peers between the authenticated user and `:targetUserId`.
- `POST /api/v1/connections` (Protected + CSRF) -> Creates a pending connection request (blocks self-connection `400` and duplicate/reversed requests `409`).
- `PATCH /api/v1/connections/:id/accept` & `PATCH /api/v1/connections/:id/reject` (Protected + CSRF, recipient-only `403`) -> Accepts or rejects a pending incoming connection request.
- `DELETE /api/v1/connections/:id` (Protected + CSRF, participants-only `403`) -> Removes an accepted, pending, or declined connection.
- `POST /api/v1/endorsements` (Protected + CSRF) -> Endorses a connected developer's listed skill (`{ recipientId, skillId, note? }`), enforcing no self-endorsement (`403`), accepted connection required (`403`), valid recipient skill (`404`), and no duplicate endorsement (`409`).
- `DELETE /api/v1/endorsements/:id` (Protected + CSRF, endorser-only `403`) -> Removes the endorser's own endorsement and atomically decrements counts.

## Notifications & Personalized Dashboard (`/api/v1/notifications`, `/api/v1/dashboard`)

- `GET /api/v1/notifications` (Protected) -> Returns `{ notifications, unreadCount }` from PostgreSQL ordered newest-first (`?limit=40`), including actor profile metadata and deep-link `linkUrl`.
- `PATCH /api/v1/notifications/:id/read` (Protected + CSRF, recipient-only `403`) -> Marks a single persisted notification read, synchronizes other active sockets in `user:<id>`, and returns `{ notification, unreadCount }`.
- `PATCH /api/v1/notifications/read-all` (Protected + CSRF) -> Marks all unread notifications read for the authenticated user and emits `notification:read_all`.
- `GET /api/v1/dashboard` (Protected) -> Returns real PostgreSQL-computed `{ profileCompletion, stats, recentActivity, suggestedDevelopers, relevantArticles, recentProjects, recentArticles }`.

## Socket.IO Events (`/socket.io`)

- Handshake Auth: Requires valid `devconnect_session` HTTP-only JWT cookie or Bearer/auth token verified against `tokenVersion`; joins socket strictly to `user:<userId>`.
- Client -> Server: `notifications:resync` (requests immediate persisted unread sync after reconnect).
- Server -> Client: `presence:update` (`{ onlineCount, onlineUserIds }`), `notifications:sync` (`{ notifications, unreadCount }`), `notification:new` (`{ notification }`), `notification:read` (`{ id, unreadCount }`), `notification:read_all` (`{ unreadCount }`).

