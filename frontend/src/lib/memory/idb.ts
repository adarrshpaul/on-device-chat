/** Minimal IndexedDB helpers (one object store per database, out-of-line keys). */
export function openStore(dbName: string, store: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error(`cannot open ${dbName}`));
  });
}
function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode); const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r.result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
  });
}
export async function idbGet<T>(dbName: string, store: string, key: string): Promise<T | undefined> {
  const db = await openStore(dbName, store); try { return (await tx(db, store, "readonly", (s) => s.get(key))) as T | undefined; } finally { db.close(); }
}
export async function idbPut(dbName: string, store: string, key: string, value: unknown): Promise<void> {
  const db = await openStore(dbName, store); try { await tx(db, store, "readwrite", (s) => s.put(value, key)); } finally { db.close(); }
}
export async function idbDelete(dbName: string, store: string, key: string): Promise<void> {
  const db = await openStore(dbName, store); try { await tx(db, store, "readwrite", (s) => s.delete(key)); } finally { db.close(); }
}
export async function idbAll<T>(dbName: string, store: string): Promise<Array<{ key: string; value: T }>> {
  const db = await openStore(dbName, store);
  try {
    const keys = (await tx(db, store, "readonly", (s) => s.getAllKeys())) as IDBValidKey[];
    const vals = (await tx(db, store, "readonly", (s) => s.getAll())) as T[];
    return keys.map((k, i) => ({ key: String(k), value: vals[i] }));
  } finally { db.close(); }
}
/** "deleted" when IndexedDB confirms; "blocked" when an open connection still holds it after timeoutMs. */
export function deleteDatabase(name: string, timeoutMs = 3000): Promise<"deleted" | "blocked" | "error"> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve("deleted");
    const r = indexedDB.deleteDatabase(name);
    const t = setTimeout(() => resolve("blocked"), timeoutMs);
    r.onsuccess = () => { clearTimeout(t); resolve("deleted"); };
    r.onerror = () => { clearTimeout(t); resolve("error"); };
  });
}
