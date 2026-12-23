import { paivaBooks } from '@paiva-books/core/vite';
import type { UserConfig } from 'vite';

export const exampleConfig = {
  plugins: [paivaBooks()],
  build: {
    target: 'esnext',
    manifest: true,
  },
} satisfies UserConfig;
