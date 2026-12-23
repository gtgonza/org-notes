import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.ts','src/**/*.d.ts','src/lib/editorTestSchema.ts'],
      reporter: ['text-summary'],
    },
  },
});
