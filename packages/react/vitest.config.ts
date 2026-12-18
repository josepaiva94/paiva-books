import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    name: 'react',
    include: ['tests/**/*.test.tsx'],
    environment: 'happy-dom',
  },
});
