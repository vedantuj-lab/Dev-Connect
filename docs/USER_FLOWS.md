# DevConnect Pro — User Flows & Interaction Diagrams

This document illustrates the end-to-end user journeys implemented across the DevConnect Pro frontend, Express API, PostgreSQL database, Cloudinary uploader, and Socket.IO notification hub.

---

## 1. Authentication & GitHub OAuth PKCE Flow

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant UI as Vercel SPA
    participant API as Railway Express API
    participant GH as GitHub OAuth 2.0
    participant DB as Neon PostgreSQL

    alt Email + Password Login / Registration
        Dev->>UI: Submit email, password (and name/username on register)
        UI->>API: POST /api/v1/auth/register or /login
        API->>API: Check rate limiter + Argon2id hash/verify
        API->>DB: Read/Write User + Profile + Activity
        API-->>UI: 200/201 + Set-Cookie(devconnect_session HttpOnly, devconnect_csrf) + { user, csrfToken }
        UI->>UI: Cache csrfToken in memory & redirect to /dashboard
    else GitHub OAuth PKCE Flow
        Dev->>UI: Click "Continue with GitHub"
        UI->>API: GET /api/v1/auth/github?mode=json
        API-->>UI: Set-Cookie(oauth_state_nonce HttpOnly) + { url (S256 code_challenge) }
        UI->>GH: Open popup window to GitHub authorization URL
        GH-->>API: Redirect /api/v1/auth/github/callback?code=...&state=...
        API->>GH: Exchange code + code_verifier for token (server-side)
        API->>DB: Upsert User + Profile + OAuthAccount
        API-->>UI: postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, FRONTEND_URL) + Set-Cookie
    end
```

---

## 2. Developer Profile, Skills & Cloudinary Avatar Flow

```mermaid
flowchart TD
    A["Open /profile/edit"] --> B["Edit displayName, headline, bio, location, links & interests"]
    B --> C{"Upload Avatar?"}
    C -- "Yes (File <= 2 MB)" --> D["POST /api/v1/profiles/me/avatar (multipart/form-data + X-CSRF-Token)"]
    D --> E["Server verifies file size <= 2 MB & PNG/JPEG/WebP/GIF magic bytes"]
    E --> F["Upload optimized image to Cloudinary (devconnect/avatars)"]
    F --> G["Save avatarUrl + avatarPublicId in Profile row"]
    C -- "No" --> H["PUT /api/v1/profiles/me"]
    H --> G
    G --> I["Recalculate dynamic Profile Completion % & refresh /profile"]
    A --> J["Add / Remove Skill -> POST / DELETE /api/v1/profiles/me/skills"]
```

---

## 3. Project Portfolio & Non-Destructive GitHub Import

1. **Create or Edit Project (`/portfolio`)**: Developer enters title, summary, Markdown description, technology stack pills, repository/live demo URLs, visibility (`PUBLIC`/`PRIVATE`), status (`DRAFT`/`PUBLISHED`/`ARCHIVED`), and optional project cover image (`POST /api/v1/projects/:id/image`, validated at <= 2 MB + magic bytes).
2. **Feature Toggle**: Clicking **Feature** calls `PATCH /api/v1/projects/:id/feature` (owner-only), surfacing the project in the developer's public profile card and directory showcase.
3. **GitHub Import**: Clicking **Import from GitHub** fetches public repositories via `GET /api/v1/github/repositories` and imports selected metadata via `POST /api/v1/projects/import-github` strictly as `DRAFT` + `PRIVATE` so the author curates details before publishing.

---

## 4. Technical Blogging & Secure Markdown Publishing

```mermaid
flowchart LR
    Start["/blogs/new or /blogs/:id/edit"] --> Write["Write Markdown + Tags + Summary in Split Editor/Preview"]
    Write --> Check["Shared URL safety check (rejects javascript:, data:, vbscript:)"]
    Check --> SaveDraft["Save as DRAFT -> POST/PUT /api/v1/blogs"]
    SaveDraft --> Private["Visible ONLY to author in My Drafts (GET /api/v1/blogs/:slug returns 403 to others)"]
    Write --> Publish["Publish -> PATCH /api/v1/blogs/:id/publish"]
    Publish --> Public["Visible in /blogs directory, tag filters, search (?q=), & author profile"]
    Public --> Render["Reader renders via react-markdown + remark-gfm + rehype-sanitize + rehype-highlight"]
```

---

## 5. Developer Discovery & Explainable Recommendations

1. **Paginated Database Search (`/discover`)**: Debounced search input queries `GET /api/v1/developers` (`?q=&skill=&location=&interest=&sort=relevance|recent|alphabetical&page=&limit=`). PostgreSQL executes indexed filtering and returns total page metadata without ever downloading the full user directory into the browser.
2. **Explainable Recommendations**: Authenticated users also receive peer suggestions (`GET /api/v1/developers/recommendations`) ranked with explicit reasons (*Shared skills*, *Complementary stack*, *Shared interests*, *Mutual connections*), excluding the current user, private profiles, and existing connections.

---

## 6. Connections, Skill Endorsements & Real-Time Notifications

```mermaid
sequenceDiagram
    actor Alex as Alex (Requester)
    participant API as Express + Prisma Transaction
    participant WS as Socket.IO Hub
    actor Priya as Priya (Recipient)

    Alex->>API: POST /api/v1/connections { recipientId: Priya }
    API->>API: Enforce no self-connect, no duplicate/reversed active pair
    API->>WS: Persist Notification(CONNECTION_REQUEST) & emit notification:new -> user:priya
    WS-->>Priya: Live toast + unread badge increments
    Priya->>API: PATCH /api/v1/connections/:id/accept (recipient-only)
    API->>WS: Persist Notification(CONNECTION_ACCEPTED) & emit -> user:alex
    Alex->>API: POST /api/v1/endorsements { recipientId: Priya, skillId }
    API->>API: Verify ACCEPTED connection exists & no duplicate endorsement
    API->>WS: Persist Notification(ENDORSEMENT) & emit -> user:priya
```

When either developer reconnects after temporary network loss, `useSocket.ts` automatically emits `notifications:resync` and invalidates notification/dashboard queries so the unread counter matches PostgreSQL state with zero duplicate entries.
