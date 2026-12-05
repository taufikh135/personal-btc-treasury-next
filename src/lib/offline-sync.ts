import {
  getPendingMutations,
  getPendingOfflineTxs,
  queueOfflineMutation,
  removeOfflineMutation,
  removeOfflineTx,
  type OfflineMutation,
} from "./offline-db";

export function generateTempId(): number {
  return -(Date.now() * 100 + Math.floor(Math.random() * 100));
}

function replaceTempIdsInValue(
  value: unknown,
  idMap: Map<number, number>
): unknown {
  if (typeof value === "number" && value < 0 && idMap.has(value)) {
    return idMap.get(value);
  }
  if (Array.isArray(value)) {
    return value.map((v) => replaceTempIdsInValue(v, idMap));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = replaceTempIdsInValue(v, idMap);
    }
    return out;
  }
  return value;
}

function replaceTempIdsInUrl(url: string, idMap: Map<number, number>): string {
  let result = url;
  for (const [tempId, realId] of idMap.entries()) {
    result = result.replaceAll(String(tempId), String(realId));
  }
  return result;
}

export interface MutateOfflineOptions {
  entityId: number;
  label: string;
  method: "POST" | "PATCH" | "DELETE";
  url: string;
  body?: Record<string, unknown>;
  isCreate?: boolean;
  onOptimistic?: (tempId: number) => void;
}

export interface MutateOfflineResult {
  ok: boolean;
  offline: boolean;
  tempId?: number;
  data?: Record<string, unknown>;
  error?: string;
}

export async function mutateWithOfflineFallback(
  opts: MutateOfflineOptions
): Promise<MutateOfflineResult> {
  const tempId = opts.isCreate ? generateTempId() : undefined;

  const enqueueOffline = async (): Promise<MutateOfflineResult> => {
    const queueId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await queueOfflineMutation({
      queueId,
      createdAt: Date.now(),
      entityId: opts.entityId,
      label: opts.label,
      method: opts.method,
      url: opts.url,
      body: opts.body,
      tempId,
    });
    opts.onOptimistic?.(tempId ?? 0);
    return { ok: true, offline: true, tempId };
  };

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return enqueueOffline();
  }

  try {
    const res = await fetch(opts.url, {
      method: opts.method,
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      return {
        ok: false,
        offline: false,
        error:
          typeof json.error === "string"
            ? json.error
            : `Request failed (${res.status})`,
      };
    }
    return { ok: true, offline: false, data: json };
  } catch {
    // Network error / connection dropped -> queue offline
    return enqueueOffline();
  }
}

export async function syncAllOfflineQueues(): Promise<{
  syncedCount: number;
  remainingCount: number;
}> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const [txs, muts] = await Promise.all([
      getPendingOfflineTxs(),
      getPendingMutations(),
    ]);
    return { syncedCount: 0, remainingCount: txs.length + muts.length };
  }

  let syncedCount = 0;

  // 1. Sync legacy pendingTx store if any
  const pendingTxs = await getPendingOfflineTxs();
  if (pendingTxs.length > 0) {
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactions: pendingTxs.map((it) => ({
            entityId: it.entityId ?? 2,
            clientTxId: it.clientTxId,
            txType: it.txType,
            amountIdr: it.amountIdr,
            fromAccountId: it.fromAccountId,
            toAccountId: it.toAccountId,
            category: it.category,
            note: it.note,
            occurredAt: it.occurredAt,
          })),
        }),
      });
      if (res.ok) {
        for (const it of pendingTxs) {
          await removeOfflineTx(it.clientTxId);
          syncedCount++;
        }
      }
    } catch {
      // Retry on next online event
    }
  }

  // 2. Sync unified mutationQueue in strict FIFO order
  const mutations = (await getPendingMutations()).sort(
    (a, b) => a.createdAt - b.createdAt
  );
  const idMap = new Map<number, number>();

  for (const mut of mutations) {
    const resolvedUrl = replaceTempIdsInUrl(mut.url, idMap);
    const resolvedBody = mut.body
      ? (replaceTempIdsInValue(mut.body, idMap) as Record<string, unknown>)
      : undefined;

    try {
      const res = await fetch(resolvedUrl, {
        method: mut.method,
        headers: resolvedBody
          ? { "Content-Type": "application/json" }
          : undefined,
        body: resolvedBody ? JSON.stringify(resolvedBody) : undefined,
      });

      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { id?: unknown };
        if (mut.tempId !== undefined && typeof json.id === "number") {
          idMap.set(mut.tempId, json.id);
        }
        await removeOfflineMutation(mut.queueId);
        syncedCount++;
      } else if (res.status >= 400 && res.status < 500) {
        // Drop invalid/stale client mutation so it doesn't block the queue
        await removeOfflineMutation(mut.queueId);
      } else {
        // 5xx server error -> stop and retry later
        break;
      }
    } catch {
      // Network error -> stop and retry later
      break;
    }
  }

  const [remTxs, remMuts] = await Promise.all([
    getPendingOfflineTxs(),
    getPendingMutations(),
  ]);
  return {
    syncedCount,
    remainingCount: remTxs.length + remMuts.length,
  };
}

export type { OfflineMutation };
