# DevConnect Pro — 7-Minute Internship Demonstration Walkthrough

**Target Duration:** 7:00  
**Demo Setup:** Prepare two browser contexts side by side (Browser Window A logged in as **Alex Rivera** — `alex@devconnect.dev`, and Browser Window B / Incognito logged in as **Priya Nair** — `priya@devconnect.dev`). Start both accounts seeded or registered cleanly so every live transition is visible.

---

## Segment Breakdown & Exact Timing

| Timestamp | Segment | Key Screens / Actions |
| :--- | :--- | :--- |
| **0:00 – 0:45** | 1. Problem & Solution Overview | Landing page (`/`) & stack pitch |
| **0:45 – 1:30** | 2. Authentication & Security | Register/Login (`/login`), HTTP-only cookie + CSRF, GitHub OAuth PKCE |
| **1:30 – 2:15** | 3. Developer Profiles | Public profile (`/profile`), completion bar, Cloudinary avatar, skills |
| **2:15 – 3:00** | 4. Project Showcase & GitHub Import | Portfolio (`/portfolio`), project CRUD, tech filter, featured toggle |
| **3:00 – 3:55** | 5. Technical Blogging & Markdown | Blog editor (`/blogs/new`), live preview, XSS safety, draft vs publish (`/blogs`) |
| **3:55 – 4:40** | 6. Developer Discovery & Recommendations | Directory (`/discover`), debounced search, filters, explainable peers |
| **4:40 – 5:45** | 7. Connections, Endorsements & Real-Time Notifications | Dual-window Alex <-> Priya request, accept, endorse skill, live Socket.IO bell |
| **5:45 – 6:30** | 8. Personalized Dashboard & System Architecture | Dashboard (`/dashboard`), Prisma schema & security boundaries |
| **6:30 – 7:00** | 9. Testing Verification & Cloud Deployment Readiness | Vitest/Jest results, CI workflow, Vercel/Railway/Neon/Cloudinary setup |

---

## Step-by-Step Presenter Script

### 0:00 – 0:45 | Problem & Solution
- **Screen:** Landing Page (`/`)
- **Talk Track:** "Developers scatter their work across GitHub repos, Medium blogs, resumes, and LinkedIn—making it hard to evaluate real engineering proof in one place. **DevConnect Pro** unifies verified project portfolios, technical Markdown writing, database-backed peer discovery, mutual connections, skill endorsements, and real-time notifications inside a cohesive TypeScript monorepo."

### 0:45 – 1:30 | Authentication & Session Security
- **Screen:** `/login` (Window A: `alex@devconnect.dev`, Window B: `priya@devconnect.dev`)
- **Actions:** Sign in as **Alex** in Window A and **Priya** in Window B. Show the GitHub OAuth PKCE button (`S256` code challenge).
- **Talk Track:** "Authentication uses Argon2id password hashing, HTTP-only JWT cookies with a PostgreSQL `tokenVersion` revocation counter, double-submit CSRF protection with `Origin` validation, and sliding-window rate limiting."

### 1:30 – 2:15 | Developer Profiles & Cloudinary Avatar
- **Screen:** Window A -> `/profile` -> `/profile/edit`
- **Actions:** Show Alex's completion score, update headline/interests, add a skill tag (e.g., `TypeScript` or `PostgreSQL`), and upload an optimized avatar (demonstrating <= 2 MB + magic-byte server validation stored in Cloudinary + PostgreSQL).
- **Talk Track:** "Each developer profile tracks skills, interests, links, featured work, and articles—with ownership enforcement ensuring users can only mutate their own records."

### 2:15 – 3:00 | Project Portfolio & GitHub Import
- **Screen:** Window A -> `/portfolio` -> `/projects/:id`
- **Actions:** Create or edit a project, toggle **Featured**, filter the portfolio by technology stack, and show the **Import from GitHub** panel (which imports metadata safely as `DRAFT` + `PRIVATE` so nothing publishes unexpectedly).

### 3:00 – 3:55 | Technical Blogging & Secure Markdown
- **Screen:** Window A -> `/blogs/new` -> `/blogs`
- **Actions:** Write an article with headings, fenced code block with syntax highlighting, and GFM list in the live split Markdown preview. Save first as a **Draft** (explain drafts stay private and return `403` to other users), then click **Publish** and view the rendered article on mobile-responsive typography. Highlight that `javascript:` / unsafe URLs are rejected server-side and sanitized via `rehype-sanitize`.

### 3:55 – 4:40 | Developer Discovery & Recommendations
- **Screen:** Window A -> `/discover`
- **Actions:** Search for `"Priya"` (debounced input), apply a skill or location filter, switch sort order (`relevance` -> `alphabetical`), and highlight the **Suggested Developers** panel showing explainable recommendation reasons (*shared skills*, *complementary stack*, *shared interests*, *mutual connections*). Note all filtering and pagination execute directly in PostgreSQL.

### 4:40 – 5:45 | Connections, Skill Endorsements & Real-Time Notifications (Dual Browser)
- **Screen:** Side-by-side Window A (`alex@devconnect.dev`) & Window B (`priya@devconnect.dev`)
- **Actions:**
  1. In **Window A (Alex)**, click **Connect** on Priya's card.
  2. Immediately watch **Window B (Priya)**'s notification bell unread badge increment in real time via Socket.IO room `user:<priyaId>`.
  3. Open Priya's `/connections` page (or bell dropdown), click **Accept**.
  4. Immediately watch **Window A (Alex)** receive the `"connection accepted"` real-time notification.
  5. In **Window A (Alex)**, open Priya's profile and **Endorse** one of Priya's skills (e.g., `PostgreSQL`). Show Priya receiving the live endorsement notification and updated endorsement count. Explain rules enforced in PostgreSQL transactions: no self-endorsements, no duplicate endorsements, and endorsements require an `ACCEPTED` connection.

### 5:45 – 6:30 | Personalized Dashboard & Architecture
- **Screen:** Window A -> `/dashboard` (briefly reference `docs/ARCHITECTURE.md` and `docs/DATABASE_SCHEMA.md`)
- **Talk Track:** "Alex's dashboard reconciles live PostgreSQL metrics—profile completion, project/article counts, connections, endorsements received, recent activity, suggested peers, and relevant articles. Notifications persist in PostgreSQL so offline events sync automatically on reconnect."

### 6:30 – 7:00 | Testing & Cloud Deployment Readiness
- **Screen:** Terminal or `docs/TESTING_REPORT.md` & `docs/DEPLOYMENT_GUIDE.md`
- **Talk Track:** "Everything is verified end-to-end across Vitest frontend/shared suites and Jest + Supertest API/integration suites, built via GitHub Actions CI, and configured for free-tier cloud deployment across Vercel (frontend), Railway (Express + Socket.IO), Neon PostgreSQL (Prisma migrations), and Cloudinary."
