import { defineConfig } from 'vitest/config';

// Kept apart from the unit tests because these need the Firestore emulator: `npm run test:rules`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
  },
});
