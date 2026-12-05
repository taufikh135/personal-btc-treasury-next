"use client";

import { useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import { formatIdr, formatShortDate } from "@/lib/format";
import { mutateWithOfflineFallback } from "@/lib/offline-sync";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ClipboardCheck,
  Pencil,
  Plus,
  SlidersHorizontal,
  Tag,
  Trash2,
  Wallet,
  X,
} from "lucide-react";

type AccountSection = "menu" | "sensus" | "pockets" | "categories" | "settings";

interface BookAccountTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onRefresh: () => Promise<void>;
  onSyncOffline?: () => Promise<void>;
  onOptimistic?: (updater: (prev: TreasuryOverview) => TreasuryOverview) => void;
  onArchiveBook: (id: number) => Promise<void>;
}

export function BookAccountTab({
  data,
  privacyBlur,
  onRefresh,
  onSyncOffline,
  onOptimistic,
  onArchiveBook,
}: BookAccountTabProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const entity = data.activeEntity;
  const [section, setSection] = useState<AccountSection>("menu");

  // Book settings state
  const [bookName, setBookName] = useState(entity.name);
  const [bookKind, setBookKind] = useState<"PERSONAL" | "BUSINESS">(
    entity.kind === "BUSINESS" ? "BUSINESS" : "PERSONAL"
  );
  const [includeInPeg, setIncludeInPeg] = useState(entity.includeInPeg);
  const [savingBook, setSavingBook] = useState(false);
  const [bookMsg, setBookMsg] = useState("");
  const [confirmArchiveBook, setConfirmArchiveBook] = useState(false);

  // Add / Edit Pocket state
  const [showAddPocket, setShowAddPocket] = useState(false);
  const [newAccName, setNewAccName] = useState("");
  const [newAccType, setNewAccType] = useState<"BANK" | "EWALLET" | "CASH">(
    "CASH"
  );
  const [newAccBal, setNewAccBal] = useState("0");
  const [editingPocketId, setEditingPocketId] = useState<number | null>(null);
  const [editingPocketName, setEditingPocketName] = useState("");
  const [confirmDeletePocket, setConfirmDeletePocket] = useState<{
    id: number;
    name: string;
  } | null>(null);

  // Add / Edit Category state
  const [newCatName, setNewCatName] = useState("");
  const [newCatKind, setNewCatKind] = useState<"EXPENSE" | "INCOME" | "BOTH">(
    "EXPENSE"
  );
  const [newCatBudget, setNewCatBudget] = useState("");
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState("");
  const [editingCatBudget, setEditingCatBudget] = useState("");
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<{
    id: number;
    name: string;
  } | null>(null);

  // Sensus Saldo state
  const [actuals, setActuals] = useState<Record<number, string>>(() =>
    Object.fromEntries(data.accounts.map((a) => [a.id, String(a.balanceIdr)]))
  );
  const [auditNote, setAuditNote] = useState("");
  const [savingAudit, setSavingAudit] = useState(false);
  const [auditMsg, setAuditMsg] = useState("");

  async function handleSaveBook(e: React.FormEvent) {
    e.preventDefault();
    if (!bookName.trim()) return;
    setSavingBook(true);
    setBookMsg("");
    const trimmed = bookName.trim();
    try {
      const result = await mutateWithOfflineFallback({
        entityId: entity.id,
        label: `Ubah Buku Kas: ${trimmed}`,
        method: "PATCH",
        url: "/api/entities",
        body: {
          id: entity.id,
          name: trimmed,
          kind: bookKind,
          includeInPeg,
        },
        onOptimistic: () => {
          onOptimistic?.((prev) => ({
            ...prev,
            activeEntity: {
              ...prev.activeEntity,
              name: trimmed,
              kind: bookKind,
              includeInPeg,
            },
            entities: prev.entities.map((ent) =>
              ent.id === entity.id
                ? { ...ent, name: trimmed, kind: bookKind, includeInPeg }
                : ent
            ),
          }));
        },
      });
      if (!result.ok) throw new Error(result.error ?? "Gagal menyimpan profil buku kas");
      setBookMsg(
        result.offline
          ? "Tersimpan offline. Akan sinkron saat online."
          : "Pengaturan buku kas disimpan."
      );
      if (result.offline) await onSyncOffline?.();
      else await onRefresh();
    } catch (err) {
      setBookMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingBook(false);
    }
  }

  async function handleAddPocket(e: React.FormEvent) {
    e.preventDefault();
    if (!newAccName.trim()) return;
    const name = newAccName.trim();
    const bal = Number(newAccBal) || 0;
    const result = await mutateWithOfflineFallback({
      entityId: entity.id,
      label: `Tambah Rekening: ${name}`,
      method: "POST",
      url: "/api/accounts",
      body: {
        entityId: entity.id,
        name,
        type: newAccType,
        balanceIdr: bal,
      },
      isCreate: true,
      onOptimistic: (tempId) => {
        onOptimistic?.((prev) => {
          const nextAccounts = [
            ...prev.accounts,
            {
              id: tempId,
              entityId: entity.id,
              groupKind: entity.kind === "BUSINESS" ? "BUSINESS" : "PERSONAL",
              includeInPeg: entity.includeInPeg,
              name,
              type: newAccType,
              balanceIdr: bal,
              isActive: true,
            } as TreasuryOverview["accounts"][number],
          ];
          return {
            ...prev,
            accounts: nextAccounts,
          };
        });
      },
    });
    setNewAccName("");
    setNewAccBal("0");
    setShowAddPocket(false);
    if (result.offline) await onSyncOffline?.();
    else await onRefresh();
  }

  async function handleRenamePocket(id: number) {
    if (!editingPocketName.trim()) return;
    const name = editingPocketName.trim();
    const result = await mutateWithOfflineFallback({
      entityId: entity.id,
      label: `Rename Rekening: ${name}`,
      method: "PATCH",
      url: "/api/accounts",
      body: { id, name },
      onOptimistic: () => {
        onOptimistic?.((prev) => ({
          ...prev,
          accounts: prev.accounts.map((a) => (a.id === id ? { ...a, name } : a)),
        }));
      },
    });
    setEditingPocketId(null);
    if (result.offline) await onSyncOffline?.();
    else await onRefresh();
  }

  async function handleDeletePocket(id: number) {
    const result = await mutateWithOfflineFallback({
      entityId: entity.id,
      label: "Hapus Rekening",
      method: "PATCH",
      url: "/api/accounts",
      body: { id, isActive: false },
      onOptimistic: () => {
        onOptimistic?.((prev) => {
          const nextAccounts = prev.accounts.filter((a) => a.id !== id);
          return {
            ...prev,
            accounts: nextAccounts,
          };
        });
      },
    });
    if (result.offline) await onSyncOffline?.();
    else await onRefresh();
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const name = newCatName.trim();
    const budget = newCatBudget ? Number(newCatBudget) : null;
    const result = await mutateWithOfflineFallback({
      entityId: entity.id,
      label: `Tambah Kategori: ${name}`,
      method: "POST",
      url: "/api/categories",
      body: {
        entityId: entity.id,
        name,
        kind: newCatKind,
        monthlyBudgetIdr: budget,
      },
      isCreate: true,
      onOptimistic: (tempId) => {
        onOptimistic?.((prev) => ({
          ...prev,
          categories: [
            ...prev.categories,
            {
              id: tempId,
              entityId: entity.id,
              name,
              kind: newCatKind,
              monthlyBudgetIdr: budget,
              isActive: true,
            },
          ],
        }));
      },
    });
    setNewCatName("");
    setNewCatBudget("");
    if (result.offline) await onSyncOffline?.();
    else await onRefresh();
  }

  async function handleRenameCategory(id: number) {
    if (!editingCatName.trim()) return;
    const name = editingCatName.trim();
    const budget = editingCatBudget ? Number(editingCatBudget) : null;
    const result = await mutateWithOfflineFallback({
      entityId: entity.id,
      label: `Edit Kategori: ${name}`,
      method: "PATCH",
      url: "/api/categories",
      body: {
        id,
        name,
        monthlyBudgetIdr: budget,
      },
      onOptimistic: () => {
        onOptimistic?.((prev) => ({
          ...prev,
          categories: prev.categories.map((c) =>
            c.id === id ? { ...c, name, monthlyBudgetIdr: budget } : c
          ),
        }));
      },
    });
    setEditingCatId(null);
    if (result.offline) await onSyncOffline?.();
    else await onRefresh();
  }

  async function handleDeleteCategory(id: number) {
    const result = await mutateWithOfflineFallback({
      entityId: entity.id,
      label: "Hapus Kategori",
      method: "PATCH",
      url: "/api/categories",
      body: { id, isActive: false },
      onOptimistic: () => {
        onOptimistic?.((prev) => ({
          ...prev,
          categories: prev.categories.filter((c) => c.id !== id),
        }));
      },
    });
    if (result.offline) await onSyncOffline?.();
    else await onRefresh();
  }

  async function handleSubmitAudit(e: React.FormEvent) {
    e.preventDefault();
    setSavingAudit(true);
    setAuditMsg("");
    try {
      const audits = data.accounts.map((acc) => ({
        accountId: acc.id,
        actualBalanceIdr: Number(actuals[acc.id] ?? acc.balanceIdr),
        note: auditNote || undefined,
      }));
      const res = await fetch("/api/audits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audits }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan sensus saldo");
      setAuditMsg("Sensus saldo tersimpan & saldo sistem disinkronkan.");
      setAuditNote("");
      await onRefresh();
    } catch (err) {
      setAuditMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingAudit(false);
    }
  }

  return (
    <div className="space-y-4 pb-4">
      {/* Confirmation Modals */}
      {confirmArchiveBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">
              Hapus / Arsipkan Buku Kas?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Buku kas <strong className="text-slate-900">{entity.name}</strong>{" "}
              akan disembunyikan dari daftar aktif. Riwayat transaksi tetap aman
              di database.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmArchiveBook(false)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmArchiveBook(false);
                  await onArchiveBook(entity.id);
                }}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeletePocket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">
              Hapus Rekening / Pocket?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Yakin ingin menonaktifkan rekening{" "}
              <strong className="text-slate-900">
                {confirmDeletePocket.name}
              </strong>
              ?
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeletePocket(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeletePocket.id;
                  setConfirmDeletePocket(null);
                  await handleDeletePocket(id);
                }}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteCat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">
              Hapus Kategori?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Yakin ingin menghapus kategori{" "}
              <strong className="text-slate-900">
                {confirmDeleteCat.name}
              </strong>
              ?
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteCat(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeleteCat.id;
                  setConfirmDeleteCat(null);
                  await handleDeleteCategory(id);
                }}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* List Menu View */}
      {section === "menu" && (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Menu Akun · {entity.name}
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => {
                setActuals(
                  Object.fromEntries(
                    data.accounts.map((a) => [a.id, String(a.balanceIdr)])
                  )
                );
                setSection("sensus");
              }}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <ClipboardCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Sensus Saldo
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Cocokkan saldo riil bank/e-wallet dengan sistem
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => setSection("pockets")}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Wallet className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Rekening / Pocket
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {data.accounts.length} rekening aktif terdaftar
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => setSection("categories")}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                  <Tag className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Kategori Transaksi
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {data.categories.length} kategori pemasukan &amp; pengeluaran
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => setSection("settings")}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Pengaturan Buku Kas
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Edit nama, tipe, status 1:1 Peg, atau hapus buku
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>
          </div>
        </section>
      )}

      {/* Back Button when inside sub-section */}
      {section !== "menu" && (
        <button
          type="button"
          onClick={() => setSection("menu")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Menu Akun
        </button>
      )}

      {/* 1. Sensus Saldo Section */}
      {section === "sensus" && (
        <div className="space-y-4">
          <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Sensus Saldo ({entity.name})
              </h2>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Cocokkan saldo riil di aplikasi bank/e-wallet dengan catatan
              sistem.
            </p>

            <form onSubmit={handleSubmitAudit} className="mt-3 space-y-2.5">
              {data.accounts.map((acc) => {
                const actualVal = Number(actuals[acc.id] ?? acc.balanceIdr);
                const diff = actualVal - acc.balanceIdr;
                return (
                  <div
                    key={acc.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">
                        {acc.name}
                      </span>
                      <span
                        className={`font-mono text-[11px] text-slate-500 ${blurCls}`}
                      >
                        Sistem: {formatIdr(acc.balanceIdr)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        value={actuals[acc.id] ?? ""}
                        onChange={(e) =>
                          setActuals((prev) => ({
                            ...prev,
                            [acc.id]: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500"
                      />
                      {diff !== 0 && (
                        <span
                          className={`shrink-0 font-mono text-[11px] font-semibold ${
                            diff > 0 ? "text-emerald-600" : "text-rose-600"
                          }`}
                        >
                          {diff > 0 ? "+" : ""}
                          {formatIdr(diff)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              <input
                type="text"
                placeholder="Catatan audit (opsional)"
                value={auditNote}
                onChange={(e) => setAuditNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />

              {auditMsg && (
                <p className="text-xs font-medium text-emerald-600">
                  {auditMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={savingAudit}
                className="w-full rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {savingAudit ? "Menyimpan Audit..." : "Simpan Sensus Saldo"}
              </button>
            </form>
          </section>

          {data.audits.length > 0 && (
            <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Riwayat Sensus Terakhir
              </h3>
              <div className="mt-2 space-y-1.5">
                {data.audits.slice(0, 5).map((aud) => (
                  <div
                    key={aud.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-500">
                      {formatShortDate(aud.auditedAt)}
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        aud.varianceIdr === 0
                          ? "text-emerald-600"
                          : "text-amber-600"
                      } ${blurCls}`}
                    >
                      Selisih: {formatIdr(aud.varianceIdr)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 2. Rekening / Pocket Section */}
      {section === "pockets" && (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-indigo-600" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Rekening / Pocket ({data.accounts.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAddPocket(!showAddPocket)}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3 w-3" /> Pocket
            </button>
          </div>

          {showAddPocket && (
            <form
              onSubmit={handleAddPocket}
              className="mt-3 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3"
            >
              <input
                type="text"
                required
                placeholder="Nama Rekening (mis. BCA / QRIS Toko)"
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newAccType}
                  onChange={(e) =>
                    setNewAccType(e.target.value as "BANK" | "EWALLET" | "CASH")
                  }
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="BANK">Bank</option>
                  <option value="EWALLET">E-Wallet</option>
                  <option value="CASH">Tunai</option>
                </select>
                <input
                  type="number"
                  placeholder="Saldo awal IDR"
                  value={newAccBal}
                  onChange={(e) => setNewAccBal(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white"
              >
                Simpan Pocket
              </button>
            </form>
          )}

          <div className="mt-3 space-y-2">
            {data.accounts.map((acc) => {
              const isEditing = editingPocketId === acc.id;
              return (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs"
                >
                  {isEditing ? (
                    <div className="flex flex-1 items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={editingPocketName}
                        onChange={(e) => setEditingPocketName(e.target.value)}
                        className="w-full rounded-xl border border-indigo-300 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenamePocket(acc.id)}
                        className="rounded-lg bg-indigo-600 p-1.5 text-white"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPocketId(null)}
                        className="rounded-lg bg-slate-200 p-1.5 text-slate-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-800">
                            {acc.name}
                          </span>
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] text-slate-600">
                            {acc.type}
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 font-mono text-[11px] text-slate-500 ${blurCls}`}
                        >
                          {formatIdr(acc.balanceIdr)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPocketId(acc.id);
                            setEditingPocketName(acc.name);
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-indigo-600"
                          title="Edit Nama Rekening"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeletePocket({
                              id: acc.id,
                              name: acc.name,
                            })
                          }
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600"
                          title="Hapus Rekening"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Kategori Transaksi Section */}
      {section === "categories" && (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-sky-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Kategori Transaksi ({data.categories.length})
            </h2>
          </div>

          <form onSubmit={handleAddCategory} className="mt-3 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="Nama kategori baru"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="col-span-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
              <select
                value={newCatKind}
                onChange={(e) =>
                  setNewCatKind(
                    e.target.value as "EXPENSE" | "INCOME" | "BOTH"
                  )
                }
                className="rounded-xl border border-slate-300 bg-slate-50 px-2 py-2 text-xs text-slate-900"
              >
                <option value="EXPENSE">Keluar</option>
                <option value="INCOME">Masuk</option>
                <option value="BOTH">Keduanya</option>
              </select>
            </div>
            {newCatKind !== "INCOME" && (
              <input
                type="number"
                inputMode="numeric"
                placeholder="Budget Bulanan IDR (opsional, mis. 2000000)"
                value={newCatBudget}
                onChange={(e) => setNewCatBudget(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
              />
            )}
            <button
              type="submit"
              className="w-full rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white"
            >
              Tambah Kategori
            </button>
          </form>

          <div className="mt-3 space-y-1.5">
            {data.categories.map((cat) => {
              const isEditing = editingCatId === cat.id;
              return (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  {isEditing ? (
                    <div className="flex flex-1 flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={editingCatName}
                        onChange={(e) => setEditingCatName(e.target.value)}
                        className="min-w-[110px] flex-1 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none"
                      />
                      <input
                        type="number"
                        inputMode="numeric"
                        placeholder="Budget/bln"
                        value={editingCatBudget}
                        onChange={(e) => setEditingCatBudget(e.target.value)}
                        className="w-24 rounded-lg border border-indigo-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameCategory(cat.id)}
                        className="rounded-lg bg-indigo-600 p-1 text-white"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCatId(null)}
                        className="rounded-lg bg-slate-200 p-1 text-slate-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            cat.kind === "INCOME"
                              ? "bg-emerald-100 text-emerald-700"
                              : cat.kind === "EXPENSE"
                                ? "bg-rose-100 text-rose-700"
                                : "bg-indigo-100 text-indigo-700"
                          }`}
                        >
                          {cat.kind === "INCOME"
                            ? "MASUK"
                            : cat.kind === "EXPENSE"
                              ? "KELUAR"
                              : "SEMUA"}
                        </span>
                        <div>
                          <span className="font-medium text-slate-800">
                            {cat.name}
                          </span>
                          {cat.monthlyBudgetIdr && (
                            <p className="font-mono text-[10px] text-slate-400">
                              Budget: {formatIdr(cat.monthlyBudgetIdr, true)}/bln
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatId(cat.id);
                            setEditingCatName(cat.name);
                            setEditingCatBudget(
                              cat.monthlyBudgetIdr
                                ? String(cat.monthlyBudgetIdr)
                                : ""
                            );
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-white hover:text-indigo-600"
                          title="Edit Kategori"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteCat({ id: cat.id, name: cat.name })
                          }
                          className="rounded p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                          title="Hapus Kategori"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Pengaturan Buku Kas Section */}
      {section === "settings" && (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-700" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Pengaturan Buku Kas
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setConfirmArchiveBook(true)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Hapus Buku
            </button>
          </div>

          <form onSubmit={handleSaveBook} className="mt-3 space-y-3">
            <div>
              <label className="text-[11px] font-medium text-slate-500">
                Nama Buku Kas
              </label>
              <input
                type="text"
                required
                value={bookName}
                onChange={(e) => setBookName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Jenis Buku Kas
                </label>
                <select
                  value={bookKind}
                  onChange={(e) =>
                    setBookKind(e.target.value as "PERSONAL" | "BUSINESS")
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
                >
                  <option value="PERSONAL">Pribadi</option>
                  <option value="BUSINESS">Bisnis</option>
                </select>
              </div>

              <label className="mt-5 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={includeInPeg}
                  onChange={(e) => setIncludeInPeg(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>Ikut 1:1 Peg</span>
              </label>
            </div>

            {bookMsg && (
              <p className="text-xs font-medium text-emerald-600">{bookMsg}</p>
            )}

            <button
              type="submit"
              disabled={savingBook}
              className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingBook ? "Menyimpan..." : "Simpan Profil Buku Kas"}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
