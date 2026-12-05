"use client";

import { useState } from "react";
import type { LedgerTransaction, TreasuryOverview } from "@/types/treasury";
import {
  formatDateSectionLabel,
  formatDateTime,
  formatIdr,
  getLocalDateKey,
  toLocalDateTimeInput,
} from "@/lib/format";
import type { OfflineTxItem } from "@/lib/offline-db";
import { mutateWithOfflineFallback } from "@/lib/offline-sync";
import { GoalsView } from "./GoalsView";
import { BillsView } from "./BillsView";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  ChevronRight,
  CloudOff,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Target,
  Trash2,
  User,
  X,
} from "lucide-react";

type EntityTxType =
  | "EXPENSE"
  | "INCOME"
  | "TRANSFER"
  | "CROSS_BOOK_TRANSFER";

interface EntityLedgerViewProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  isOnline: boolean;
  pendingOffline: OfflineTxItem[];
  onRefresh: () => Promise<void>;
  onSyncOffline: () => Promise<void>;
  onOptimistic?: (updater: (prev: TreasuryOverview) => TreasuryOverview) => void;
  onGoAccountTab: () => void;
}

function applyTxBalanceDelta(
  accounts: TreasuryOverview["accounts"],
  txType: string,
  amountIdr: number,
  fromAccountId: number | null | undefined,
  toAccountId: number | null | undefined,
  sign: 1 | -1
) {
  const delta = amountIdr * sign;
  return accounts.map((acc) => {
    let change = 0;
    if (
      (txType === "EXPENSE" ||
        txType === "SPEND" ||
        txType === "TRANSFER" ||
        txType === "CROSS_BOOK_TRANSFER") &&
      fromAccountId === acc.id
    ) {
      change -= delta;
    }
    if (
      (txType === "INCOME" ||
        txType === "RESTORE_PEG" ||
        txType === "TRANSFER") &&
      toAccountId === acc.id
    ) {
      change += delta;
    }
    return change === 0 ? acc : { ...acc, balanceIdr: acc.balanceIdr + change };
  });
}

const TX_OPTIONS: Array<{ id: EntityTxType; label: string }> = [
  { id: "EXPENSE", label: "Pengeluaran" },
  { id: "INCOME", label: "Pemasukan" },
  { id: "TRANSFER", label: "Transfer" },
  { id: "CROSS_BOOK_TRANSFER", label: "Antar Buku Kas" },
];

export function EntityLedgerView({
  data,
  privacyBlur,
  isOnline,
  pendingOffline,
  onRefresh,
  onSyncOffline,
  onOptimistic,
  onGoAccountTab,
}: EntityLedgerViewProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const entity = data.activeEntity;
  const entitySummary = data.entities.find((e) => e.id === entity.id);
  const totalCash = data.accounts.reduce((s, a) => s + a.balanceIdr, 0);

  const otherBooks = data.entities.filter(
    (e) => e.kind !== "TREASURY" && e.id !== entity.id
  );

  const [showGoals, setShowGoals] = useState(false);
  const [showBills, setShowBills] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [txType, setTxType] = useState<EntityTxType>("EXPENSE");
  const [amountIdr, setAmountIdr] = useState("");
  const [occurredAt, setOccurredAt] = useState(() => toLocalDateTimeInput());
  const [fromAccountId, setFromAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );
  const [toAccountId, setToAccountId] = useState<number>(
    data.accounts[1]?.id ?? data.accounts[0]?.id ?? 0
  );
  const [targetEntityId, setTargetEntityId] = useState<number>(
    otherBooks[0]?.id ?? 0
  );
  const [targetCrossAccountId, setTargetCrossAccountId] = useState<number>(
    () =>
      data.allAccounts.find((a) => a.entityId === (otherBooks[0]?.id ?? 0))
        ?.id ?? 0
  );
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");

  // Edit / Delete Transaction Modal State
  const [editingTx, setEditingTx] = useState<LedgerTransaction | null>(null);
  const [editTxType, setEditTxType] = useState<"EXPENSE" | "INCOME" | "TRANSFER">("EXPENSE");
  const [editAmount, setEditAmount] = useState("");
  const [editOccurredAt, setEditOccurredAt] = useState("");
  const [editFromId, setEditFromId] = useState<number>(0);
  const [editToId, setEditToId] = useState<number>(0);
  const [editCategory, setEditCategory] = useState("");
  const [editNote, setEditNote] = useState("");
  const [confirmDeleteTx, setConfirmDeleteTx] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editMsg, setEditMsg] = useState("");

  // Search & Filter History
  const [searchQuery, setSearchQuery] = useState("");
  const [filterPocketId, setFilterPocketId] = useState<number | "ALL">("ALL");
  const [filterTxKind, setFilterTxKind] = useState<
    "ALL" | "EXPENSE" | "INCOME" | "TRANSFER"
  >("ALL");

  const accountMap = new Map(data.allAccounts.map((a) => [a.id, a.name]));

  const targetBookAccounts = data.allAccounts.filter(
    (a) => a.entityId === targetEntityId
  );

  const filteredCategories = data.categories.filter((c) => {
    if (txType === "EXPENSE")
      return c.kind === "EXPENSE" || c.kind === "BOTH";
    if (txType === "INCOME") return c.kind === "INCOME" || c.kind === "BOTH";
    return true;
  });

  async function handleSubmitTx(e: React.FormEvent) {
    e.preventDefault();
    const idrNum = Number(amountIdr);
    if (!idrNum || idrNum <= 0) return;

    setSubmitting(true);
    setMsg("");
    const clientTxId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const needsFrom =
      txType === "EXPENSE" ||
      txType === "TRANSFER" ||
      txType === "CROSS_BOOK_TRANSFER";
    const resolvedToAccountId =
      txType === "CROSS_BOOK_TRANSFER" ? targetCrossAccountId : toAccountId;
    const needsTo =
      txType === "INCOME" ||
      txType === "TRANSFER" ||
      txType === "CROSS_BOOK_TRANSFER";

    const occurredIso = occurredAt
      ? new Date(occurredAt).toISOString()
      : new Date().toISOString();

    const payloadTx = {
      entityId: entity.id,
      clientTxId,
      txType,
      amountIdr: idrNum,
      fromAccountId: needsFrom ? fromAccountId : undefined,
      toAccountId: needsTo ? resolvedToAccountId : undefined,
      category: category || undefined,
      note: note || undefined,
      occurredAt: occurredIso,
    };

    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Catat ${txType}: ${formatIdr(idrNum)}`,
        method: "POST",
        url: "/api/transactions",
        body: payloadTx,
        isCreate: true,
        onOptimistic: (tempId) => {
          onOptimistic?.((prev) => {
            const nextAccounts = applyTxBalanceDelta(
              prev.accounts,
              txType,
              idrNum,
              payloadTx.fromAccountId,
              payloadTx.toAccountId,
              1
            );
            const optimisticTx: LedgerTransaction = {
              id: tempId,
              entityId: entity.id,
              clientTxId,
              txType,
              amountIdr: idrNum,
              amountUsd: null,
              amountBtc: null,
              fxRateUsed: null,
              fromAccountId: payloadTx.fromAccountId ?? null,
              toAccountId: payloadTx.toAccountId ?? null,
              category: category || null,
              note: note || null,
              occurredAt: occurredIso,
            };
            return {
              ...prev,
              accounts: nextAccounts,
              transactions: [optimisticTx, ...prev.transactions],
            };
          });
        },
      });
      if (!result.ok) throw new Error(result.error ?? "Gagal mencatat transaksi");

      setAmountIdr("");
      setCategory("");
      setNote("");
      setShowCreateModal(false);
      if (result.offline) {
        await onSyncOffline();
      } else {
        await onRefresh();
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSubmitting(false);
    }
  }

  function openEditTx(tx: LedgerTransaction) {
    setEditingTx(tx);
    setConfirmDeleteTx(false);
    setEditMsg("");
    const mappedType =
      tx.txType === "INCOME" || tx.txType === "RESTORE_PEG"
        ? "INCOME"
        : tx.txType === "TRANSFER"
          ? "TRANSFER"
          : "EXPENSE";
    setEditTxType(mappedType);
    setEditAmount(String(tx.amountIdr));
    setEditOccurredAt(toLocalDateTimeInput(new Date(tx.occurredAt)));
    setEditFromId(tx.fromAccountId ?? data.accounts[0]?.id ?? 0);
    setEditToId(tx.toAccountId ?? data.accounts[0]?.id ?? 0);
    setEditCategory(tx.category ?? "");
    setEditNote(tx.note ?? "");
  }

  async function handleSaveEditTx(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx) return;
    const amt = Number(editAmount);
    if (!amt || amt <= 0) return;
    setSavingEdit(true);
    setEditMsg("");
    const editPayload = {
      id: editingTx.id,
      txType: editTxType,
      amountIdr: amt,
      fromAccountId:
        editTxType === "EXPENSE" || editTxType === "TRANSFER"
          ? editFromId
          : null,
      toAccountId:
        editTxType === "INCOME" || editTxType === "TRANSFER"
          ? editToId
          : null,
      category:
        editTxType === "EXPENSE" || editTxType === "INCOME"
          ? editCategory || null
          : null,
      note: editNote || null,
      occurredAt: editOccurredAt
        ? new Date(editOccurredAt).toISOString()
        : undefined,
    };
    const oldTx = editingTx;
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Edit ${editTxType}: ${formatIdr(amt)}`,
        method: "PATCH",
        url: "/api/transactions",
        body: editPayload,
        onOptimistic: () => {
          onOptimistic?.((prev) => {
            const reverted = applyTxBalanceDelta(
              prev.accounts,
              oldTx.txType,
              oldTx.amountIdr,
              oldTx.fromAccountId,
              oldTx.toAccountId,
              -1
            );
            const nextAccounts = applyTxBalanceDelta(
              reverted,
              editTxType,
              amt,
              editPayload.fromAccountId,
              editPayload.toAccountId,
              1
            );
            return {
              ...prev,
              accounts: nextAccounts,
              transactions: prev.transactions.map((t) =>
                t.id === oldTx.id
                  ? {
                      ...t,
                      txType: editTxType,
                      amountIdr: amt,
                      fromAccountId: editPayload.fromAccountId,
                      toAccountId: editPayload.toAccountId,
                      category: editPayload.category,
                      note: editPayload.note,
                      occurredAt: editPayload.occurredAt ?? t.occurredAt,
                    }
                  : t
              ),
            };
          });
        },
      });
      if (!result.ok) throw new Error(result.error ?? "Gagal mengubah transaksi");
      setEditingTx(null);
      if (result.offline) {
        await onSyncOffline();
      } else {
        await onRefresh();
      }
    } catch (err) {
      setEditMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteTx() {
    if (!editingTx) return;
    setSavingEdit(true);
    setEditMsg("");
    const oldTx = editingTx;
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Hapus transaksi ${formatIdr(oldTx.amountIdr)}`,
        method: "DELETE",
        url: "/api/transactions",
        body: { id: oldTx.id },
        onOptimistic: () => {
          onOptimistic?.((prev) => {
            const nextAccounts = applyTxBalanceDelta(
              prev.accounts,
              oldTx.txType,
              oldTx.amountIdr,
              oldTx.fromAccountId,
              oldTx.toAccountId,
              -1
            );
            return {
              ...prev,
              accounts: nextAccounts,
              transactions: prev.transactions.filter((t) => t.id !== oldTx.id),
            };
          });
        },
      });
      if (!result.ok) throw new Error(result.error ?? "Gagal menghapus transaksi");
      setEditingTx(null);
      setConfirmDeleteTx(false);
      if (result.offline) {
        await onSyncOffline();
      } else {
        await onRefresh();
      }
    } catch (err) {
      setEditMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingEdit(false);
    }
  }

  if (showGoals) {
    return (
      <GoalsView
        data={data}
        privacyBlur={privacyBlur}
        onRefresh={onRefresh}
        onSyncOffline={onSyncOffline}
        onOptimistic={onOptimistic}
        onBack={() => setShowGoals(false)}
      />
    );
  }

  if (showBills) {
    return (
      <BillsView
        data={data}
        privacyBlur={privacyBlur}
        onRefresh={onRefresh}
        onSyncOffline={onSyncOffline}
        onOptimistic={onOptimistic}
        onBack={() => setShowBills(false)}
      />
    );
  }

  const totalGoalsAllocated = data.goals
    .filter((g) => g.includeInNetWorth)
    .reduce((s, g) => s + g.currentAmountIdr, 0);
  const unpaidBills = data.bills.filter((b) => b.status === "UNPAID");
  const totalUnpaidBills = unpaidBills.reduce((s, b) => s + b.amountIdr, 0);

  return (
    <div className="space-y-4 pb-16">
      {pendingOffline.length > 0 && (
        <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <div className="flex items-center gap-2">
            <CloudOff className="h-4 w-4 shrink-0" />
            <span>{pendingOffline.length} transaksi menunggu sinkronisasi</span>
          </div>
          {isOnline && (
            <button
              type="button"
              onClick={onSyncOffline}
              className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white"
            >
              <RefreshCw className="h-3 w-3" /> Sync
            </button>
          )}
        </div>
      )}

      {/* Entity Summary Card */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {entity.kind === "BUSINESS" ? (
              <Briefcase className="h-4 w-4 text-emerald-600" />
            ) : (
              <User className="h-4 w-4 text-indigo-600" />
            )}
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {entity.kind === "BUSINESS"
                ? "Buku Kas Bisnis"
                : "Buku Kas Pribadi"}
            </span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
              entity.includeInPeg
                ? "bg-indigo-100 text-indigo-700"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {entity.includeInPeg ? "Ikut 1:1 Peg" : "Non-Peg"}
          </span>
        </div>

        <p className="mt-3 text-xs text-slate-500">Net Worth {entity.name}</p>
        <p
          className={`mt-1 font-mono text-3xl font-bold text-slate-900 ${blurCls}`}
        >
          {formatIdr(entitySummary?.netWorthIdr ?? totalCash)}
        </p>

        <div className="mt-4 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-3 text-xs">
          <div>
            <p className="text-[10px] text-slate-500">Kas</p>
            <p className={`font-mono text-[11px] font-semibold text-slate-800 ${blurCls}`}>
              {formatIdr(totalCash, true)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-indigo-600">Goals</p>
            <p className={`font-mono text-[11px] font-semibold text-indigo-600 ${blurCls}`}>
              {formatIdr(totalGoalsAllocated, true)}
            </p>
          </div>
          <div>
            <p className="flex items-center gap-0.5 text-[10px] text-emerald-600">
              <ArrowDownLeft className="h-3 w-3" /> Piutang
            </p>
            <p
              className={`font-mono text-[11px] font-semibold text-emerald-600 ${blurCls}`}
            >
              {formatIdr(entitySummary?.totalReceivableIdr ?? 0, true)}
            </p>
          </div>
          <div className="text-right">
            <p className="inline-flex items-center gap-0.5 text-[10px] text-rose-500">
              <ArrowUpRight className="h-3 w-3" /> Utang
            </p>
            <p className={`font-mono text-[11px] font-semibold text-rose-600 ${blurCls}`}>
              {formatIdr(entitySummary?.totalPayableIdr ?? 0, true)}
            </p>
          </div>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto border-t border-slate-100 pt-3 pb-0.5">
          {data.accounts.map((acc) => (
            <div
              key={acc.id}
              className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5"
            >
              <p className="text-[10px] font-medium text-slate-500">
                {acc.name}
              </p>
              <p
                className={`font-mono text-xs font-bold text-slate-900 ${blurCls}`}
              >
                {formatIdr(acc.balanceIdr)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Menu Goals & Tagihan Entry Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setShowGoals(true)}
          className="flex items-center justify-between rounded-3xl border border-slate-200 bg-white px-3.5 py-3 text-left shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/30"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Target className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">
                Goals ({data.goals.length})
              </p>
              <p className={`truncate text-[10px] text-slate-500 ${blurCls}`}>
                {formatIdr(totalGoalsAllocated, true)}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => setShowBills(true)}
          className="flex items-center justify-between rounded-3xl border border-slate-200 bg-white px-3.5 py-3 text-left shadow-sm transition hover:border-rose-200 hover:bg-rose-50/30"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <ReceiptText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">
                Tagihan ({unpaidBills.length})
              </p>
              <p className={`truncate text-[10px] text-rose-600 ${blurCls}`}>
                {formatIdr(totalUnpaidBills, true)}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </div>

      {/* Create Transaction Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Catat Transaksi ({entity.name})
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {TX_OPTIONS.map((t) => {
                const active = txType === t.id;
                const activeCls =
                  t.id === "EXPENSE"
                    ? "bg-rose-600 text-white"
                    : t.id === "INCOME"
                      ? "bg-emerald-600 text-white"
                      : "bg-indigo-600 text-white";
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTxType(t.id);
                      setCategory("");
                    }}
                    className={`rounded-xl px-2.5 py-2 text-[11px] font-semibold transition ${
                      active ? activeCls : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmitTx} className="mt-3 space-y-3">
              <input
                type="number"
                inputMode="numeric"
                required
                autoFocus
                placeholder="Nominal IDR (contoh: 50000)"
                value={amountIdr}
                onChange={(e) => setAmountIdr(e.target.value)}
                className={`w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900 outline-none focus:bg-white ${
                  txType === "EXPENSE"
                    ? "focus:border-rose-500"
                    : txType === "INCOME"
                      ? "focus:border-emerald-500"
                      : "focus:border-indigo-500"
                }`}
              />

              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Tanggal &amp; Jam Transaksi
                </label>
                <input
                  type="datetime-local"
                  value={occurredAt}
                  onChange={(e) => setOccurredAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              {txType === "CROSS_BOOK_TRANSFER" ? (
                <div className="space-y-2">
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      Dari Pocket ({entity.name})
                    </label>
                    <select
                      value={fromAccountId}
                      onChange={(e) =>
                        setFromAccountId(Number(e.target.value))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                    >
                      {data.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-medium text-slate-500">
                        Buku Kas Tujuan
                      </label>
                      <select
                        value={targetEntityId}
                        onChange={(e) => {
                          const nextEntId = Number(e.target.value);
                          setTargetEntityId(nextEntId);
                          const firstAcc = data.allAccounts.find(
                            (a) => a.entityId === nextEntId
                          );
                          setTargetCrossAccountId(firstAcc?.id ?? 0);
                        }}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                      >
                        {otherBooks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-500">
                        Ke Pocket Tujuan
                      </label>
                      <select
                        value={targetCrossAccountId}
                        onChange={(e) =>
                          setTargetCrossAccountId(Number(e.target.value))
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                      >
                        {targetBookAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {(txType === "EXPENSE" || txType === "TRANSFER") && (
                    <div>
                      <label className="text-[11px] font-medium text-slate-500">
                        Dari Pocket
                      </label>
                      <select
                        value={fromAccountId}
                        onChange={(e) =>
                          setFromAccountId(Number(e.target.value))
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                      >
                        {data.accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {(txType === "INCOME" || txType === "TRANSFER") && (
                    <div>
                      <label className="text-[11px] font-medium text-slate-500">
                        Ke Pocket
                      </label>
                      <select
                        value={toAccountId}
                        onChange={(e) => setToAccountId(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                      >
                        {data.accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {txType === "EXPENSE" || txType === "INCOME" ? (
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                  >
                    <option value="">-- Pilih Kategori --</option>
                    {filteredCategories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled
                    value={
                      txType === "CROSS_BOOK_TRANSFER"
                        ? "Transfer Antar Buku"
                        : "Transfer Pocket"
                    }
                    className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-500"
                  />
                )}
                <input
                  type="text"
                  placeholder="Catatan"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              {msg && <p className="text-xs font-medium text-rose-600">{msg}</p>}

              <button
                type="submit"
                disabled={
                  submitting ||
                  (txType === "CROSS_BOOK_TRANSFER" && otherBooks.length === 0)
                }
                className={`w-full rounded-xl py-3 text-xs font-bold text-white transition disabled:opacity-50 ${
                  txType === "EXPENSE"
                    ? "bg-rose-600 hover:bg-rose-500"
                    : txType === "INCOME"
                      ? "bg-emerald-600 hover:bg-emerald-500"
                      : "bg-indigo-600 hover:bg-indigo-500"
                }`}
              >
                {submitting
                  ? "Menyimpan..."
                  : `Simpan ${TX_OPTIONS.find((t) => t.id === txType)?.label ?? ""}`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* History */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-slate-500" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Riwayat {entity.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onGoAccountTab}
            className="text-[11px] font-semibold text-indigo-600 hover:underline"
          >
            Kelola Akun
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Cari catatan atau kategori..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-indigo-400 focus:bg-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={filterPocketId}
              onChange={(e) =>
                setFilterPocketId(
                  e.target.value === "ALL" ? "ALL" : Number(e.target.value)
                )
              }
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700"
            >
              <option value="ALL">Semua Pocket</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              value={filterTxKind}
              onChange={(e) =>
                setFilterTxKind(
                  e.target.value as "ALL" | "EXPENSE" | "INCOME" | "TRANSFER"
                )
              }
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700"
            >
              <option value="ALL">Semua Jenis</option>
              <option value="EXPENSE">Pengeluaran</option>
              <option value="INCOME">Pemasukan</option>
              <option value="TRANSFER">Transfer</option>
            </select>
          </div>
        </div>

        <div className="mt-3 space-y-4">
          {(() => {
            const q = searchQuery.trim().toLowerCase();
            const filteredTxs = data.transactions.filter((tx) => {
              if (
                filterPocketId !== "ALL" &&
                tx.fromAccountId !== filterPocketId &&
                tx.toAccountId !== filterPocketId
              ) {
                return false;
              }
              if (filterTxKind === "EXPENSE" && tx.txType !== "EXPENSE" && tx.txType !== "SPEND") {
                return false;
              }
              if (filterTxKind === "INCOME" && tx.txType !== "INCOME" && tx.txType !== "RESTORE_PEG") {
                return false;
              }
              if (
                filterTxKind === "TRANSFER" &&
                tx.txType !== "TRANSFER" &&
                tx.txType !== "CROSS_BOOK_TRANSFER"
              ) {
                return false;
              }
              if (q) {
                const hay = `${tx.category ?? ""} ${tx.note ?? ""}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            });

            if (filteredTxs.length === 0) {
              return (
                <p className="py-8 text-center text-xs text-slate-400">
                  {data.transactions.length === 0
                    ? "Belum ada transaksi. Tekan tombol + di kanan bawah untuk mencatat."
                    : "Tidak ada transaksi yang cocok dengan filter."}
                </p>
              );
            }

            const groups = new Map<
              string,
              {
                dateKey: string;
                incomeIdr: number;
                expenseIdr: number;
                items: typeof data.transactions;
              }
            >();
            for (const tx of filteredTxs) {
              const key = getLocalDateKey(tx.occurredAt);
              const grp = groups.get(key) ?? {
                dateKey: key,
                incomeIdr: 0,
                expenseIdr: 0,
                items: [],
              };
              if (tx.txType === "INCOME" || tx.txType === "RESTORE_PEG") {
                grp.incomeIdr += tx.amountIdr;
              } else if (tx.txType === "EXPENSE" || tx.txType === "SPEND") {
                grp.expenseIdr += tx.amountIdr;
              }
              grp.items.push(tx);
              groups.set(key, grp);
            }
            return Array.from(groups.values()).map((grp) => (
                <div key={grp.dateKey} className="space-y-2">
                  {/* Date Section Header */}
                  <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 text-[11px]">
                    <span className="font-bold text-slate-700">
                      {formatDateSectionLabel(grp.dateKey)}
                    </span>
                    <div className={`flex items-center gap-2 font-mono font-semibold ${blurCls}`}>
                      {grp.incomeIdr > 0 && (
                        <span className="text-emerald-600">
                          +{formatIdr(grp.incomeIdr, true)}
                        </span>
                      )}
                      {grp.expenseIdr > 0 && (
                        <span className="text-rose-600">
                          -{formatIdr(grp.expenseIdr, true)}
                        </span>
                      )}
                    </div>
                  </div>

                  {grp.items.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => openEditTx(tx)}
                      className="flex w-full items-center justify-between rounded-2xl bg-slate-50 px-3 py-2.5 text-left text-xs transition hover:bg-slate-100"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              tx.txType === "INCOME"
                                ? "bg-emerald-100 text-emerald-700"
                                : tx.txType === "EXPENSE"
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-indigo-100 text-indigo-700"
                            }`}
                          >
                            {tx.txType === "CROSS_BOOK_TRANSFER"
                              ? "ANTAR BUKU"
                              : tx.txType}
                          </span>
                          {tx.category && (
                            <span className="truncate font-medium text-slate-700">
                              {tx.category}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {tx.fromAccountId
                            ? accountMap.get(tx.fromAccountId) ?? ""
                            : ""}
                          {tx.fromAccountId && tx.toAccountId ? " → " : ""}
                          {tx.toAccountId
                            ? accountMap.get(tx.toAccountId) ?? ""
                            : ""}
                          {tx.note ? ` · ${tx.note}` : ""}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {formatDateTime(tx.occurredAt)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-mono font-semibold ${
                          tx.txType === "INCOME"
                            ? "text-emerald-600"
                            : tx.txType === "EXPENSE" || tx.txType === "SPEND"
                              ? "text-rose-600"
                              : "text-slate-900"
                        } ${blurCls}`}
                      >
                        {tx.txType === "INCOME"
                          ? "+"
                          : tx.txType === "EXPENSE" || tx.txType === "SPEND"
                            ? "-"
                            : ""}
                        {formatIdr(tx.amountIdr)}
                      </span>
                    </button>
                  ))}
                </div>
              ));
            })()
          }
        </div>
      </section>

      {/* Edit / Delete Transaction Modal */}
      {editingTx && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {editingTx.txType === "CROSS_BOOK_TRANSFER" ||
                editingTx.txType === "AUDIT_ADJUSTMENT"
                  ? "Detail Transaksi"
                  : "Edit / Hapus Transaksi"}
              </h2>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {confirmDeleteTx ? (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-slate-600">
                  Yakin ingin menghapus transaksi{" "}
                  <strong className="text-slate-900">
                    {formatIdr(editingTx.amountIdr)}
                  </strong>{" "}
                  ini? Saldo pocket terkait akan dikembalikan secara otomatis.
                </p>
                {editMsg && (
                  <p className="text-xs font-medium text-rose-600">{editMsg}</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTx(false)}
                    className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={handleDeleteTx}
                    className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {savingEdit ? "Menghapus..." : "Ya, Hapus"}
                  </button>
                </div>
              </div>
            ) : editingTx.txType === "CROSS_BOOK_TRANSFER" ||
              editingTx.txType === "AUDIT_ADJUSTMENT" ? (
              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                  <p className="font-semibold text-slate-800">
                    {editingTx.txType === "CROSS_BOOK_TRANSFER"
                      ? "Transfer Antar Buku Kas"
                      : "Penyesuaian Sensus Saldo"}
                  </p>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {formatIdr(editingTx.amountIdr)}
                  </p>
                  <p className="text-slate-500">
                    {formatDateTime(editingTx.occurredAt)}
                  </p>
                  {editingTx.note && (
                    <p className="text-slate-600">{editingTx.note}</p>
                  )}
                </div>
                {editMsg && (
                  <p className="text-xs font-medium text-rose-600">{editMsg}</p>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTx(true)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600"
                >
                  <Trash2 className="h-4 w-4" /> Hapus Transaksi
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveEditTx} className="mt-3 space-y-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "EXPENSE", label: "Pengeluaran" },
                      { id: "INCOME", label: "Pemasukan" },
                      { id: "TRANSFER", label: "Transfer" },
                    ] as const
                  ).map((t) => {
                    const active = editTxType === t.id;
                    const activeCls =
                      t.id === "EXPENSE"
                        ? "bg-rose-600 text-white"
                        : t.id === "INCOME"
                          ? "bg-emerald-600 text-white"
                          : "bg-indigo-600 text-white";
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setEditTxType(t.id);
                          setEditCategory("");
                        }}
                        className={`rounded-xl py-2 text-[11px] font-semibold ${
                          active ? activeCls : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="number"
                  inputMode="numeric"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900"
                />

                <div>
                  <label className="text-[11px] font-medium text-slate-500">
                    Tanggal &amp; Jam
                  </label>
                  <input
                    type="datetime-local"
                    value={editOccurredAt}
                    onChange={(e) => setEditOccurredAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(editTxType === "EXPENSE" || editTxType === "TRANSFER") && (
                    <div>
                      <label className="text-[11px] font-medium text-slate-500">
                        Dari Pocket
                      </label>
                      <select
                        value={editFromId}
                        onChange={(e) => setEditFromId(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                      >
                        {data.accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {(editTxType === "INCOME" || editTxType === "TRANSFER") && (
                    <div>
                      <label className="text-[11px] font-medium text-slate-500">
                        Ke Pocket
                      </label>
                      <select
                        value={editToId}
                        onChange={(e) => setEditToId(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                      >
                        {data.accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {editTxType === "EXPENSE" || editTxType === "INCOME" ? (
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                    >
                      <option value="">-- Pilih Kategori --</option>
                      {data.categories
                        .filter((c) =>
                          editTxType === "EXPENSE"
                            ? c.kind === "EXPENSE" || c.kind === "BOTH"
                            : c.kind === "INCOME" || c.kind === "BOTH"
                        )
                        .map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled
                      value="Transfer Pocket"
                      className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-500"
                    />
                  )}
                  <input
                    type="text"
                    placeholder="Catatan"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                  />
                </div>

                {editMsg && (
                  <p className="text-xs font-medium text-rose-600">{editMsg}</p>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTx(true)}
                    className="flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Hapus
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="col-span-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {savingEdit ? "Menyimpan..." : "Simpan Perubahan"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Floating + Button */}
      <div className="pointer-events-none fixed bottom-20 left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 justify-end px-4">
        <button
          type="button"
          onClick={() => {
            setMsg("");
            setOccurredAt(toLocalDateTimeInput());
            setShowCreateModal(true);
          }}
          aria-label="Catat Transaksi Baru"
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 active:scale-95"
        >
          <Plus className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
