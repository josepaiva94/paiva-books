import type { UserConfig } from 'vite';

// The Three.js entry re-exports core and WebGL from one module. Resolve the
// core-only imports directly so Rollup can leave the renderer on demand.
export const exampleConfig = {
  plugins: [{
    name: 'three-core-imports',
    apply: 'build',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id !== 'three' || !importer?.includes('/packages/core/dist/PaivaBook-')) return;
      const module = await this.resolve(id, importer, { skipSelf: true });
      if (module?.id.endsWith('/three.module.js')) {
        return module.id.replace(/three\.module\.js$/, 'three.core.js');
      }
    },
  }],
  build: {
    target: 'esnext',
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.endsWith('/three/build/three.core.js')) return 'three-core';
        },
      },
    },
  },
} satisfies UserConfig;
