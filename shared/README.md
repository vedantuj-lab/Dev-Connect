# DevConnect Pro — Shared (`@devconnect/shared`)

The `@devconnect/shared` workspace package holds framework-agnostic TypeScript domain contracts, Zod input validation schemas, profile completion scoring logic, and URL safety helpers consumed identically by both `@devconnect/client` and `@devconnect/server`.

---

## Contents (`shared/src/`)

| File | Purpose |
| :--- | :--- |
| `types.ts` | Shared interfaces (`AuthenticatedUser`, `FullDeveloperProfile`, `ProjectSummary`, `BlogArticleSummary`, `DeveloperDirectoryItem`, `ConnectionRecord`, `NotificationRecord`, `DashboardOverview`, `PlatformCapabilities`, etc.) |
| `validation.ts` | Zod schemas (`registerInputSchema`, `loginInputSchema`, `profileUpdateSchema`, `projectCreateSchema`, `blogPostInputSchema`, etc.), `calculateProfileCompletion()`, `extractMarkdownUrls()`, and `isSafeExternalUrl()` |
| `validation.test.ts` | Unit tests verifying schema bounds, URL protocol rejection (`javascript:`, `data:`, `vbscript:`), Markdown link extraction, and profile completion weights |
| `index.ts` | Barrel export entry point |

---

## Shared Validation Guarantees

- **Zero Drift Between Client & Server**: Forms on the client and request handlers on the server validate against the exact same Zod schemas.
- **Deterministic Profile Completion**: `calculateProfileCompletion()` evaluates headline, bio, location, avatar, GitHub URL, LinkedIn/website links, skills count, and interests count identically in UI progress bars and API/dashboard metrics.
- **Markdown XSS Defense-in-Depth**: Before persisting or rendering Markdown articles, `extractMarkdownUrls()` and `isSafeExternalUrl()` enforce `http://`, `https://`, or relative `/` URLs and reject dangerous schemes (`javascript:`, `vbscript:`, `data:`).

---

## Testing (from repo root)

```bash
npm run test:frontend   # Executes shared/src/validation.test.ts alongside client Vitest suites
npm run lint            # Verifies shared TypeScript types across client and server consumers
```
