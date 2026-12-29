# DevConnect Pro — Firestore Security Specification

## 1. Data Invariants

1. **PII Isolation**: Private user emails and notification preferences live exclusively in `/userSettings/{userId}` and are readable/writable only by `request.auth.uid == userId`. Public `/developers/{developerId}` contains zero PII.
2. **Ownership Integrity**: Every resource creation must bind `uid`, `ownerId`, `authorId`, `requesterId`, `endorserId`, or `actorId` to `request.auth.uid`, and ownership fields are immutable on update.
3. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time`; `createdAt` is immutable on update.
4. **Connection State Machine**: Connections must start with `status == 'pending'`, involve two distinct participants, and only the `recipientId` can transition `pending -> accepted | declined`.
5. **No Self-Endorsement**: An endorsement's `endorserId` must equal `request.auth.uid` and differ from `recipientId`.
6. **Strict Schema Enforcement**: Every write requires `keys().hasAll(...) && keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, bounded string lengths, and bounded list sizes.

## 2. Dirty Dozen Attack Payloads

1. **Shadow Field Injection on Developer Profile (`create`)**: Adding `{ isAdmin: true }` or `{ role: "superadmin" }` alongside valid profile keys -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Project (`create`)**: Setting `ownerId: "victim-uid"` while authenticated as `"attacker-uid"` -> `PERMISSION_DENIED`.
3. **Unverified Email Write (`create`)**: Attempting to create a blog with `email_verified: false` -> `PERMISSION_DENIED`.
4. **PII Scraping on UserSettings (`get`/`list`)**: Authenticated user A reading `/userSettings/userB` or listing `/userSettings` -> `PERMISSION_DENIED`.
5. **Blanket List Scraping on Private Profiles (`list`)**: Listing `/developers` where `visibility == 'private'` for another user -> `PERMISSION_DENIED`.
6. **Draft Blog Exfiltration (`get`/`list`)**: Reading `/blogs/{id}` where `status == 'draft'` and `authorId != request.auth.uid` -> `PERMISSION_DENIED`.
7. **Connection Hijack (`create`)**: Creating a connection directly with `status: "accepted"` instead of `"pending"` -> `PERMISSION_DENIED`.
8. **Requester Self-Approval (`update`)**: Requester updating their own pending connection to `"accepted"` -> `PERMISSION_DENIED`.
9. **Terminal State Mutation (`update`)**: Updating a connection after it reached `"accepted"` or `"declined"` -> `PERMISSION_DENIED`.
10. **Self-Endorsement (`create`)**: Creating an endorsement where `endorserId == recipientId` -> `PERMISSION_DENIED`.
11. **Resource Poisoning (`create`/`update`)**: Passing a 200-character document ID or 50KB `bio` string -> `PERMISSION_DENIED`.
12. **Timestamp Backdating (`create`/`update`)**: Setting `createdAt` or `updatedAt` to a client-supplied past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
