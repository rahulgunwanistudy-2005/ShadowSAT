import type { KvDriver } from './driver.js';

/**
 * IndexedDB-backed driver for the browser. A single object store keyed by string.
 * Guarded so importing this module in a non-browser environment fails loudly only
 * when actually opened (Node tests use InMemoryKv instead).
 */
export class IndexedDbKv implements KvDriver {
  private dbPromise: Promise<IDBDatabase> | undefined;

  constructor(
    private readonly dbName = 'shadowsat',
    private readonly storeName = 'kv',
  ) {}

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDbKv requires a browser environment'));
    }
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(this.storeName)) {
          req.result.createObjectStore(this.storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
    });
    return this.dbPromise;
  }

  private async tx<T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(this.storeName, mode);
      const req = fn(tx.objectStore(this.storeName));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('indexedDB request failed'));
    });
  }

  async get(key: string): Promise<string | undefined> {
    const v = await this.tx<string | undefined>(
      'readonly',
      (s) => s.get(key) as IDBRequest<string | undefined>,
    );
    return v ?? undefined;
  }
  async set(key: string, value: string): Promise<void> {
    await this.tx('readwrite', (s) => s.put(value, key) as IDBRequest<IDBValidKey>);
  }
  async delete(key: string): Promise<void> {
    await this.tx('readwrite', (s) => s.delete(key) as unknown as IDBRequest<undefined>);
  }
  async keys(prefix: string): Promise<string[]> {
    const all = await this.tx<IDBValidKey[]>(
      'readonly',
      (s) => s.getAllKeys() as IDBRequest<IDBValidKey[]>,
    );
    return all
      .map((k) => String(k))
      .filter((k) => k.startsWith(prefix))
      .sort();
  }
  async clear(): Promise<void> {
    await this.tx('readwrite', (s) => s.clear() as unknown as IDBRequest<undefined>);
  }
}
