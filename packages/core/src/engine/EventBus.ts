export class EventBus<TEvents extends { [K in keyof TEvents]: unknown }> {
  private readonly listeners: {
    [K in keyof TEvents]?: Set<(payload: TEvents[K]) => void>;
  } = {};

  on<K extends keyof TEvents>(event: K, handler: (payload: TEvents[K]) => void): () => void {
    let set = this.listeners[event];
    if (!set) {
      set = new Set<(payload: TEvents[K]) => void>();
      this.listeners[event] = set;
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  off<K extends keyof TEvents>(event: K, handler: (payload: TEvents[K]) => void): void {
    this.listeners[event]?.delete(handler);
  }

  once<K extends keyof TEvents>(event: K, handler: (payload: TEvents[K]) => void): () => void {
    const wrapper = (payload: TEvents[K]) => {
      this.off(event, wrapper);
      handler(payload);
    };
    return this.on(event, wrapper);
  }

  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    const set = this.listeners[event];
    if (!set) return;
    for (const handler of [...set]) {
      handler(payload);
    }
  }

  clear(): void {
    for (const key of Object.keys(this.listeners) as Array<keyof TEvents>) {
      this.listeners[key]?.clear();
    }
  }
}
