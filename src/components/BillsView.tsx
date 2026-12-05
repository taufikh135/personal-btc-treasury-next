"use client";

import { useState } from "react";
import type { BookBill, TreasuryOverview } from "@/types/treasury";
import {
  formatDateTime,
  formatIdr,
  toLocalDateTimeInput,
} from "@/lib/format";
import { mutateWithOfflineFallback } from "@/lib/offline-sync";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Plus,
  ReceiptText,
  Repeat,
  Trash2,
  X,
} from "lucide-react";

interface BillsViewProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onRefresh: () => Promise<void>;
  onSyncOffline?: () => Promise<void>;
  onOptimistic?: (updater: (prev: TreasuryOverview) => TreasuryOverview) => void;
  onBack: () => void;
}

const CYCLE_LABELS: Record<BookBill["cycle"], string> = {
  ONCE: "Sekali",
  WEEKLY: "Mingguan",
  MONTHLY: "Bulanan",
  YEARLY: "Tahunan",
};

function getBillBadge(bill: BookBill): {
  label: string;
  cls: string;
} {
  if (bill.status === "PAID") {
    return { label: "Lunas", cls: "bg-emerald-100 text-emerald-700" };
  }
  const due = new Date(bill.dueDate).getTime();
  if (Number.isNaN(due)) {
    return { label: "Aktif", cls: "bg-slate-100 text-slate-600" };
  }
  const diffDays = (due - Date.now()) / (1000 * 60 * 60 * 24);
  if (diffDays < 0) {
    return { label: "Terlambat", cls: "bg-rose-100 text-rose-700" };
  }
  if (diffDays <= 3) {
    return { label: "Segera", cls: "bg-amber-100 text-amber-700" };
  }
  return { label: "Terjadwal", cls: "bg-sky-100 text-sky-700" };
}

export function BillsView({
  data,
  privacyBlur,
  onRefresh,
  onSyncOffline,
  onOptimistic,
  onBack,
}: BillsViewProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const entity = data.activeEntity;

  const unpaidBills = data.bills.filter((b) => b.status === "UNPAID");
  const totalUnpaid = unpaidBills.reduce((s, b) => s + b.amountIdr, 0);

  const expenseCategories = data.categories.filter(
    (c) => c.kind === "EXPENSE" || c.kind === "BOTH"
  );

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState("");
  const [amountIdr, setAmountIdr] = useState("");
  const [category, setCategory] = useState("");
  const [cycle, setCycle] = useState<BookBill["cycle"]>("MONTHLY");
  const [dueDate, setDueDate] = useState(() => toLocalDateTimeInput());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Pay modal
  const [payingBill, setPayingBill] = useState<BookBill | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payAccountId, setPayAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );
  const [payOccurredAt, setPayOccurredAt] = useState(() =>
    toLocalDateTimeInput()
  );

  // Edit / Delete modal
  const [editingBill, setEditingBill] = useState<BookBill | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editCycle, setEditCycle] = useState<BookBill["cycle"]>("MONTHLY");
  const [editDueDate, setEditDueDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<BookBill | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amountIdr);
    if (!title.trim() || !amt || amt <= 0 || !dueDate) return;
    setSaving(true);
    const payload = {
      entityId: entity.id,
      title: title.trim(),
      amountIdr: amt,
      category: category || undefined,
      cycle,
      dueDate,
      note: note || undefined,
    };
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Tambah Tagihan: ${payload.title}`,
        method: "POST",
        url: "/api/bills",
        body: payload,
        isCreate: true,
        onOptimistic: (tempId) => {
          onOptimistic?.((prev) => ({
            ...prev,
            bills: [
              {
                id: tempId,
                entityId: entity.id,
                title: payload.title,
                amountIdr: amt,
                category: payload.category ?? null,
                cycle,
                dueDate,
                note: payload.note ?? null,
                status: "UNPAID",
                lastPaidAt: null,
              },
              ...prev.bills,
            ],
          }));
        },
      });
      if (result.ok) {
        setTitle("");
        setAmountIdr("");
        setCategory("");
        setNote("");
        setShowCreateModal(false);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handlePaySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!payingBill || !payAccountId) return;
    setSaving(true);
    const target = payingBill;
    const paidAmt = Number(payAmount) || target.amountIdr;
    const paidIso = payOccurredAt
      ? new Date(payOccurredAt).toISOString()
      : new Date().toISOString();
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Bayar Tagihan: ${target.title}`,
        method: "PATCH",
        url: "/api/bills",
        body: {
          action: "PAY",
          id: target.id,
          accountId: payAccountId,
          amountIdr: paidAmt,
          occurredAt: paidIso,
        },
        onOptimistic: () => {
          onOptimistic?.((prev) => {
            const nextAccounts = prev.accounts.map((a) =>
              a.id === payAccountId
                ? { ...a, balanceIdr: a.balanceIdr - paidAmt }
                : a
            );
            return {
              ...prev,
              accounts: nextAccounts,
              bills: prev.bills.map((b) =>
                b.id === target.id
                  ? {
                      ...b,
                      status: b.cycle === "ONCE" ? "PAID" : "UNPAID",
                      lastPaidAt: paidIso,
                    }
                  : b
              ),
            };
          });
        },
      });
      if (result.ok) {
        setPayingBill(null);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBill) return;
    const amt = Number(editAmount);
    if (!editTitle.trim() || !amt || amt <= 0) return;
    setSaving(true);
    const target = editingBill;
    const payload = {
      action: "UPDATE",
      id: target.id,
      title: editTitle.trim(),
      amountIdr: amt,
      category: editCategory || null,
      cycle: editCycle,
      dueDate: editDueDate,
      note: editNote || null,
    };
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Edit Tagihan: ${payload.title}`,
        method: "PATCH",
        url: "/api/bills",
        body: payload,
        onOptimistic: () => {
          onOptimistic?.((prev) => ({
            ...prev,
            bills: prev.bills.map((b) =>
              b.id === target.id
                ? {
                    ...b,
                    title: payload.title,
                    amountIdr: amt,
                    category: payload.category,
                    cycle: editCycle,
                    dueDate: editDueDate,
                    note: payload.note,
                  }
                : b
            ),
          }));
        },
      });
      if (result.ok) {
        setEditingBill(null);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBill() {
    if (!confirmDelete) return;
    setSaving(true);
    const target = confirmDelete;
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Hapus Tagihan: ${target.title}`,
        method: "DELETE",
        url: "/api/bills",
        body: { id: target.id },
        onOptimistic: () => {
          onOptimistic?.((prev) => ({
            ...prev,
            bills: prev.bills.filter((b) => b.id !== target.id),
          }));
        },
      });
      if (result.ok) {
        setConfirmDelete(null);
        setEditingBill(null);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 pb-16">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Kas &amp; Catat
      </button>

      {/* Summary */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-rose-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Tagihan · {entity.name}
            </h2>
          </div>
          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-semibold text-rose-700">
            {unpaidBills.length} Belum Bayar
          </span>
        </div>

        <p className="mt-2 text-[11px] text-slate-500">
          Total Tagihan Aktif
        </p>
        <p
          className={`mt-0.5 font-mono text-2xl font-bold text-rose-600 ${blurCls}`}
        >
          {formatIdr(totalUnpaid)}
        </p>
      </section>

      {/* Bills List */}
      <section className="space-y-2.5">
        {data.bills.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400 shadow-sm">
            Belum ada tagihan. Tekan tombol + di kanan bawah untuk menambah
            tagihan rutin atau sekali bayar.
          </div>
        ) : (
          data.bills.map((bill) => {
            const badge = getBillBadge(bill);
            return (
              <div
                key={bill.id}
                className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        <Repeat className="h-2.5 w-2.5" />
                        {CYCLE_LABELS[bill.cycle]}
                      </span>
                      {bill.category && (
                        <span className="text-[10px] font-medium text-indigo-600">
                          {bill.category}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold text-slate-900">
                      {bill.title}
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500">
                      <CalendarClock className="h-3 w-3" />
                      Jatuh tempo: {formatDateTime(bill.dueDate)}
                    </p>
                    {bill.note && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {bill.note}
                      </p>
                    )}
                  </div>

                  <div className="text-right">
                    <p
                      className={`font-mono text-sm font-bold text-slate-900 ${blurCls}`}
                    >
                      {formatIdr(bill.amountIdr)}
                    </p>
                    <div className="mt-2 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBill(bill);
                          setEditTitle(bill.title);
                          setEditAmount(String(bill.amountIdr));
                          setEditCategory(bill.category ?? "");
                          setEditCycle(bill.cycle);
                          setEditDueDate(bill.dueDate);
                          setEditNote(bill.note ?? "");
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                        title="Edit / Hapus Tagihan"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {bill.status === "UNPAID" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPayingBill(bill);
                            setPayAmount(String(bill.amountIdr));
                            setPayOccurredAt(toLocalDateTimeInput());
                          }}
                          className="rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500"
                        >
                          Bayar
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600">
                          <CheckCircle2 className="h-3 w-3" /> Lunas
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Create Bill Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Tambah Tagihan ({entity.name})
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-3 space-y-2.5">
              <input
                type="text"
                required
                autoFocus
                placeholder="Nama Tagihan (mis. Listrik PLN / WiFi)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  required
                  placeholder="Nominal IDR"
                  value={amountIdr}
                  onChange={(e) => setAmountIdr(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
                <select
                  value={cycle}
                  onChange={(e) =>
                    setCycle(e.target.value as BookBill["cycle"])
                  }
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                >
                  <option value="MONTHLY">Bulanan</option>
                  <option value="WEEKLY">Mingguan</option>
                  <option value="YEARLY">Tahunan</option>
                  <option value="ONCE">Sekali Bayar</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-medium text-slate-500">
                    Jatuh Tempo
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-medium text-slate-500">
                    Kategori Pengeluaran
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-slate-900"
                  >
                    <option value="">-- Pilih Kategori --</option>
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <input
                type="text"
                placeholder="Catatan (mis. ID Pelanggan 12345)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-rose-600 py-3 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? "Menyimpan..." : "Simpan Tagihan"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Pay Bill Modal */}
      {payingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4 backdrop-blur-xs">
          <form
            onSubmit={handlePaySubmit}
            className="w-full max-w-sm space-y-3 rounded-3xl bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Bayar Tagihan: {payingBill.title}
            </h3>
            <p className="text-[11px] text-slate-500">
              {payingBill.cycle === "ONCE"
                ? "Status akan menjadi Lunas setelah dibayar."
                : `Jatuh tempo otomatis maju ke periode ${CYCLE_LABELS[payingBill.cycle].toLowerCase()} berikutnya.`}
            </p>
            <input
              type="number"
              inputMode="numeric"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900"
            />
            <div>
              <label className="text-[10px] font-medium text-slate-500">
                Bayar Dari Pocket
              </label>
              <select
                value={payAccountId}
                onChange={(e) => setPayAccountId(Number(e.target.value))}
                className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                {data.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatIdr(a.balanceIdr, true)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500">
                Tanggal &amp; Jam Bayar
              </label>
              <input
                type="datetime-local"
                value={payOccurredAt}
                onChange={(e) => setPayOccurredAt(e.target.value)}
                className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPayingBill(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white"
              >
                {saving ? "Memproses..." : "Bayar Sekarang"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Delete Bill Modal */}
      {editingBill && !confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Edit Tagihan</h2>
              <button
                type="button"
                onClick={() => setEditingBill(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-3 space-y-2.5">
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
                <select
                  value={editCycle}
                  onChange={(e) =>
                    setEditCycle(e.target.value as BookBill["cycle"])
                  }
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                >
                  <option value="MONTHLY">Bulanan</option>
                  <option value="WEEKLY">Mingguan</option>
                  <option value="YEARLY">Tahunan</option>
                  <option value="ONCE">Sekali Bayar</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="datetime-local"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-900"
                />
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="">-- Pilih Kategori --</option>
                  {expenseCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                placeholder="Catatan"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(editingBill)}
                  className="flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="col-span-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white"
                >
                  {saving ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Bill */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">Hapus Tagihan?</h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Yakin ingin menghapus tagihan{" "}
              <strong className="text-slate-900">{confirmDelete.title}</strong>?
            </p>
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
                disabled={saving}
                onClick={handleDeleteBill}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white"
              >
                {saving ? "Menghapus..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating + Button */}
      <div className="pointer-events-none fixed bottom-20 left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 justify-end px-4">
        <button
          type="button"
          onClick={() => {
            setDueDate(toLocalDateTimeInput());
            setShowCreateModal(true);
          }}
          aria-label="Tambah Tagihan Baru"
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg shadow-rose-600/30 transition hover:bg-rose-500 active:scale-95"
        >
          <Plus className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
