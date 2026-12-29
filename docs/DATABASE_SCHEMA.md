# DevConnect Pro — Database Schema & Migrations

DevConnect Pro uses **PostgreSQL** (hosted on **Neon** in production) managed via **Prisma ORM `6.19.0`**.

Schema source: [`server/prisma/schema.prisma`](../server/prisma/schema.prisma)

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o| Profile : "owns (1:1)"
    User ||--o{ OAuthAccount : "links"
    User ||--o{ UserSkill : "has"
    Skill ||--o{ UserSkill : "categorizes"
    User ||--o{ Project : "owns"
    User ||--o{ BlogPost : "authors"
    BlogPost }o--o{ BlogTag : "tagged with"
    User ||--o{ Connection : "requests (requesterId)"
    User ||--o{ Connection : "receives (recipientId)"
    User ||--o{ Endorsement : "gives (endorserId)"
    User ||--o{ Endorsement : "receives (recipientId)"
    Skill ||--o{ Endorsement : "endorsed for"
    User ||--o{ Notification : "receives (recipientId)"
    User ||--o{ Notification : "triggers (actorId)"
    User ||--o{ Activity : "logs"

    User {
        string id PK "cuid()"
        string email UK
        string passwordHash "Argon2id (nullable for OAuth)"
        boolean emailVerified
        int tokenVersion "Revocation counter"
        datetime lastLoginAt
        datetime createdAt
        datetime updatedAt
    }

    OAuthAccount {
        string id PK
        string userId FK
        string provider "github"
        string providerAccountId
        string accessToken
        string scope
    }

    Profile {
        string id PK
        string userId UK
        string username UK
        string displayName
        string headline
        string bio
        string location
        string[] interests
        string githubHandle
        string githubUrl
        string linkedinUrl
        string websiteUrl
        string avatarUrl
        string avatarPublicId
        boolean openToWork
        enum visibility "PUBLIC | PRIVATE"
        int endorsementCount
    }

    Skill {
        string id PK
        string name UK
        string slug UK
        string category
    }

    UserSkill {
        string id PK
        string userId FK
        string skillId FK
        int proficiency "1..5"
        int endorsementCount
    }

    Project {
        string id PK
        string ownerId FK
        string title
        string slug
        string summary
        string description
        string repositoryUrl
        string liveUrl
        string imageUrl
        string imagePublicId
        string[] techStack
        enum status "DRAFT | PUBLISHED | ARCHIVED"
        enum visibility "PUBLIC | PRIVATE"
        boolean featured
        string githubRepoId
    }

    BlogPost {
        string id PK
        string authorId FK
        string title
        string slug UK
        string excerpt
        string content "Markdown"
        int readingTimeMinutes
        enum status "DRAFT | PUBLISHED"
        datetime publishedAt
    }

    BlogTag {
        string id PK
        string name UK
        string slug UK
    }

    Connection {
        string id PK
        string requesterId FK
        string recipientId FK
        enum status "PENDING | ACCEPTED | DECLINED"
    }

    Endorsement {
        string id PK
        string endorserId FK
        string recipientId FK
        string skillId FK
        string note
    }

    Notification {
        string id PK
        string recipientId FK
        string actorId FK
        enum type "CONNECTION_REQUEST | CONNECTION_ACCEPTED | ENDORSEMENT | BLOG_PUBLISHED"
        string message
        boolean read
        datetime createdAt
    }

    Activity {
        string id PK
        string userId FK
        enum type "ActivityType"
        string entityType
        string entityId
        json metadata
        datetime createdAt
    }
```

---

## Models, Constraints & Integrity Guarantees

| Model | Purpose | Key Unique / Check Constraints | Key Performance Indexes |
| :--- | :--- | :--- | :--- |
| `User` | Core identity & session revocation | `email` unique | `createdAt` |
| `OAuthAccount` | Linked GitHub OAuth credentials | `(provider, providerAccountId)`, `(userId, provider)` | `userId` |
| `Profile` | Developer bio, links, Cloudinary avatar, visibility | `userId`, `username` | `(visibility, openToWork)`, `(visibility, createdAt)`, `(visibility, displayName)`, `(visibility, location)`, GIN/array search via migrations |
| `Skill` | Normalized technical skill catalog | `name`, `slug` | `category`, `name` |
| `UserSkill` | Developer skill proficiency & endorsement total | `(userId, skillId)` | `skillId` |
| `Project` | Portfolio items & imported GitHub repositories | `(ownerId, slug)`, `(ownerId, githubRepoId)` | `(ownerId, visibility)`, `(status, visibility)`, `featured` |
| `BlogPost` | Technical Markdown articles & drafts | `slug` | `(authorId, status)`, `(status, publishedAt)` |
| `BlogTag` | Topic tags (`_BlogPostToBlogTag` M:N join) | `name`, `slug` | Implicit join indexes |
| `Connection` | Directional peer connection lifecycle | `(requesterId, recipientId)` + SQL self-check & unordered active pair unique index (`20261227083000`) | `(recipientId, status)`, `(requesterId, status)` |
| `Endorsement` | Skill endorsement tied to an accepted connection | `(endorserId, recipientId, skillId)` + SQL self-endorsement check (`20261227083000`) | `recipientId`, `skillId` |
| `Notification` | Persistent notification history & unread status | Cascading deletes on actor/recipient | `(recipientId, read, createdAt)` |
| `Activity` | Developer audit & activity feed | Cascading delete on `userId` | `(userId, createdAt)` |

---

## Migration History (`server/prisma/migrations/`)

| Migration Folder | Summary |
| :--- | :--- |
| `20261227071500_init` | Initial schema creation for all 12 tables, enums, foreign keys, and base unique constraints. |
| `20261227073000_profiles_portfolios_cloudinary` | Adds `interests`, `avatarPublicId`, `imagePublicId`, and profile/project portfolio columns. |
| `20261227080000_developer_discovery_indexes` | Adds composite visibility/location/sort indexes and PostgreSQL GIN indexes for `interests` and `techStack` discovery queries. |
| `20261227083000_networking_endorsements_constraints` | Adds database-level `CHECK` constraints (`requesterId <> recipientId`, `endorserId <> recipientId`) and unordered active-pair uniqueness so reversed connection pairs cannot duplicate active relationships. |

### Running Migrations

```bash
# Generate TypeScript client types
npm run prisma:generate

# Apply all pending migrations to Neon PostgreSQL
npx prisma migrate deploy --schema=server/prisma/schema.prisma
```
