import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    target: 'es2022',
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      formats: ['es'],
      fileName: () => 'index.js',
    },
    rollupOptions: {
      external: ['vue', '@paiva-books/core', /^@paiva-books\/core\/.*/],
    },
    sourcemap: true,
  },
  plugins: [
    vue(),
    dts({
      tsconfigPath: './tsconfig.json',
      // Emit against the built package so declarations keep public core imports.
      compilerOptions: { paths: {} },
      entryRoot: 'src',
      include: ['src'],
    }),
  ],
});
