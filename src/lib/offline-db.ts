import { openDB, type IDBPDatabase } from "idb";

export interface OfflineTxItem {
  entityId?: number;
  clientTxId: string;
  txType:
    | "SPEND"
    | "RESTORE_PEG"
    | "TRANSFER"
    | "INCOME"
    | "EXPENSE"
    | "CROSS_BOOK_TRANSFER";
  amountIdr: number;
  fromAccountId?: number;
  toAccountId?: number;
  category?: string;
  note?: string;
  occurredAt: string;
  status: "PENDING" | "FAILED";
}

export interface OfflineMutation {
  queueId: string;
  createdAt: number;
  entityId: number;
  label: string;
  method: "POST" | "PATCH" | "DELETE";
  url: string;
  body?: Record<string, unknown>;
  tempId?: number;
}

interface TreasuryOfflineDB {
  pendingTx: {
    key: string;
    value: OfflineTxItem;
  };
  mutationQueue: {
    key: string;
    value: OfflineMutation;
  };
  cachedState: {
    key: string;
    value: { key: string; data: unknown; updatedAt: string };
  };
}

let dbPromise: Promise<IDBPDatabase<TreasuryOfflineDB>> | null = null;

function getOfflineDb() {
  if (typeof window === "undefined") {
    throw new Error("IndexedDB only available in browser");
  }
  if (!dbPromise) {
    dbPromise = openDB<TreasuryOfflineDB>("btc-treasury-offline", 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("pendingTx")) {
          db.createObjectStore("pendingTx", { keyPath: "clientTxId" });
        }
        if (!db.objectStoreNames.contains("mutationQueue")) {
          db.createObjectStore("mutationQueue", { keyPath: "queueId" });
        }
        if (!db.objectStoreNames.contains("cachedState")) {
          db.createObjectStore("cachedState", { keyPath: "key" });
        }
      },
    });
  }
  return dbPromise;
}

export async function queueOfflineTx(tx: OfflineTxItem) {
  const db = await getOfflineDb();
  await db.put("pendingTx", tx);
}

export async function getPendingOfflineTxs(): Promise<OfflineTxItem[]> {
  const db = await getOfflineDb();
  return db.getAll("pendingTx");
}

export async function removeOfflineTx(clientTxId: string) {
  const db = await getOfflineDb();
  await db.delete("pendingTx", clientTxId);
}

export async function setCachedDashboard(data: unknown, entityId?: number) {
  const db = await getOfflineDb();
  const key = entityId ? `dashboard:${entityId}` : "dashboard";
  await db.put("cachedState", {
    key,
    data,
    updatedAt: new Date().toISOString(),
  });
}

export async function getCachedDashboard<T>(entityId?: number): Promise<{
  data: T;
  updatedAt: string;
} | null> {
  const db = await getOfflineDb();
  if (entityId) {
    const byEntity = await db.get("cachedState", `dashboard:${entityId}`);
    if (byEntity) {
      return { data: byEntity.data as T, updatedAt: byEntity.updatedAt };
    }
  }
  const row = await db.get("cachedState", "dashboard");
  if (!row) return null;
  return { data: row.data as T, updatedAt: row.updatedAt };
}

export async function queueOfflineMutation(mut: OfflineMutation) {
  const db = await getOfflineDb();
  await db.put("mutationQueue", mut);
}

export async function getPendingMutations(): Promise<OfflineMutation[]> {
  const db = await getOfflineDb();
  return db.getAll("mutationQueue");
}

export async function removeOfflineMutation(queueId: string) {
  const db = await getOfflineDb();
  await db.delete("mutationQueue", queueId);
}
