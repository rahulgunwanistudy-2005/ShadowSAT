import type { KvDriver } from './driver.js';

/** In-memory driver for Node and tests. Deterministic key ordering. */
export class InMemoryKv implements KvDriver {
  private readonly map = new Map<string, string>();

  get(key: string): Promise<string | undefined> {
    return Promise.resolve(this.map.get(key));
  }
  set(key: string, value: string): Promise<void> {
    this.map.set(key, value);
    return Promise.resolve();
  }
  delete(key: string): Promise<void> {
    this.map.delete(key);
    return Promise.resolve();
  }
  keys(prefix: string): Promise<string[]> {
    return Promise.resolve([...this.map.keys()].filter((k) => k.startsWith(prefix)).sort());
  }
  clear(): Promise<void> {
    this.map.clear();
    return Promise.resolve();
  }

  /** Test/debug helper: corrupt a stored value in place. */
  _poke(key: string, value: string): void {
    this.map.set(key, value);
  }
}
