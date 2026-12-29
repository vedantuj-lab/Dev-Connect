import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Firestore Rules Eight-Pillar Verification', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

  it('includes default-deny catch-all and strict validation helpers', () => {
    const content = fs.readFileSync(rulesPath, 'utf8');
    expect(content).toContain("rules_version = '2';");
    expect(content).toContain('match /{document=**}');
    expect(content).toContain('allow read, write: if false;');
    expect(content).toContain('function isValidId(id)');
    expect(content).toContain('function isVerifiedUser()');
    expect(content).toContain('isValidDeveloperProfile');
    expect(content).toContain('isValidUserSettings');
    expect(content).toContain('isValidPortfolioProject');
    expect(content).toContain('isValidTechnicalBlog');
    expect(content).toContain('isValidConnection');
    expect(content).toContain('isValidEndorsement');
    expect(content).toContain('isValidNotification');
  });

  it('isolates PII in userSettings and blocks blanket list reads', () => {
    const content = fs.readFileSync(rulesPath, 'utf8');
    expect(content).toContain('match /userSettings/{userId}');
    expect(content).toContain('allow get: if isValidId(userId) && isOwner(userId);');
    expect(content).not.toMatch(/allow\s+(read|list)\s*:\s*if\s+isSignedIn\(\)\s*;/);
  });

  it('enforces immutable ownership and server timestamps across collections', () => {
    const content = fs.readFileSync(rulesPath, 'utf8');
    expect(content).toContain('incoming().createdAt == request.time');
    expect(content).toContain('incoming().updatedAt == request.time');
    expect(content).toContain('incoming().createdAt == existing().createdAt');
    expect(content).toContain('data.endorserId != data.recipientId');
  });
});
