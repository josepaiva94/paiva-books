// Keep the Three.js renderer and geometry modules cacheable across demo rebuilds.
export const exampleBuild = {
  target: 'esnext',
  manifest: true,
  rollupOptions: {
    output: {
      manualChunks(id: string) {
        if (id.endsWith('/three/build/three.core.js')) return 'three-core';
        if (id.endsWith('/three/build/three.module.js')) return 'three-webgl';
      },
    },
  },
};
