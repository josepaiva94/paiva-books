import type { PaivaBookEvents } from '../types/events';
import type { PaivaBookInstance } from '../types/options';
import type {
  PageAfterRenderHookContext,
  PageRenderHookContext,
  PaivaBookPlugin,
} from '../types/plugin';

export class PluginManager {
  private readonly plugins = new Map<string, PaivaBookPlugin>();

  register(plugin: PaivaBookPlugin, book: PaivaBookInstance): void {
    if (this.plugins.has(plugin.name)) {
      this.unregister(plugin.name, book);
    }
    this.plugins.set(plugin.name, plugin);
    void plugin.onInit?.(book);
  }

  unregister(name: string, book: PaivaBookInstance): void {
    const existing = this.plugins.get(name);
    if (!existing) return;
    this.plugins.delete(name);
    void existing.onDestroy?.(book);
  }

  getAll(): PaivaBookPlugin[] {
    return [...this.plugins.values()];
  }

  hasAfterRenderHooks(): boolean {
    for (const plugin of this.plugins.values()) {
      if (typeof plugin.onAfterPageRender === 'function') {
        return true;
      }
    }
    return false;
  }

  async runBeforePageRender(ctx: PageRenderHookContext): Promise<boolean> {
    for (const plugin of this.plugins.values()) {
      if (!plugin.onBeforePageRender) continue;
      await plugin.onBeforePageRender(ctx);
      if (ctx.cancel) return false;
    }
    return !ctx.cancel;
  }

  async runAfterPageRender(ctx: PageAfterRenderHookContext): Promise<void> {
    for (const plugin of this.plugins.values()) {
      if (!plugin.onAfterPageRender) continue;
      await plugin.onAfterPageRender(ctx);
    }
  }

  emitFlipStart(payload: PaivaBookEvents['flipStart']): void {
    for (const plugin of this.plugins.values()) {
      plugin.onFlipStart?.(payload);
    }
  }

  emitFlipEnd(payload: PaivaBookEvents['flipEnd']): void {
    for (const plugin of this.plugins.values()) {
      plugin.onFlipEnd?.(payload);
    }
  }

  emitPageChange(payload: PaivaBookEvents['pageChange']): void {
    for (const plugin of this.plugins.values()) {
      plugin.onPageChange?.(payload);
    }
  }

  clear(book: PaivaBookInstance): void {
    for (const plugin of this.plugins.values()) {
      void plugin.onDestroy?.(book);
    }
    this.plugins.clear();
  }
}
