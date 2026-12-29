import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: [
      'shared/src/**/*.test.ts',
      'client/src/**/*.test.{ts,tsx}',
      'firestore.rules.test.ts',
    ],
  },
});
