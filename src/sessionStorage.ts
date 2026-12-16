import type { SupportedStorage } from '@supabase/supabase-js'

async function check(storage: SupportedStorage) {
  const key = 'drozdpartyfon-auth-probe-' + Math.random().toString(36).slice(2)
  await storage.setItem(key, '1')
  try {
    if (await storage.getItem(key) !== '1') throw new Error('Storage unavailable')
  } finally {
    await storage.removeItem(key)
  }
}

function openAuthDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('drozdpartyfon-auth', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('session')
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      request.onsuccess = () => request.result.close()
      reject(new Error('Auth storage blocked'))
    }
    request.onsuccess = () => resolve(request.result)
  })
}

function indexedStorage(db: IDBDatabase): SupportedStorage {
  function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('session', mode)
      const request = action(tx.objectStore('session'))
      // A successful request can still be rolled back before commit.
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? new Error('Auth storage transaction aborted'))
    })
  }
  return {
    async getItem(key) {
      return (await run('readonly', store => store.get(key))) ?? null
    },
    async setItem(key, value) {
      await run('readwrite', store => store.put(value, key))
    },
    async removeItem(key) {
      await run('readwrite', store => store.delete(key))
    },
  }
}

export async function sessionStorageForAuth(): Promise<SupportedStorage | undefined> {
  try {
    const storage = window.localStorage
    await check(storage)
    return storage
  } catch {
    // Some mobile browsers expose localStorage but reject writes.
  }
  let db: IDBDatabase | undefined
  try {
    db = await openAuthDatabase()
    const storage = indexedStorage(db)
    await check(storage)
    return storage
  } catch {
    db?.close()
    return undefined
  }
}
