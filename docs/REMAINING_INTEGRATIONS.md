# Remaining Environment & Integration Setup

1. **PostgreSQL Connection (`DATABASE_URL`)**
   - `server/prisma/schema.prisma` (all 12 models), `server/prisma/migrations/20261227071500_init/migration.sql`, and Prisma Client v6.19.0 are generated and wired into `PrismaAuthRepository`.
   - Set `DATABASE_URL` in **Settings > Secrets** (or `.env`) pointing to a PostgreSQL 15+ instance, then apply the migration:
     ```bash
     npx prisma migrate deploy --schema=server/prisma/schema.prisma
     ```
   - Set a persistent `JWT_SECRET` in **Settings > Secrets** so sessions survive server restarts.

2. **GitHub OAuth 2.0 PKCE (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`)**
   - Register a GitHub OAuth App with the callback URLs:
     - Development: `<APP_URL>/api/v1/auth/github/callback`
     - Shared: `<SHARED_APP_URL>/api/v1/auth/github/callback`
   - Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in AI Studio **Settings > Secrets** (never exposed to frontend code).

3. **Cloudinary Signed Uploads**
   - Add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in **Settings > Secrets** to enable `POST /api/uploads/cloudinary-signature`.
