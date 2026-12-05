"use client";

import { useState } from "react";
import type { BookObligation, TreasuryOverview } from "@/types/treasury";
import {
  formatDateTime,
  formatIdr,
  toLocalDateTimeInput,
} from "@/lib/format";
import { mutateWithOfflineFallback } from "@/lib/offline-sync";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  HandCoins,
  Plus,
  Receipt,
  Trash2,
  X,
} from "lucide-react";

interface ObligationsTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onRefresh: () => Promise<void>;
  onSyncOffline?: () => Promise<void>;
  onOptimistic?: (updater: (prev: TreasuryOverview) => TreasuryOverview) => void;
}

export function ObligationsTab({
  data,
  privacyBlur,
  onRefresh,
  onSyncOffline,
  onOptimistic,
}: ObligationsTabProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const entity = data.activeEntity;
  const accountMap = new Map(data.accounts.map((a) => [a.id, a.name]));

  const [filterDir, setFilterDir] = useState<"ALL" | "PAYABLE" | "RECEIVABLE">(
    "ALL"
  );
  const [sortBy, setSortBy] = useState<"NEWEST" | "DUE" | "AMOUNT">("NEWEST");
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create form state
  const [direction, setDirection] = useState<"PAYABLE" | "RECEIVABLE">(
    "PAYABLE"
  );
  const [counterparty, setCounterparty] = useState("");
  const [amountIdr, setAmountIdr] = useState("");
  const [occurredAt, setOccurredAt] = useState(() => toLocalDateTimeInput());
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [affectCash, setAffectCash] = useState(false);
  const [cashAccountId, setCashAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");

  // Detail modal state
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selectedObl =
    data.obligations.find((o) => o.id === selectedId) ?? null;

  const [detailTab, setDetailTab] = useState<"PAYMENT" | "TOPUP" | "META">(
    "PAYMENT"
  );
  const [actionAmount, setActionAmount] = useState("");
  const [actionDateTime, setActionDateTime] = useState(() =>
    toLocalDateTimeInput()
  );
  const [actionWithCash, setActionWithCash] = useState(true);
  const [actionAccountId, setActionAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );
  const [actionNote, setActionNote] = useState("");
  const [editCounterparty, setEditCounterparty] = useState("");
  const [editOccurredAt, setEditOccurredAt] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingDetail, setSavingDetail] = useState(false);

  // Delete confirmation state (whole item OR individual event)
  const [confirmDelete, setConfirmDelete] = useState<{
    mode: "ITEM" | "EVENT";
    targetId: number;
    label: string;
  } | null>(null);
  const [revertCash, setRevertCash] = useState(true);

  const openPayables = data.obligations.filter(
    (o) => o.direction === "PAYABLE" && o.status === "OPEN"
  );
  const openReceivables = data.obligations.filter(
    (o) => o.direction === "RECEIVABLE" && o.status === "OPEN"
  );
  const totalPayable = openPayables.reduce(
    (s, o) => s + o.remainingAmountIdr,
    0
  );
  const totalReceivable = openReceivables.reduce(
    (s, o) => s + o.remainingAmountIdr,
    0
  );

  const visibleObligations = (
    filterDir === "ALL"
      ? [...data.obligations]
      : data.obligations.filter((o) => o.direction === filterDir)
  ).sort((a, b) => {
    // Always show OPEN before PAID
    if (a.status !== b.status) {
      return a.status === "OPEN" ? -1 : 1;
    }
    if (sortBy === "AMOUNT") {
      return b.remainingAmountIdr - a.remainingAmountIdr;
    }
    if (sortBy === "DUE") {
      const aDue = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
      const bDue = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
      if (aDue !== bDue) return aDue - bDue;
    }
    return new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
  });

  function openDetail(obl: BookObligation) {
    setSelectedId(obl.id);
    setDetailTab(obl.status === "OPEN" ? "PAYMENT" : "TOPUP");
    setActionAmount(obl.status === "OPEN" ? String(obl.remainingAmountIdr) : "");
    setActionDateTime(toLocalDateTimeInput());
    setActionWithCash(true);
    setActionNote("");
    setEditCounterparty(obl.counterparty);
    setEditOccurredAt(toLocalDateTimeInput(new Date(obl.occurredAt)));
    setEditDueDate(obl.dueDate ?? "");
    setEditNote(obl.note ?? "");
    setConfirmDelete(null);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amountIdr);
    if (!counterparty.trim() || !amt || amt <= 0) return;
    setSubmitting(true);
    setMsg("");
    const occIso = occurredAt
      ? new Date(occurredAt).toISOString()
      : new Date().toISOString();
    const cashAccId = affectCash && cashAccountId ? cashAccountId : undefined;
    const payload = {
      entityId: entity.id,
      direction,
      counterparty: counterparty.trim(),
      amountIdr: amt,
      occurredAt: occIso,
      dueDate: dueDate || undefined,
      note: note || undefined,
      affectCashAccountId: cashAccId,
    };
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Catat ${direction === "PAYABLE" ? "Utang" : "Piutang"}: ${payload.counterparty}`,
        method: "POST",
        url: "/api/obligations",
        body: payload,
        isCreate: true,
        onOptimistic: (tempId) => {
          onOptimistic?.((prev) => {
            const cashDelta = direction === "PAYABLE" ? amt : -amt;
            const nextAccounts = cashAccId
              ? prev.accounts.map((a) =>
                  a.id === cashAccId
                    ? { ...a, balanceIdr: a.balanceIdr + cashDelta }
                    : a
                )
              : prev.accounts;
            const newObl: BookObligation = {
              id: tempId,
              entityId: entity.id,
              direction,
              counterparty: payload.counterparty,
              totalAmountIdr: amt,
              remainingAmountIdr: amt,
              occurredAt: occIso,
              dueDate: payload.dueDate ?? null,
              note: payload.note ?? null,
              status: "OPEN",
              createdAt: occIso,
              events: [
                {
                  id: tempId - 1,
                  obligationId: tempId,
                  eventType: "CREATE",
                  amountIdr: amt,
                  accountId: cashAccId ?? null,
                  note: payload.note || "Pencatatan awal",
                  occurredAt: occIso,
                },
              ],
            };
            return {
              ...prev,
              accounts: nextAccounts,
              obligations: [newObl, ...prev.obligations],
            };
          });
        },
      });
      if (!result.ok) throw new Error(result.error ?? "Gagal menyimpan");
      setCounterparty("");
      setAmountIdr("");
      setDueDate("");
      setNote("");
      setShowCreateModal(false);
      if (result.offline) await onSyncOffline?.();
      else await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDetailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedObl) return;
    setSavingDetail(true);
    const target = selectedObl;
    let offlineQueued = false;
    try {
      if (detailTab === "META") {
        const metaPayload = {
          action: "UPDATE_META",
          id: target.id,
          counterparty: editCounterparty.trim() || undefined,
          occurredAt: editOccurredAt
            ? new Date(editOccurredAt).toISOString()
            : undefined,
          dueDate: editDueDate || null,
          note: editNote || null,
        };
        const res = await mutateWithOfflineFallback({
          entityId: entity.id,
          label: `Edit ${target.counterparty}`,
          method: "PATCH",
          url: "/api/obligations",
          body: metaPayload,
          onOptimistic: () => {
            onOptimistic?.((prev) => ({
              ...prev,
              obligations: prev.obligations.map((o) =>
                o.id === target.id
                  ? {
                      ...o,
                      counterparty: metaPayload.counterparty ?? o.counterparty,
                      occurredAt: metaPayload.occurredAt ?? o.occurredAt,
                      dueDate: metaPayload.dueDate,
                      note: metaPayload.note,
                    }
                  : o
              ),
            }));
          },
        });
        offlineQueued = res.offline;
      } else if (detailTab === "PAYMENT") {
        const payAmt = Number(actionAmount);
        if (!payAmt || payAmt <= 0) return;
        const accId =
          actionWithCash && actionAccountId ? actionAccountId : undefined;
        const occIso = actionDateTime
          ? new Date(actionDateTime).toISOString()
          : new Date().toISOString();
        const res = await mutateWithOfflineFallback({
          entityId: entity.id,
          label: `Bayar ${target.counterparty}: ${formatIdr(payAmt)}`,
          method: "PATCH",
          url: "/api/obligations",
          body: {
            action: "PAYMENT",
            id: target.id,
            paymentAmountIdr: payAmt,
            occurredAt: occIso,
            accountId: accId,
            note: actionNote || undefined,
          },
          onOptimistic: () => {
            onOptimistic?.((prev) => {
              const cashDelta = target.direction === "PAYABLE" ? -payAmt : payAmt;
              const nextAccounts = accId
                ? prev.accounts.map((a) =>
                    a.id === accId
                      ? { ...a, balanceIdr: a.balanceIdr + cashDelta }
                      : a
                  )
                : prev.accounts;
              return {
                ...prev,
                accounts: nextAccounts,
                obligations: prev.obligations.map((o) => {
                  if (o.id !== target.id) return o;
                  const nextRem = Math.max(0, o.remainingAmountIdr - payAmt);
                  return {
                    ...o,
                    remainingAmountIdr: nextRem,
                    status: nextRem === 0 ? "PAID" : "OPEN",
                    events: [
                      {
                        id: -Date.now(),
                        obligationId: o.id,
                        eventType: "PAYMENT",
                        amountIdr: payAmt,
                        accountId: accId ?? null,
                        note: actionNote || null,
                        occurredAt: occIso,
                      },
                      ...o.events,
                    ],
                  };
                }),
              };
            });
          },
        });
        offlineQueued = res.offline;
        setActionAmount("");
        setActionNote("");
      } else if (detailTab === "TOPUP") {
        const topAmt = Number(actionAmount);
        if (!topAmt || topAmt <= 0) return;
        const accId =
          actionWithCash && actionAccountId ? actionAccountId : undefined;
        const occIso = actionDateTime
          ? new Date(actionDateTime).toISOString()
          : new Date().toISOString();
        const res = await mutateWithOfflineFallback({
          entityId: entity.id,
          label: `Tambah ${target.counterparty}: ${formatIdr(topAmt)}`,
          method: "PATCH",
          url: "/api/obligations",
          body: {
            action: "TOPUP",
            id: target.id,
            amountIdr: topAmt,
            occurredAt: occIso,
            accountId: accId,
            note: actionNote || undefined,
          },
          onOptimistic: () => {
            onOptimistic?.((prev) => {
              const cashDelta = target.direction === "PAYABLE" ? topAmt : -topAmt;
              const nextAccounts = accId
                ? prev.accounts.map((a) =>
                    a.id === accId
                      ? { ...a, balanceIdr: a.balanceIdr + cashDelta }
                      : a
                  )
                : prev.accounts;
              return {
                ...prev,
                accounts: nextAccounts,
                obligations: prev.obligations.map((o) =>
                  o.id === target.id
                    ? {
                        ...o,
                        totalAmountIdr: o.totalAmountIdr + topAmt,
                        remainingAmountIdr: o.remainingAmountIdr + topAmt,
                        status: "OPEN",
                        events: [
                          {
                            id: -Date.now(),
                            obligationId: o.id,
                            eventType: "TOPUP",
                            amountIdr: topAmt,
                            accountId: accId ?? null,
                            note: actionNote || null,
                            occurredAt: occIso,
                          },
                          ...o.events,
                        ],
                      }
                    : o
                ),
              };
            });
          },
        });
        offlineQueued = res.offline;
        setActionAmount("");
        setActionNote("");
      }
      if (offlineQueued) await onSyncOffline?.();
      else await onRefresh();
    } finally {
      setSavingDetail(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setSavingDetail(true);
    const del = confirmDelete;
    try {
      const payload =
        del.mode === "ITEM"
          ? { id: del.targetId, revertCash }
          : { eventId: del.targetId, revertCash };

      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label:
          del.mode === "ITEM"
            ? `Hapus ${del.label}`
            : `Hapus mutasi ${del.label}`,
        method: "DELETE",
        url: "/api/obligations",
        body: payload,
        onOptimistic: () => {
          onOptimistic?.((prev) => ({
            ...prev,
            obligations:
              del.mode === "ITEM"
                ? prev.obligations.filter((o) => o.id !== del.targetId)
                : prev.obligations.map((o) => ({
                    ...o,
                    events: o.events.filter((ev) => ev.id !== del.targetId),
                  })),
          }));
        },
      });
      if (result.ok) {
        if (del.mode === "ITEM") {
          setSelectedId(null);
        }
        setConfirmDelete(null);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSavingDetail(false);
    }
  }

  return (
    <div className="space-y-4 pb-16">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl border border-rose-200 bg-rose-50/70 p-4">
          <div className="flex items-center gap-1.5 text-rose-700">
            <Receipt className="h-4 w-4" />
            <span className="text-[11px] font-semibold uppercase">
              Total Utang
            </span>
          </div>
          <p
            className={`mt-1.5 font-mono text-lg font-bold text-rose-800 ${blurCls}`}
          >
            {formatIdr(totalPayable)}
          </p>
          <p className="text-[10px] text-rose-600">
            {openPayables.length} tagihan aktif
          </p>
        </div>

        <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-center gap-1.5 text-emerald-700">
            <HandCoins className="h-4 w-4" />
            <span className="text-[11px] font-semibold uppercase">
              Total Piutang
            </span>
          </div>
          <p
            className={`mt-1.5 font-mono text-lg font-bold text-emerald-800 ${blurCls}`}
          >
            {formatIdr(totalReceivable)}
          </p>
          <p className="text-[10px] text-emerald-600">
            {openReceivables.length} kasbon aktif
          </p>
        </div>
      </div>

      {/* Create Obligation Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Catat Utang / Piutang ({entity.name})
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDirection("PAYABLE")}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  direction === "PAYABLE"
                    ? "bg-rose-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                Utang (Kewajiban)
              </button>
              <button
                type="button"
                onClick={() => setDirection("RECEIVABLE")}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  direction === "RECEIVABLE"
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                Piutang (Kasbon)
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-3 space-y-2.5">
              <input
                type="text"
                required
                autoFocus
                placeholder={
                  direction === "PAYABLE"
                    ? "Nama Pemberi Utang / Supplier"
                    : "Nama Pelanggan / Peminjam"
                }
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
              />

              <input
                type="number"
                inputMode="numeric"
                required
                placeholder="Nominal IDR"
                value={amountIdr}
                onChange={(e) => setAmountIdr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900"
              />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-medium text-slate-500">
                    Tanggal &amp; Jam Catat
                  </label>
                  <input
                    type="datetime-local"
                    value={occurredAt}
                    onChange={(e) => setOccurredAt(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-medium text-slate-500">
                    Jatuh Tempo (Opsional)
                  </label>
                  <input
                    type="datetime-local"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-900"
                  />
                </div>
              </div>

              <input
                type="text"
                placeholder="Catatan (mis. Deposit PPOB tempo / Kasbon pulsa)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />

              <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={affectCash}
                  onChange={(e) => setAffectCash(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>
                  {direction === "PAYABLE"
                    ? "Dana masuk ke pocket kas (pinjaman tunai)"
                    : "Dana keluar dari pocket kas (pinjamkan tunai)"}
                </span>
              </label>

              {affectCash && data.accounts.length > 0 && (
                <select
                  value={cashAccountId}
                  onChange={(e) => setCashAccountId(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                >
                  {data.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}

              {msg && <p className="text-xs font-medium text-rose-600">{msg}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {submitting
                  ? "Menyimpan..."
                  : direction === "PAYABLE"
                    ? "Simpan Utang"
                    : "Simpan Piutang"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Detail Utang / Piutang Modal */}
      {selectedObl && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      selectedObl.direction === "PAYABLE"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {selectedObl.direction === "PAYABLE" ? "UTANG" : "PIUTANG"}
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">
                    {selectedObl.counterparty}
                  </h2>
                </div>
                <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  Dibuat: {formatDateTime(selectedObl.occurredAt)}
                </p>
                {selectedObl.dueDate && (
                  <p className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-600">
                    <CalendarClock className="h-3 w-3" />
                    Jatuh tempo: {formatDateTime(selectedObl.dueDate)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-slate-50 p-3 text-xs">
              <div>
                <p className="text-[10px] text-slate-500">Total Pokok</p>
                <p className={`font-mono font-bold text-slate-800 ${blurCls}`}>
                  {formatIdr(selectedObl.totalAmountIdr)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-slate-500">Sisa Tagihan</p>
                <p
                  className={`font-mono font-bold ${
                    selectedObl.status === "PAID"
                      ? "text-emerald-600"
                      : selectedObl.direction === "PAYABLE"
                        ? "text-rose-600"
                        : "text-emerald-600"
                  } ${blurCls}`}
                >
                  {formatIdr(selectedObl.remainingAmountIdr)}
                </p>
              </div>
            </div>

            {/* Action Tabs inside Detail */}
            <div className="mt-4 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDetailTab("PAYMENT");
                  setActionAmount(String(selectedObl.remainingAmountIdr));
                }}
                className={`rounded-xl py-2 text-[11px] font-semibold ${
                  detailTab === "PAYMENT"
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {selectedObl.direction === "PAYABLE"
                  ? "Bayar Sebagian"
                  : "Terima Cicilan"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailTab("TOPUP");
                  setActionAmount("");
                }}
                className={`rounded-xl py-2 text-[11px] font-semibold ${
                  detailTab === "TOPUP"
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {selectedObl.direction === "PAYABLE"
                  ? "Ambil Lagi"
                  : "Tambah Kasbon"}
              </button>
              <button
                type="button"
                onClick={() => setDetailTab("META")}
                className={`rounded-xl py-2 text-[11px] font-semibold ${
                  detailTab === "META"
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                Edit / Tempo
              </button>
            </div>

            <form onSubmit={handleDetailSubmit} className="mt-3 space-y-2.5">
              {detailTab === "META" ? (
                <>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">
                      Nama Pihak / Counterparty
                    </label>
                    <input
                      type="text"
                      required
                      value={editCounterparty}
                      onChange={(e) => setEditCounterparty(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-medium text-slate-500">
                        Tanggal &amp; Jam Catat
                      </label>
                      <input
                        type="datetime-local"
                        value={editOccurredAt}
                        onChange={(e) => setEditOccurredAt(e.target.value)}
                        className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-slate-500">
                        Jatuh Tempo
                      </label>
                      <input
                        type="datetime-local"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-900"
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Catatan"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                  />
                </>
              ) : (
                <>
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    placeholder="Nominal IDR"
                    value={actionAmount}
                    onChange={(e) => setActionAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900"
                  />
                  <div>
                    <label className="text-[10px] font-medium text-slate-500">
                      Tanggal &amp; Jam
                    </label>
                    <input
                      type="datetime-local"
                      value={actionDateTime}
                      onChange={(e) => setActionDateTime(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Catatan mutasi (opsional)"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={actionWithCash}
                      onChange={(e) => setActionWithCash(e.target.checked)}
                      className="accent-indigo-600"
                    />
                    <span>
                      {detailTab === "PAYMENT"
                        ? selectedObl.direction === "PAYABLE"
                          ? "Potong saldo dari pocket kas"
                          : "Masukkan pembayaran ke pocket kas"
                        : selectedObl.direction === "PAYABLE"
                          ? "Dana masuk ke pocket kas"
                          : "Dana keluar dari pocket kas"}
                    </span>
                  </label>
                  {actionWithCash && data.accounts.length > 0 && (
                    <select
                      value={actionAccountId}
                      onChange={(e) =>
                        setActionAccountId(Number(e.target.value))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                    >
                      {data.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              )}

              <div className="flex gap-2">
                {detailTab === "META" && (
                  <button
                    type="button"
                    onClick={() => {
                      setRevertCash(true);
                      setConfirmDelete({
                        mode: "ITEM",
                        targetId: selectedObl.id,
                        label: `${selectedObl.counterparty} (${formatIdr(selectedObl.totalAmountIdr)})`,
                      });
                    }}
                    className="flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Hapus
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingDetail}
                  className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {savingDetail ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>

            {/* Riwayat Mutasi Item */}
            <div className="mt-4 border-t border-slate-100 pt-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Riwayat Mutasi
              </h3>
              <div className="mt-2 space-y-1.5">
                {(selectedObl.events ?? []).length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Belum ada riwayat mutasi.
                  </p>
                ) : (
                  selectedObl.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-[11px]"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                              ev.eventType === "PAYMENT"
                                ? "bg-emerald-100 text-emerald-700"
                                : ev.eventType === "TOPUP"
                                  ? "bg-amber-100 text-amber-700"
                                  : "bg-indigo-100 text-indigo-700"
                            }`}
                          >
                            {ev.eventType === "PAYMENT"
                              ? "BAYAR"
                              : ev.eventType === "TOPUP"
                                ? "TAMBAH"
                                : "AWAL"}
                          </span>
                          <span className="truncate text-slate-700">
                            {ev.note || "-"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {formatDateTime(ev.occurredAt)}
                          {ev.accountId
                            ? ` · ${accountMap.get(ev.accountId) ?? ""}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`font-mono font-bold text-slate-900 ${blurCls}`}
                        >
                          {formatIdr(ev.amountIdr)}
                        </span>
                        {ev.eventType !== "CREATE" && (
                          <button
                            type="button"
                            onClick={() => {
                              setRevertCash(true);
                              setConfirmDelete({
                                mode: "EVENT",
                                targetId: ev.id,
                                label: `${ev.eventType === "PAYMENT" ? "Pembayaran" : "Penambahan"} ${formatIdr(ev.amountIdr)}`,
                              });
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                            title="Hapus baris mutasi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal (Item or Event) */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">
              {confirmDelete.mode === "ITEM"
                ? "Hapus Utang / Piutang?"
                : "Hapus Baris Mutasi?"}
            </h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Yakin ingin menghapus{" "}
              <strong className="text-slate-900">{confirmDelete.label}</strong>?
            </p>
            <label className="mt-3 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={revertCash}
                onChange={(e) => setRevertCash(e.target.checked)}
                className="accent-indigo-600"
              />
              <span>Kembalikan efek saldo ke pocket kas</span>
            </label>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingDetail}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {savingDetail ? "Menghapus..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* List of Open & Paid Obligations */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-slate-500" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Daftar Utang &amp; Piutang
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as "NEWEST" | "DUE" | "AMOUNT")
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700"
            >
              <option value="NEWEST">Terbaru</option>
              <option value="DUE">Jatuh Tempo</option>
              <option value="AMOUNT">Nominal</option>
            </select>
            <div className="flex gap-1">
              {(
                [
                  { id: "ALL", label: "Semua" },
                  { id: "PAYABLE", label: "Utang" },
                  { id: "RECEIVABLE", label: "Piutang" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterDir(f.id)}
                  className={`rounded-lg px-2 py-1 text-[10px] font-semibold ${
                    filterDir === f.id
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 space-y-2">
          {visibleObligations.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              Belum ada catatan. Tekan tombol + di kanan bawah untuk menambah.
            </p>
          ) : (
            visibleObligations.map((obl) => (
              <button
                key={obl.id}
                type="button"
                onClick={() => openDetail(obl)}
                className="w-full rounded-2xl border border-slate-100 bg-slate-50 p-3 text-left text-xs transition hover:border-indigo-200 hover:bg-indigo-50/30"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          obl.direction === "PAYABLE"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {obl.direction === "PAYABLE" ? "UTANG" : "PIUTANG"}
                      </span>
                      <span className="font-bold text-slate-900">
                        {obl.counterparty}
                      </span>
                    </div>
                    {obl.note && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {obl.note}
                      </p>
                    )}
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {formatDateTime(obl.occurredAt)}
                      {obl.dueDate
                        ? ` · Tempo: ${formatDateTime(obl.dueDate)}`
                        : ""}
                    </p>
                  </div>

                  <div className="text-right">
                    <p
                      className={`font-mono font-bold ${
                        obl.status === "PAID"
                          ? "text-slate-400 line-through"
                          : obl.direction === "PAYABLE"
                            ? "text-rose-600"
                            : "text-emerald-600"
                      } ${blurCls}`}
                    >
                      {formatIdr(obl.remainingAmountIdr)}
                    </p>
                    {obl.status === "OPEN" ? (
                      <span className="mt-1 inline-block text-[10px] font-semibold text-indigo-600">
                        Detail / Bayar ›
                      </span>
                    ) : (
                      <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600">
                        <CheckCircle2 className="h-3 w-3" /> Lunas
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </section>

      {/* Floating + Button */}
      <div className="pointer-events-none fixed bottom-20 left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 justify-end px-4">
        <button
          type="button"
          onClick={() => {
            setMsg("");
            setOccurredAt(toLocalDateTimeInput());
            setShowCreateModal(true);
          }}
          aria-label="Catat Utang / Piutang Baru"
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 active:scale-95"
        >
          <Plus className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
