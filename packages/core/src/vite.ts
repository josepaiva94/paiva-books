import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

// Only expose hooks used here. VitePress may use a different Vite server type.
type PaivaBooksPlugin = Pick<Plugin, 'name' | 'enforce' | 'resolveId' | 'outputOptions'> & {
  apply(config: { build?: { lib?: unknown } }, env: { command: string; isSsrBuild?: boolean }): boolean;
};

/** Keep Three's shared classes cacheable and the WebGL renderer on demand. */
export function paivaBooks(): PaivaBooksPlugin {
  const dist = dirname(fileURLToPath(import.meta.url)).replaceAll('\\', '/');
  let threeCore: string | undefined;

  return {
    name: 'paiva-books',
    apply(config, env) {
      return env.command === 'build' && !env.isSsrBuild && !config.build?.lib;
    },
    enforce: 'pre',
    async resolveId(id, importer) {
      // Only the engine uses core classes exclusively. Leave the lazy webgl
      // chunk and any Three.js imports in the host application untouched.
      if (id !== 'three' || !importer?.startsWith(dist + '/PaivaBook-')) return;
      const resolved = await this.resolve(id, importer, { skipSelf: true });
      if (!resolved || resolved.external || !resolved.id.endsWith('/three.module.js')) return;
      // Use the very same module that the installed three.module.js re-exports.
      const core = await this.resolve('./three.core.js', resolved.id, { skipSelf: true });
      if (!core || core.external) return;
      threeCore = core.id;
      // Rolldown already splits the renderer and needs the package entry's
      // side-effect metadata to remove Three entirely from state-only apps.
      if (!('rolldownVersion' in this.meta)) return threeCore;
    },
    outputOptions(options) {
      if (options.format !== 'es' || options.manualChunks || options.inlineDynamicImports) return;
      // Rolldown calls outputOptions before resolving the module graph.
      const isCore = (id: string) => id === threeCore;
      if ('rolldownVersion' in this.meta) {
        if ('codeSplitting' in options && options.codeSplitting != null) return;
        return { ...options, codeSplitting: { groups: [{ name: 'three-core', test: isCore }] } };
      }
      if (!threeCore || !this.getModuleInfo(threeCore)?.isIncluded) return;
      return { ...options, manualChunks: id => isCore(id) ? 'three-core' : undefined };
    },
  };
}
