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

interface TreasuryOfflineDB {
  pendingTx: {
    key: string;
    value: OfflineTxItem;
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
    dbPromise = openDB<TreasuryOfflineDB>("btc-treasury-offline", 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("pendingTx")) {
          db.createObjectStore("pendingTx", { keyPath: "clientTxId" });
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

export async function setCachedDashboard(data: unknown) {
  const db = await getOfflineDb();
  await db.put("cachedState", {
    key: "dashboard",
    data,
    updatedAt: new Date().toISOString(),
  });
}

export async function getCachedDashboard<T>(): Promise<{
  data: T;
  updatedAt: string;
} | null> {
  const db = await getOfflineDb();
  const row = await db.get("cachedState", "dashboard");
  if (!row) return null;
  return { data: row.data as T, updatedAt: row.updatedAt };
}
