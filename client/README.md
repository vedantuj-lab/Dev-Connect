# DevConnect Pro — Client (`@devconnect/client`)

The frontend package implements the React 19 single-page application styled with Tailwind CSS v4 using deep navy backgrounds, graphite surfaces, electric blue accents, and muted violet highlights.

---

## Tech Stack

- **Framework**: React 19 + TypeScript + Vite 8
- **Routing**: React Router v7 (lazy-loaded route chunks)
- **Server State**: TanStack Query v5 (`@tanstack/react-query`)
- **UI & Session State**: Zustand v5 (`useAuthStore`, `useUiStore`)
- **Real-Time Client**: `socket.io-client` (`useSocket` hook with reconnect notification resync)
- **Markdown**: `react-markdown`, `remark-gfm`, `rehype-raw`, `rehype-sanitize`, `rehype-highlight`
- **Icons**: `lucide-react`
- **Testing**: Vitest + React Testing Library + JSDOM

---

## Directory Layout

```text
client/src/
├── App.tsx                 # Lazy-loaded route table (14 pages) + Public/Workspace layouts
├── components/
│   ├── auth/               # ProtectedRoute & GitHubOAuthButton
│   ├── providers/          # AppProviders (QueryClientProvider, AuthHydrator, SocketBridge)
│   └── ui/                 # MarkdownRenderer, NotificationBellDropdown, StateViews, Card, Badge
├── hooks/
│   └── useSocket.ts        # Authenticated Socket.IO lifecycle, reconnect sync, duplicate prevention
├── layouts/
│   ├── PublicLayout.tsx    # Public marketing & auth header/footer shell
│   └── WorkspaceLayout.tsx # Authenticated sidebar + topbar + notification bell + mobile nav
├── lib/
│   └── apiClient.ts        # Fetch wrapper with credentials, CSRF token header, and VITE_API_URL routing
├── pages/                  # 14 application views + unit/integration test suites
└── stores/
    ├── useAuthStore.ts     # Session state, CSRF token tracking, login/register/logout actions
    └── useUiStore.ts       # Unread notification reconciliation, toasts, modal state
```

---

## Application Routes

| Route | Page Component | Access |
| :--- | :--- | :--- |
| `/` | `LandingPage` | Public |
| `/register` | `RegisterPage` | Public |
| `/login` | `LoginPage` | Public |
| `/dashboard` | `DashboardPage` | Protected |
| `/profile` | `DeveloperProfilePage` | Protected (Own profile) |
| `/developers/:uid` | `DeveloperProfilePage` | Protected / Public profile view |
| `/profile/edit` | `EditProfilePage` | Protected |
| `/portfolio` | `ProjectPortfolioPage` | Protected |
| `/projects/:id` | `ProjectDetailPage` | Protected / Public project view |
| `/discover` | `DeveloperDiscoveryPage` | Protected |
| `/connections` | `ConnectionsPage` | Protected |
| `/blogs` | `TechnicalBlogsPage` | Protected / Public reading |
| `/blogs/new` | `BlogEditorPage` | Protected |
| `/blogs/:id` | `TechnicalBlogsPage` | Protected / Public article reader |
| `/blogs/:id/edit` | `BlogEditorPage` | Protected (Author only) |
| `/notifications` | `NotificationsPage` | Protected |
| `/settings` | `AccountSettingsPage` | Protected |

---

## Environment Variables (`client/.env.example`)

| Variable | Description | Required |
| :--- | :--- | :--- |
| `VITE_API_URL` | Base origin of the Railway API server (e.g., `https://<service>.up.railway.app`). Leave empty when frontend and backend share an origin. | Vercel split deployment only |

---

## Cross-Origin CSRF Handling (`apiClient.ts`)

When deployed to Vercel while the API runs on Railway, `document.cookie` on the Vercel domain cannot read `devconnect_csrf` cookies issued by the Railway domain. `apiClient.ts` caches the `csrfToken` returned in the JSON payload of `/api/v1/auth/register`, `/api/v1/auth/login`, and `/api/v1/auth/me` in memory (`memoryCsrfToken`) and sends it in the `X-CSRF-Token` header on every mutating request (`POST`, `PUT`, `PATCH`, `DELETE`) alongside `credentials: 'include'`.

---

## Scripts & Testing (from repo root)

```bash
npm run test:frontend   # Runs Vitest suites in client/ and shared/
npm run build           # Produces production SPA assets in dist/
```
