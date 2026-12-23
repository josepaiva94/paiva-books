import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import dts from 'vite-plugin-dts';

const __dirname = dirname(fileURLToPath(import.meta.url));

function copyThemeCss(): Plugin {
  return {
    name: 'copy-theme-css',
    closeBundle() {
      const srcPath = resolve(__dirname, 'src/ui/styles/theme.css');
      const outPath = resolve(__dirname, 'dist/theme.css');
      mkdirSync(dirname(outPath), { recursive: true });
      copyFileSync(srcPath, outPath);
    },
  };
}

export default defineConfig({
  build: {
    // Let the application lower class fields and optional chains for its own browsers.
    target: 'es2022',
    lib: {
      entry: {
        index: resolve(__dirname, 'src/index.ts'),
        element: resolve(__dirname, 'src/element.ts'),
        'adapters/pdf/index': resolve(__dirname, 'src/adapters/pdf/index.ts'),
        'adapters/images/index': resolve(__dirname, 'src/adapters/images/index.ts'),
        'adapters/html/index': resolve(__dirname, 'src/adapters/html/index.ts'),
        'ui/index': resolve(__dirname, 'src/ui/index.ts'),
        vite: resolve(__dirname, 'src/vite.ts'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external: ['three', /^three\/.*/, 'pdfjs-dist', /^pdfjs-dist\/.*/, 'node:url', 'node:path'],
    },
    sourcemap: true,
  },
  plugins: [
    dts({
      tsconfigPath: './tsconfig.json',
      entryRoot: 'src',
      include: ['src'],
      exclude: ['tests/**'],
    }),
    copyThemeCss(),
  ],
});
