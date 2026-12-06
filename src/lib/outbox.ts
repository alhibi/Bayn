/**
 * A small, durable outbox for text messages that could not reach the server.
 *
 * It is deliberately IndexedDB rather than localStorage: the queue must be
 * transactional, per-account and large enough to survive an offline session
 * without blocking the UI thread. Rows are keyed by the same client id the
 * server uses for idempotent delivery, so flushing is safe to retry.
 */

export type OutboxState = 'queued' | 'sending' | 'failed' | 'sent';

export interface OutboxMessage {
  clientId: string;
  homeId: string;
  userId: string;
  body: string;
  createdAt: number;
  state: OutboxState;
  attempts: number;
  lastAttemptAt: number | null;
  error: string | null;
}

const DB_NAME = 'bayn-outbox';
const STORE = 'messages';
const VERSION = 1;

let database: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (database) return database;
  database = new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'clientId' });
        store.createIndex('byUser', 'userId');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return database;
}

/** Runs a read-only request and resolves to null if storage is unavailable. */
function read<T>(
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return openDatabase().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const transaction = db.transaction(STORE, 'readonly');
          const request = operation(transaction.objectStore(STORE));
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => resolve(null);
          transaction.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

/** Runs a write transaction; true means the transaction actually committed. */
function write(operation: (store: IDBObjectStore) => void): Promise<boolean> {
  return openDatabase().then(
    (db) =>
      new Promise<boolean>((resolve) => {
        if (!db) {
          resolve(false);
          return;
        }
        try {
          const transaction = db.transaction(STORE, 'readwrite');
          operation(transaction.objectStore(STORE));
          transaction.oncomplete = () => resolve(true);
          transaction.onerror = () => resolve(false);
          transaction.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      }),
  );
}

class Outbox {
  /** False when the browser has no usable IndexedDB (private mode, tests). */
  async available(): Promise<boolean> {
    return (await openDatabase()) !== null;
  }

  async put(message: OutboxMessage): Promise<boolean> {
    return write((store) => {
      store.put(message);
    });
  }

  async patch(clientId: string, patch: Partial<OutboxMessage>): Promise<boolean> {
    return write((store) => {
      const request = store.get(clientId);
      request.onsuccess = () => {
        const current = request.result as OutboxMessage | undefined;
        if (current) store.put({ ...current, ...patch, clientId });
      };
    });
  }

  async remove(clientId: string): Promise<boolean> {
    return write((store) => {
      store.delete(clientId);
    });
  }

  /** Queued rows for exactly one account, oldest first. */
  async list(homeId: string, userId: string): Promise<OutboxMessage[]> {
    const rows = await read<OutboxMessage[]>(
      (store) => store.getAll() as IDBRequest<OutboxMessage[]>,
    );
    if (!rows) return [];
    return rows
      .filter((row) => row.homeId === homeId && row.userId === userId && row.state !== 'sent')
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  /** Used when leaving a home or deleting the account. */
  async clearUser(userId: string): Promise<boolean> {
    return write((store) => {
      const request = store.getAll();
      request.onsuccess = () => {
        for (const row of request.result as OutboxMessage[]) {
          if (row.userId === userId) store.delete(row.clientId);
        }
      };
    });
  }
}

export const outbox = new Outbox();
