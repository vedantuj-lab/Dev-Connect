# DevConnect Pro Technical & Security Audit Walkthrough

## Fixes Implemented
- **CSRF Origin Parsing Hardening** (`/server/src/middleware/csrf.ts`): Wrapped `new URL(originHeader)` in `try/catch` and enforced `http:` / `https:` schemes so malformed `Origin` headers (such as `null` or non-URL strings) return `403 CSRF_ORIGIN_MISMATCH` rather than triggering an uncaught `TypeError` (HTTP 500).
- **Socket.IO Origin Validation** (`/server/src/socket/index.ts`, `/server/src/lib/oauthHelpers.ts`): Replaced wildcard credentialed CORS (`origin: process.env['APP_URL'] || true`) with `isAllowedSocketOrigin()`, permitting only the configured `APP_URL` origin, localhost/127.0.0.1 HTTP development origins when `APP_URL` is unset, or non-browser WebSocket handshakes (which still require JWT authentication).
- **Express `/api` Origin Enforcement & Global JSON Error Handler** (`/server/src/app.ts`): Added cross-origin verification on `/api/*` using `isAllowedRequestOrigin()` and a 4-argument JSON error middleware converting malformed JSON `SyntaxError` payloads into `400 INVALID_JSON` and unexpected errors into structured `500 INTERNAL_ERROR` responses without stack traces.
- **Authenticated Cloudinary Upload Signature Endpoint** (`/server/src/routes/stageRoutes.ts`, `/client/src/lib/apiClient.ts`): Protected `POST /api/uploads/cloudinary-signature` with `requireAuth` and `requireCsrf`, enforced the `devconnect/` folder prefix, and updated `requestCloudinarySignature` to include CSRF headers.
- **GitHub OAuth Consistency & PKCE** (`/server/src/routes/githubOAuth.ts`, `/server/src/routes/v1Auth.ts`, `/server/src/lib/oauthHelpers.ts`): Shared environment-aware cookie attributes (`getCookieBaseOptions`), added PKCE (`S256` challenge/verifier) and rate limiting to `/auth/callback` and `/auth/github/callback`, and added CSRF + host-aware origin checks on legacy OAuth logout.
- **Frontend Portfolio & Account Settings Reliability** (`/client/src/lib/firestoreService.ts`, `/client/src/pages/ProjectPortfolioPage.tsx`, `/client/src/pages/AccountSettingsPage.tsx`): Added `updateProject()` for Firestore fallback edits, surfaced `featureMutation` and `deleteMutation` errors via `actionError`, and added error handling around GitHub OAuth disconnect.

---

# Security Summary

| Area | Control / Fix Applied | Status |
| :--- | :--- | :--- |
| Password Hashing | Argon2id (`hashPassword` / `verifyPassword`) with per-user salted hashes | Verified |
| JWT & Session Cookies | HS256 JWT with issuer/audience validation, `tokenVersion` server-side revocation, HTTP-only cookies | Verified |
| CSRF & Origin Validation | Double-submit cookie (`devconnect_csrf` / `X-CSRF-Token`) + safe `URL` origin parsing + `/api` CORS guard | Hardened & Verified |
| GitHub OAuth | Single-use HMAC/nonce state, PKCE `S256`, rate-limited callbacks, verified-email takeover protection | Hardened & Verified |
| Cloudinary Signatures & Uploads | Authenticated + CSRF-protected signature route, 2 MB byte limit, magic-byte MIME verification | Hardened & Verified |
| Markdown XSS Defense | `rehype-raw` removed / disallowed unsafe URLs rejected (`javascript:`, `data:`, `vbscript:`) + `rehype-sanitize` | Verified |
| Database Authorization | Owner checks across profile/project/blog updates & deletions; connection/endorsement transactions | Verified (repository contracts) |
| Socket.IO Realtime Auth | Strict origin allowlist + JWT/tokenVersion handshake auth + user-isolated rooms (`user:<id>`) | Hardened & Verified |
| Dependency Audit (`bun audit`) | 0 runtime advisories; 7 transitive dev/CLI advisories (3 high under `prisma@6.19.0 > @prisma/config > deepmerge-ts / effect`; 4 moderate `glob` / `minimatch` advisories under `jest` / `ts-jest` / `eslint` / `@firebase/eslint-plugin-security-rules`) | Documented |

## PoC Verification

All security controls were verified through Jest + Supertest proof-of-concept tests in `server/src/routes/auditSecurityAndIntegration.test.ts` and `server/src/routes/v1Auth.test.ts`:
1. **Malformed JSON Injection**: `POST /api/v1/auth/login` with invalid JSON returns HTTP `400` (`INVALID_JSON`) cleanly instead of leaking Express HTML errors.
2. **Malformed / Untrusted Origin & CSRF Bypass**: `POST /api/v1/auth/logout` with `Origin: not-a-valid-url` or `Origin: null` or `Origin: https://evil.example` returns HTTP `403` without throwing an unhandled URL `TypeError`.
3. **Unauthenticated Cloudinary Signature Access**: `POST /api/uploads/cloudinary-signature` without authentication returns `401 UNAUTHORIZED`; authenticated without CSRF header returns `403 CSRF_TOKEN_INVALID`; valid requests enforce `devconnect/<folder>`.
4. **Socket.IO Cross-Origin Check**: `isAllowedSocketOrigin('https://evil.example')` and `isAllowedSocketOrigin('null')` return `false`.
5. **Markdown Unsafe URL Rejection**: `BlogEditorPage` and `/api/v1/blogs` block `javascript:` URLs before saving or rendering.

## Security Limitations & Environment Notes
- `DATABASE_URL`, `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, and `CLOUDINARY_*` are unset in this sandbox; backend Supertest + Socket.IO tests verify Express/Zod/JWT/Argon2id/CSRF/authorization logic using in-memory repository implementations of the `Prisma*Repository` interfaces rather than a live PostgreSQL instance.
- In-memory sliding-window rate limiting and OAuth pending state maps reset on server restart; multi-instance horizontal scaling would require a shared Redis store.
- Transitive dev/CLI advisories under `prisma@6.19.0 > @prisma/config` (high) and `jest` / `ts-jest` / `eslint` / `@firebase/eslint-plugin-security-rules` (moderate) remain strictly outside production runtime bundles until upstream package majors are upgraded.
