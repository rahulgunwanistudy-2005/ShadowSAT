/**
 * Minimal async key-value driver. Values are opaque strings (the repository owns
 * (de)serialization) so the same storage contract works over an in-memory Map
 * (Node/tests) and IndexedDB (browser). Offline-first: no network in any driver.
 */
export interface KvDriver {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** All keys starting with `prefix`, in ascending order. */
  keys(prefix: string): Promise<string[]>;
  clear(): Promise<void>;
}
