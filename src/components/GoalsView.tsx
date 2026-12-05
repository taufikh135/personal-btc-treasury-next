"use client";

import { useState } from "react";
import type { BookGoal, TreasuryOverview } from "@/types/treasury";
import { formatIdr } from "@/lib/format";
import { mutateWithOfflineFallback } from "@/lib/offline-sync";
import {
  ArrowLeft,
  CheckCircle2,
  Minus,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from "lucide-react";

interface GoalsViewProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onRefresh: () => Promise<void>;
  onSyncOffline?: () => Promise<void>;
  onOptimistic?: (updater: (prev: TreasuryOverview) => TreasuryOverview) => void;
  onBack: () => void;
}

export function GoalsView({
  data,
  privacyBlur,
  onRefresh,
  onSyncOffline,
  onOptimistic,
  onBack,
}: GoalsViewProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const entity = data.activeEntity;
  const totalCash = data.accounts.reduce((s, a) => s + a.balanceIdr, 0);
  const totalAllocated = data.goals.reduce((s, g) => s + g.currentAmountIdr, 0);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [initialAmount, setInitialAmount] = useState("0");
  const [targetDate, setTargetDate] = useState("");
  const [note, setNote] = useState("");
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [saving, setSaving] = useState(false);

  // Deposit / Withdraw modal
  const [allocGoal, setAllocGoal] = useState<{
    goal: BookGoal;
    action: "DEPOSIT" | "WITHDRAW";
  } | null>(null);
  const [allocAmount, setAllocAmount] = useState("");
  const [allocWithPocket, setAllocWithPocket] = useState(true);
  const [allocAccountId, setAllocAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );

  // Edit / Delete modal
  const [editingGoal, setEditingGoal] = useState<BookGoal | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editIncludeInNetWorth, setEditIncludeInNetWorth] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<BookGoal | null>(null);
  const [refundOnDelete, setRefundOnDelete] = useState(true);
  const [refundAccountId, setRefundAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const targetNum = Number(targetAmount);
    if (!title.trim() || !targetNum || targetNum <= 0) return;
    setSaving(true);
    const initAmt = Number(initialAmount) || 0;
    const payload = {
      entityId: entity.id,
      title: title.trim(),
      targetAmountIdr: targetNum,
      currentAmountIdr: initAmt,
      targetDate: targetDate || undefined,
      note: note || undefined,
      includeInNetWorth,
    };
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Tambah Goal: ${payload.title}`,
        method: "POST",
        url: "/api/goals",
        body: payload,
        isCreate: true,
        onOptimistic: (tempId) => {
          onOptimistic?.((prev) => ({
            ...prev,
            goals: [
              {
                id: tempId,
                entityId: entity.id,
                title: payload.title,
                targetAmountIdr: targetNum,
                currentAmountIdr: initAmt,
                targetDate: payload.targetDate ?? null,
                note: payload.note ?? null,
                includeInNetWorth,
                status: initAmt >= targetNum ? "COMPLETED" : "ACTIVE",
                createdAt: new Date().toISOString(),
              },
              ...prev.goals,
            ],
          }));
        },
      });
      if (result.ok) {
        setTitle("");
        setTargetAmount("");
        setInitialAmount("0");
        setTargetDate("");
        setNote("");
        setIncludeInNetWorth(true);
        setShowCreateModal(false);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleAllocSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!allocGoal) return;
    const amt = Number(allocAmount);
    if (!amt || amt <= 0) return;
    setSaving(true);
    const targetGoal = allocGoal.goal;
    const action = allocGoal.action;
    const accId = allocWithPocket && allocAccountId ? allocAccountId : undefined;
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `${action === "DEPOSIT" ? "Tabung" : "Tarik"} Goal: ${targetGoal.title}`,
        method: "PATCH",
        url: "/api/goals",
        body: {
          action,
          id: targetGoal.id,
          amountIdr: amt,
          accountId: accId,
        },
        onOptimistic: () => {
          onOptimistic?.((prev) => {
            const deltaGoal = action === "DEPOSIT" ? amt : -amt;
            const nextAccounts = accId
              ? prev.accounts.map((a) =>
                  a.id === accId
                    ? { ...a, balanceIdr: a.balanceIdr - deltaGoal }
                    : a
                )
              : prev.accounts;
            return {
              ...prev,
              accounts: nextAccounts,
              goals: prev.goals.map((g) => {
                if (g.id !== targetGoal.id) return g;
                const nextAmt = Math.max(0, g.currentAmountIdr + deltaGoal);
                return {
                  ...g,
                  currentAmountIdr: nextAmt,
                  status: nextAmt >= g.targetAmountIdr ? "COMPLETED" : "ACTIVE",
                };
              }),
            };
          });
        },
      });
      if (result.ok) {
        setAllocGoal(null);
        setAllocAmount("");
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGoal) return;
    const tNum = Number(editTarget);
    if (!editTitle.trim() || !tNum || tNum <= 0) return;
    setSaving(true);
    const target = editingGoal;
    const payload = {
      action: "UPDATE",
      id: target.id,
      title: editTitle.trim(),
      targetAmountIdr: tNum,
      targetDate: editDate || null,
      note: editNote || null,
      includeInNetWorth: editIncludeInNetWorth,
    };
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Edit Goal: ${payload.title}`,
        method: "PATCH",
        url: "/api/goals",
        body: payload,
        onOptimistic: () => {
          onOptimistic?.((prev) => ({
            ...prev,
            goals: prev.goals.map((g) =>
              g.id === target.id
                ? {
                    ...g,
                    title: payload.title,
                    targetAmountIdr: tNum,
                    targetDate: payload.targetDate,
                    note: payload.note,
                    includeInNetWorth: editIncludeInNetWorth,
                    status: g.currentAmountIdr >= tNum ? "COMPLETED" : "ACTIVE",
                  }
                : g
            ),
          }));
        },
      });
      if (result.ok) {
        setEditingGoal(null);
        if (result.offline) await onSyncOffline?.();
        else await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteGoal() {
    if (!confirmDelete) return;
    setSaving(true);
    const target = confirmDelete;
    const returnAccId =
      refundOnDelete && target.currentAmountIdr > 0 && refundAccountId
        ? refundAccountId
        : undefined;
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Hapus Goal: ${target.title}`,
        method: "DELETE",
        url: "/api/goals",
        body: { id: target.id, returnToAccountId: returnAccId },
        onOptimistic: () => {
          onOptimistic?.((prev) => {
            const nextAccounts = returnAccId
              ? prev.accounts.map((a) =>
                  a.id === returnAccId
                    ? { ...a, balanceIdr: a.balanceIdr + target.currentAmountIdr }
                    : a
                )
              : prev.accounts;
            return {
              ...prev,
              accounts: nextAccounts,
              goals: prev.goals.filter((g) => g.id !== target.id),
            };
          });
        },
      });
      if (result.ok) {
        setConfirmDelete(null);
        setEditingGoal(null);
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
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-indigo-600" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Goals · {entity.name}
          </h2>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-indigo-50/70 p-3">
            <p className="text-[10px] font-medium text-indigo-700">
              Terkumpul di Goals
            </p>
            <p
              className={`mt-1 font-mono text-sm font-bold text-indigo-900 ${blurCls}`}
            >
              {formatIdr(totalAllocated)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[10px] font-medium text-slate-500">
              Kas Rekening Pocket
            </p>
            <p
              className={`mt-1 font-mono text-sm font-bold text-slate-900 ${blurCls}`}
            >
              {formatIdr(totalCash)}
            </p>
          </div>
        </div>
      </section>

      {/* Goals List */}
      <section className="space-y-2.5">
        {data.goals.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400 shadow-sm">
            Belum ada Goal di {entity.name}. Tekan tombol + di kanan bawah untuk
            membuat target tabungan.
          </div>
        ) : (
          data.goals.map((g) => {
            const pct =
              g.targetAmountIdr > 0
                ? Math.min(
                    100,
                    Number(
                      ((g.currentAmountIdr / g.targetAmountIdr) * 100).toFixed(
                        1
                      )
                    )
                  )
                : 0;
            const remaining = Math.max(
              0,
              g.targetAmountIdr - g.currentAmountIdr
            );
            return (
              <div
                key={g.id}
                className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold text-slate-900">
                        {g.title}
                      </h3>
                      {g.status === "COMPLETED" && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Tercapai
                        </span>
                      )}
                      {!g.includeInNetWorth && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                          Non-Net Worth
                        </span>
                      )}
                    </div>
                    {g.targetDate && (
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        Target: {g.targetDate}
                      </p>
                    )}
                    {g.note && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {g.note}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGoal(g);
                      setEditTitle(g.title);
                      setEditTarget(String(g.targetAmountIdr));
                      setEditDate(g.targetDate ?? "");
                      setEditNote(g.note ?? "");
                      setEditIncludeInNetWorth(g.includeInNetWorth);
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                    title="Edit / Hapus Goal"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-3">
                  <div className="flex items-baseline justify-between text-xs">
                    <span
                      className={`font-mono font-bold text-indigo-700 ${blurCls}`}
                    >
                      {formatIdr(g.currentAmountIdr)}
                    </span>
                    <span className={`font-mono text-slate-500 ${blurCls}`}>
                      dari {formatIdr(g.targetAmountIdr)} ({pct}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        g.status === "COMPLETED"
                          ? "bg-emerald-500"
                          : "bg-indigo-600"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {remaining > 0 && (
                    <p
                      className={`mt-1 text-[10px] text-slate-400 ${blurCls}`}
                    >
                      Kurang {formatIdr(remaining)} lagi
                    </p>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAllocGoal({ goal: g, action: "DEPOSIT" });
                      setAllocAmount("");
                      setAllocWithPocket(true);
                    }}
                    className="flex items-center justify-center gap-1 rounded-xl bg-emerald-50 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Setor
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAllocGoal({ goal: g, action: "WITHDRAW" });
                      setAllocAmount("");
                      setAllocWithPocket(true);
                    }}
                    className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    <Minus className="h-3.5 w-3.5" /> Tarik
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Create Goal Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Buat Goal Baru ({entity.name})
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
                placeholder="Nama Goal (mis. Dana Darurat / Modal Etalase)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-medium text-slate-500">
                    Target Nominal (IDR)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    placeholder="10000000"
                    value={targetAmount}
                    onChange={(e) => setTargetAmount(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-medium text-slate-500">
                    Alokasi Awal (IDR)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={initialAmount}
                    onChange={(e) => setInitialAmount(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-medium text-slate-500">
                  Target Tanggal (Opsional)
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <input
                type="text"
                placeholder="Catatan (opsional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={includeInNetWorth}
                  onChange={(e) => setIncludeInNetWorth(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>Masukkan ke Net Worth Buku Kas</span>
              </label>
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? "Menyimpan..." : "Simpan Goal"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Deposit / Withdraw Modal */}
      {allocGoal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4 backdrop-blur-xs">
          <form
            onSubmit={handleAllocSubmit}
            className="w-full max-w-sm space-y-3 rounded-3xl bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {allocGoal.action === "DEPOSIT"
                ? "Setor ke Goal:"
                : "Tarik dari Goal:"}{" "}
              {allocGoal.goal.title}
            </h3>
            <input
              type="number"
              inputMode="numeric"
              required
              autoFocus
              placeholder="Nominal IDR"
              value={allocAmount}
              onChange={(e) => setAllocAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900"
            />
            <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={allocWithPocket}
                onChange={(e) => setAllocWithPocket(e.target.checked)}
                className="accent-indigo-600"
              />
              <span>
                {allocGoal.action === "DEPOSIT"
                  ? "Potong saldo dari pocket kas"
                  : "Masukkan dana ke pocket kas"}
              </span>
            </label>
            {allocWithPocket && data.accounts.length > 0 && (
              <select
                value={allocAccountId}
                onChange={(e) => setAllocAccountId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                {data.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatIdr(a.balanceIdr, true)})
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAllocGoal(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`rounded-xl py-2.5 text-xs font-bold text-white ${
                  allocGoal.action === "DEPOSIT"
                    ? "bg-emerald-600"
                    : "bg-indigo-600"
                }`}
              >
                {saving ? "Menyimpan..." : "Konfirmasi"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Delete Goal Modal */}
      {editingGoal && !confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Edit Goal</h2>
              <button
                type="button"
                onClick={() => setEditingGoal(null)}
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
                  value={editTarget}
                  onChange={(e) => setEditTarget(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <input
                type="text"
                placeholder="Catatan"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={editIncludeInNetWorth}
                  onChange={(e) => setEditIncludeInNetWorth(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>Masukkan ke Net Worth Buku Kas</span>
              </label>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setRefundOnDelete(true);
                    setConfirmDelete(editingGoal);
                  }}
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

      {/* Confirm Delete Goal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">Hapus Goal?</h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Yakin ingin menghapus goal{" "}
              <strong className="text-slate-900">{confirmDelete.title}</strong>?
            </p>
            {confirmDelete.currentAmountIdr > 0 && data.accounts.length > 0 && (
              <div className="mt-3 space-y-2">
                <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={refundOnDelete}
                    onChange={(e) => setRefundOnDelete(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>
                    Kembalikan saldo ({formatIdr(confirmDelete.currentAmountIdr)}
                    ) ke pocket
                  </span>
                </label>
                {refundOnDelete && (
                  <select
                    value={refundAccountId}
                    onChange={(e) => setRefundAccountId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                  >
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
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
                onClick={handleDeleteGoal}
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
          onClick={() => setShowCreateModal(true)}
          aria-label="Buat Goal Baru"
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500 active:scale-95"
        >
          <Plus className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
