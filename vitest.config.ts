import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'backend/test/**/*.test.ts'],
    exclude: ['packages/**', 'node_modules/**', 'dist/**', 'backend/dist/**'],
  },
});
