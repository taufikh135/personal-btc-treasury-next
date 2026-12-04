"use client";

import { useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import { formatIdr, formatShortDate } from "@/lib/format";
import { queueOfflineTx, type OfflineTxItem } from "@/lib/offline-db";
import {
  ArrowLeftRight,
  CloudOff,
  Plus,
  RefreshCw,
  Wallet,
} from "lucide-react";

export type LedgerTxType =
  | "BORROW"
  | "SPEND"
  | "RESTORE_PEG"
  | "REPAY_DEBT"
  | "STACK_COLLATERAL"
  | "TRANSFER";

interface LedgerTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  isOnline: boolean;
  pendingOffline: OfflineTxItem[];
  initialTxType?: LedgerTxType;
  onRefresh: () => Promise<void>;
  onSyncOffline: () => Promise<void>;
}

const TX_LABELS: Record<LedgerTxType, { label: string; desc: string }> = {
  SPEND: {
    label: "Spend (Keluar)",
    desc: "Pengeluaran harian IDR. Menambah Consumption Deficit.",
  },
  RESTORE_PEG: {
    label: "Restore 1:1 Peg",
    desc: "Pemasukan IDR masuk kas untuk menutup Consumption Deficit.",
  },
  BORROW: {
    label: "Borrow (Mint Kas)",
    desc: "Pinjam USDT/USDC Aave V3 -> masuk kas IDR (jaga 1:1).",
  },
  REPAY_DEBT: {
    label: "Burn Debt (Repay)",
    desc: "Konversi IDR -> USDT/USDC untuk melunasi utang Aave V3.",
  },
  STACK_COLLATERAL: {
    label: "Stack Collateral",
    desc: "Konversi IDR -> BTC (cbBTC/WBTC) untuk tambah agunan.",
  },
  TRANSFER: {
    label: "Transfer Pocket",
    desc: "Pindah saldo antar-rekening IDR (net kas tetap).",
  },
};

export function LedgerTab({
  data,
  privacyBlur,
  isOnline,
  pendingOffline,
  initialTxType = "SPEND",
  onRefresh,
  onSyncOffline,
}: LedgerTabProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const [txType, setTxType] = useState<LedgerTxType>(initialTxType);
  const [amountIdr, setAmountIdr] = useState("");
  const [amountUsd, setAmountUsd] = useState("");
  const [amountBtc, setAmountBtc] = useState("");
  const [fxRateUsed, setFxRateUsed] = useState(
    String(Math.round(data.market.usdIdr))
  );
  const [fromAccountId, setFromAccountId] = useState<number>(
    data.accounts[0]?.id ?? 0
  );
  const [toAccountId, setToAccountId] = useState<number>(
    data.accounts[1]?.id ?? data.accounts[0]?.id ?? 0
  );
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");

  const [showAddAccount, setShowAddAccount] = useState(false);
  const [newAccName, setNewAccName] = useState("");
  const [newAccType, setNewAccType] = useState<"BANK" | "EWALLET" | "CASH">(
    "BANK"
  );
  const [newAccBal, setNewAccBal] = useState("0");

  const accountMap = new Map(data.accounts.map((a) => [a.id, a.name]));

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
      txType === "SPEND" ||
      txType === "REPAY_DEBT" ||
      txType === "STACK_COLLATERAL" ||
      txType === "TRANSFER";
    const needsTo =
      txType === "BORROW" ||
      txType === "RESTORE_PEG" ||
      txType === "TRANSFER";

    if (
      !isOnline &&
      (txType === "SPEND" || txType === "RESTORE_PEG" || txType === "TRANSFER")
    ) {
      await queueOfflineTx({
        entityId: data.activeEntity.id,
        clientTxId,
        txType,
        amountIdr: idrNum,
        fromAccountId: needsFrom ? fromAccountId : undefined,
        toAccountId: needsTo ? toAccountId : undefined,
        category: category || undefined,
        note: note || undefined,
        occurredAt: new Date().toISOString(),
        status: "PENDING",
      });
      setAmountIdr("");
      setCategory("");
      setNote("");
      setMsg("Tersimpan offline (IndexedDB). Akan sinkron otomatis saat online.");
      setSubmitting(false);
      await onSyncOffline();
      return;
    }

    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityId: data.activeEntity.id,
          clientTxId,
          txType,
          amountIdr: idrNum,
          amountUsd: amountUsd ? Number(amountUsd) : undefined,
          amountBtc: amountBtc ? Number(amountBtc) : undefined,
          fxRateUsed: fxRateUsed ? Number(fxRateUsed) : undefined,
          fromAccountId: needsFrom ? fromAccountId : undefined,
          toAccountId: needsTo ? toAccountId : undefined,
          category: category || undefined,
          note: note || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Gagal mencatat transaksi");

      setAmountIdr("");
      setAmountUsd("");
      setAmountBtc("");
      setCategory("");
      setNote("");
      setMsg("Transaksi berhasil dicatat.");
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!newAccName.trim()) return;
    await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityId: data.activeEntity.id,
        name: newAccName.trim(),
        type: newAccType,
        balanceIdr: Number(newAccBal) || 0,
      }),
    });
    setNewAccName("");
    setNewAccBal("0");
    setShowAddAccount(false);
    await onRefresh();
  }

  return (
    <div className="space-y-4 pb-4">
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

      {/* Multi-Account Pockets */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-indigo-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pockets IDR (Pribadi)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowAddAccount(!showAddAccount)}
            className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
          >
            <Plus className="h-3 w-3" /> Pocket
          </button>
        </div>

        {showAddAccount && (
          <form
            onSubmit={handleAddAccount}
            className="mt-3 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3"
          >
            <input
              type="text"
              placeholder="Nama Rekening (mis. Mandiri)"
              value={newAccName}
              onChange={(e) => setNewAccName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none"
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

        <div className="mt-3 grid grid-cols-2 gap-2">
          {data.accounts.map((acc) => (
            <div
              key={acc.id}
              className="rounded-2xl border border-slate-100 bg-slate-50 p-3"
            >
              <div className="flex items-center justify-between">
                <span className="truncate text-xs font-medium text-slate-700">
                  {acc.name}
                </span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-medium text-slate-600">
                  {acc.type}
                </span>
              </div>
              <p
                className={`mt-1 font-mono text-xs font-bold text-slate-900 ${blurCls}`}
              >
                {formatIdr(acc.balanceIdr)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Dual-Ledger Form */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Catat Transaksi Dual-Ledger
        </h2>

        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {(Object.keys(TX_LABELS) as LedgerTxType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTxType(t)}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                txType === t
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {TX_LABELS[t].label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {TX_LABELS[txType].desc}
        </p>

        <form onSubmit={handleSubmitTx} className="mt-3 space-y-3">
          <div>
            <label className="text-[11px] font-medium text-slate-500">
              Nominal IDR
            </label>
            <input
              type="number"
              inputMode="numeric"
              required
              placeholder="Contoh: 150000"
              value={amountIdr}
              onChange={(e) => setAmountIdr(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
            />
          </div>

          {(txType === "BORROW" || txType === "REPAY_DEBT") && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Jumlah USDT/USDC
                </label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="100.00"
                  value={amountUsd}
                  onChange={(e) => setAmountUsd(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Kurs USD/IDR
                </label>
                <input
                  type="number"
                  step="1"
                  value={fxRateUsed}
                  onChange={(e) => setFxRateUsed(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
            </div>
          )}

          {txType === "STACK_COLLATERAL" && (
            <div>
              <label className="text-[11px] font-medium text-slate-500">
                Jumlah BTC Diperoleh
              </label>
              <input
                type="number"
                step="0.00000001"
                placeholder="0.00100000"
                value={amountBtc}
                onChange={(e) => setAmountBtc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(txType === "SPEND" ||
              txType === "REPAY_DEBT" ||
              txType === "STACK_COLLATERAL" ||
              txType === "TRANSFER") && (
              <div>
                <label className="text-[11px] font-medium text-slate-500">
                  Dari Pocket
                </label>
                <select
                  value={fromAccountId}
                  onChange={(e) => setFromAccountId(Number(e.target.value))}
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

            {(txType === "BORROW" ||
              txType === "RESTORE_PEG" ||
              txType === "TRANSFER") && (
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

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Kategori (Makan, Tagihan)"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              placeholder="Catatan singkat"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          {msg && <p className="text-xs font-medium text-emerald-600">{msg}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {submitting
              ? "Menyimpan..."
              : isOnline
                ? `Simpan ${TX_LABELS[txType].label}`
                : "Simpan Offline (Auto-Sync)"}
          </button>
        </form>
      </section>

      {/* Transaction History */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="h-4 w-4 text-slate-500" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Riwayat Transaksi
          </h2>
        </div>

        <div className="mt-3 space-y-2">
          {data.transactions.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">
              Belum ada transaksi tercatat.
            </p>
          ) : (
            data.transactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                      {tx.txType}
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
                    {tx.toAccountId ? accountMap.get(tx.toAccountId) ?? "" : ""}
                    {tx.note ? ` · ${tx.note}` : ""}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {formatShortDate(tx.occurredAt)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p
                    className={`font-mono font-semibold text-slate-900 ${blurCls}`}
                  >
                    {formatIdr(tx.amountIdr)}
                  </p>
                  {tx.amountUsd && (
                    <p
                      className={`font-mono text-[10px] text-slate-500 ${blurCls}`}
                    >
                      ${Number(tx.amountUsd).toFixed(2)}
                    </p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
