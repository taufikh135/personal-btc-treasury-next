"use client";

import { useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import { formatBtc, formatDateTime, formatIdr, formatUsd } from "@/lib/format";
import {
  AlertTriangle,
  BellRing,
  Briefcase,
  ChevronRight,
  Layers,
  RefreshCw,
  Scale,
  TrendingUp,
  User,
  X,
} from "lucide-react";

interface MonitorTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onSelectEntity: (id: number) => void;
  onToggleEntityPeg: (id: number, includeInPeg: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function MonitorTab({
  data,
  privacyBlur,
  onSelectEntity,
  onToggleEntityPeg,
  onRefresh,
}: MonitorTabProps) {
  const { peg, aave, market, netEquity, alerts, dueReminders, onChainDebtDeltaUsd } = data;
  const blurCls = privacyBlur ? "blur-sm select-none" : "";

  const [showDebtSync, setShowDebtSync] = useState(false);
  const [syncUsd, setSyncUsd] = useState("");
  const [syncFx, setSyncFx] = useState(String(Math.round(market.usdIdr)));
  const [syncWithPocket, setSyncWithPocket] = useState(true);
  const [syncAccountId, setSyncAccountId] = useState<number>(
    data.peggedAccounts[0]?.id ?? 0
  );
  const [syncing, setSyncing] = useState(false);

  async function handleDebtSync(e: React.FormEvent) {
    e.preventDefault();
    const usd = Number(syncUsd);
    const fx = Number(syncFx);
    if (!usd || usd <= 0 || !fx || fx <= 0) return;
    setSyncing(true);
    try {
      const res = await fetch("/api/debt-lots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: onChainDebtDeltaUsd >= 0 ? "BORROW" : "REPAY",
          amountUsd: usd,
          fxRateUsdIdr: fx,
          assetSymbol: "USDC",
          accountId: syncWithPocket && syncAccountId ? syncAccountId : undefined,
        }),
      });
      if (res.ok) {
        setShowDebtSync(false);
        await onRefresh();
      }
    } finally {
      setSyncing(false);
    }
  }

  const childBooks = data.entities.filter((e) => e.kind !== "TREASURY");
  const totalBooksNetWorth = childBooks.reduce((s, e) => s + e.netWorthIdr, 0);

  const clampedRatio = Math.min(Math.max(peg.pegRatioPct, 0), 130);
  const ratioColor =
    peg.pegRatioPct >= 98 && peg.pegRatioPct <= 105
      ? "text-emerald-600"
      : peg.pegRatioPct >= 90
        ? "text-amber-600"
        : "text-rose-600";

  const barColor =
    peg.pegRatioPct >= 98 && peg.pegRatioPct <= 105
      ? "bg-emerald-500"
      : peg.pegRatioPct >= 90
        ? "bg-amber-500"
        : "bg-rose-500";

  return (
    <div className="space-y-4 pb-4">
      {/* Alerts */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((al) => (
            <div
              key={al.code}
              className={`flex items-start gap-2.5 rounded-2xl border p-3 text-xs ${
                al.level === "CRITICAL"
                  ? "border-rose-200 bg-rose-50 text-rose-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{al.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Due Reminders (Tagihan & Utang/Piutang) */}
      {dueReminders.length > 0 && (
        <section className="rounded-3xl border border-amber-200 bg-amber-50/80 p-3.5 shadow-xs">
          <div className="flex items-center gap-2 text-amber-800">
            <BellRing className="h-4 w-4 shrink-0" />
            <h2 className="text-xs font-bold">
              Pengingat Jatuh Tempo ({dueReminders.length})
            </h2>
          </div>
          <div className="mt-2 space-y-1.5">
            {dueReminders.slice(0, 4).map((r) => (
              <button
                key={`${r.kind}-${r.id}`}
                type="button"
                onClick={() => onSelectEntity(r.entityId)}
                className="flex w-full items-center justify-between rounded-xl bg-white/80 px-3 py-2 text-left text-[11px] hover:bg-white"
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate font-semibold text-slate-800">
                    {r.title}{" "}
                    <span className="font-normal text-slate-500">
                      ({r.entityName})
                    </span>
                  </p>
                  <p
                    className={`text-[10px] ${
                      r.isOverdue
                        ? "font-semibold text-rose-600"
                        : "text-amber-700"
                    }`}
                  >
                    {r.isOverdue ? "Terlambat · " : "Segera · "}
                    {formatDateTime(r.dueDate)}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-mono font-bold text-slate-900 ${blurCls}`}
                >
                  {formatIdr(r.amountIdr)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* On-Chain Debt Lot Sync Banner */}
      {Math.abs(onChainDebtDeltaUsd) >= 0.1 && (
        <section className="flex items-center justify-between gap-3 rounded-3xl border border-indigo-200 bg-indigo-50 p-3.5 text-xs">
          <div>
            <p className="font-bold text-indigo-900">
              {onChainDebtDeltaUsd > 0
                ? "Terdeteksi Borrow Baru On-Chain"
                : "Terdeteksi Repay Utang On-Chain"}
            </p>
            <p className="text-[11px] text-indigo-700">
              Selisih Aave vs Ledger:{" "}
              <strong className="font-mono">
                {onChainDebtDeltaUsd > 0 ? "+" : ""}
                {onChainDebtDeltaUsd.toFixed(2)} USD
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSyncUsd(Math.abs(onChainDebtDeltaUsd).toFixed(2));
              setSyncFx(String(Math.round(market.usdIdr)));
              setShowDebtSync(true);
            }}
            className="flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-[11px] font-bold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Lot
          </button>
        </section>
      )}

      {/* Debt Sync Modal */}
      {showDebtSync && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <form
            onSubmit={handleDebtSync}
            className="w-full max-w-md space-y-3 rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {onChainDebtDeltaUsd >= 0
                  ? "Catat Borrow Lot (Kunci Kurs Entry)"
                  : "Catat Pelunasan Utang (Repay Lot)"}
              </h3>
              <button
                type="button"
                onClick={() => setShowDebtSync(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-medium text-slate-500">
                  Jumlah USD
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={syncUsd}
                  onChange={(e) => setSyncUsd(e.target.value)}
                  className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-slate-500">
                  Kurs Entry USD/IDR
                </label>
                <input
                  type="number"
                  step="1"
                  required
                  value={syncFx}
                  onChange={(e) => setSyncFx(e.target.value)}
                  className="mt-0.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={syncWithPocket}
                onChange={(e) => setSyncWithPocket(e.target.checked)}
                className="accent-indigo-600"
              />
              <span>
                {onChainDebtDeltaUsd >= 0
                  ? "Masukkan hasil konversi IDR ke pocket"
                  : "Potong saldo IDR dari pocket"}
              </span>
            </label>
            {syncWithPocket && data.peggedAccounts.length > 0 && (
              <select
                value={syncAccountId}
                onChange={(e) => setSyncAccountId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                {data.peggedAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatIdr(a.balanceIdr, true)})
                  </option>
                ))}
              </select>
            )}
            <button
              type="submit"
              disabled={syncing}
              className="w-full rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white disabled:opacity-50"
            >
              {syncing ? "Menyimpan..." : "Simpan & Sinkronkan"}
            </button>
          </form>
        </div>
      )}

      {/* 1:1 Currency Board Peg Gauge Card */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-indigo-600" />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              1:1 Net Worth-to-Debt Peg
            </span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              peg.rebalanceAction.status === "PEGGED"
                ? "bg-emerald-100 text-emerald-700"
                : peg.rebalanceAction.status === "SURPLUS"
                  ? "bg-sky-100 text-sky-700"
                  : "bg-rose-100 text-rose-700"
            }`}
          >
            {peg.rebalanceAction.status}
          </span>
        </div>

        <div className="mt-4 flex items-baseline justify-between">
          <div>
            <p className={`text-4xl font-bold tracking-tight ${ratioColor}`}>
              {peg.pegRatioPct.toFixed(1)}%
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Target Invariant: 100.0% (
              {peg.debtSource === "on-chain"
                ? "On-Chain Aave"
                : "Ledger Fallback"}
              )
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-slate-500">Spot USD/IDR</p>
            <p className="font-mono text-sm font-semibold text-slate-800">
              Rp {Math.round(market.usdIdr).toLocaleString("id-ID")}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{
                width: `${Math.min((clampedRatio / 120) * 100, 100)}%`,
              }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-slate-800/70"
              style={{ left: "83.33%" }}
              title="100% Peg Target"
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] text-slate-400">
            <span>0%</span>
            <span className="font-medium text-slate-600">Target 100%</span>
            <span>120%+</span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
          <div>
            <p className="text-[11px] text-slate-500">
              Net Worth Pegged (Tercentang)
            </p>
            <p
              className={`mt-0.5 font-mono text-sm font-bold text-slate-900 ${blurCls}`}
            >
              {formatIdr(peg.totalCashIdr)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-slate-500">
              Utang ({peg.effectiveDebtUsd.toFixed(2)} USD)
            </p>
            <p
              className={`mt-0.5 font-mono text-sm font-bold text-slate-900 ${blurCls}`}
            >
              {formatIdr(peg.totalDebtIdr)}
            </p>
          </div>
        </div>
      </section>

      {/* Pockets of BTC Treasury: Net Worth of Child Books */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pockets: Net Worth Buku Kas
            </h2>
          </div>
          <span className={`font-mono text-xs font-bold text-slate-900 ${blurCls}`}>
            {formatIdr(totalBooksNetWorth, true)}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          Net Worth = Kas + Goals + Piutang - Utang. Centang &quot;1:1 Peg&quot;
          untuk buku kas yang ikut hitungan rasio pegging.
        </p>

        <div className="mt-3 space-y-2.5">
          {childBooks.map((book) => (
            <div
              key={book.id}
              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectEntity(book.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white ${
                      book.kind === "BUSINESS" ? "bg-emerald-600" : "bg-sky-600"
                    }`}
                  >
                    {book.kind === "BUSINESS" ? (
                      <Briefcase className="h-4 w-4" />
                    ) : (
                      <User className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {book.name}
                      </p>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </div>
                    <p className={`font-mono text-xs font-semibold text-indigo-700 ${blurCls}`}>
                      Net Worth: {formatIdr(book.netWorthIdr)}
                    </p>
                  </div>
                </button>

                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={book.includeInPeg}
                    onChange={(e) =>
                      onToggleEntityPeg(book.id, e.target.checked)
                    }
                    className="h-3.5 w-3.5 accent-indigo-600"
                  />
                  <span>1:1 Peg</span>
                </label>
              </div>

              <div className={`mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-200/70 pt-2 text-[10px] ${blurCls}`}>
                <span className="text-slate-600">
                  Kas: <strong className="font-mono text-slate-900">{formatIdr(book.totalCashIdr, true)}</strong>
                </span>
                <span className="text-right text-indigo-700">
                  Goals: <strong className="font-mono">{formatIdr(book.totalGoalsIdr, true)}</strong>
                </span>
                <span className="text-emerald-700">
                  Piutang: <strong className="font-mono">{formatIdr(book.totalReceivableIdr, true)}</strong>
                </span>
                <span className="text-right text-rose-600">
                  Utang: <strong className="font-mono">{formatIdr(book.totalPayableIdr, true)}</strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3-Way Variance Breakdown */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Variance Breakdown
          </h2>
          <span
            className={`font-mono text-xs font-bold ${
              peg.totalVarianceIdr > 0
                ? "text-rose-600"
                : peg.totalVarianceIdr < 0
                  ? "text-emerald-600"
                  : "text-slate-700"
            } ${blurCls}`}
          >
            {peg.totalVarianceIdr > 0 ? "-" : "+"}
            {formatIdr(Math.abs(peg.totalVarianceIdr))}
          </span>
        </div>

        <div className="mt-3 space-y-2 text-xs">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
            <div>
              <p className="font-medium text-slate-800">
                1. Consumption Deficit
              </p>
              <p className="text-[11px] text-slate-500">
                Pengeluaran IDR belum ditutup pemasukan
              </p>
            </div>
            <span className={`font-mono font-semibold text-slate-900 ${blurCls}`}>
              {formatIdr(peg.consumptionDeficitIdr)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
            <div>
              <p className="font-medium text-slate-800">2. FX Drift</p>
              <p className="text-[11px] text-slate-500">
                Entry Avg Rp{" "}
                {Math.round(peg.weightedAvgEntryFx).toLocaleString("id-ID")} vs
                Spot
              </p>
            </div>
            <span className={`font-mono font-semibold text-slate-900 ${blurCls}`}>
              {formatIdr(peg.fxDriftIdr)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
            <div>
              <p className="font-medium text-slate-800">3. Accrued Interest</p>
              <p className="text-[11px] text-slate-500">
                Bunga variabel Aave ({peg.accruedInterestUsd.toFixed(4)} USD)
              </p>
            </div>
            <span className={`font-mono font-semibold text-slate-900 ${blurCls}`}>
              {formatIdr(peg.accruedInterestIdr)}
            </span>
          </div>
        </div>

        <div className="mt-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-3 text-xs">
          <p className="font-semibold text-indigo-800">Rebalance Action</p>
          {peg.rebalanceAction.status === "DEFICIT" ? (
            <p className={`mt-1 text-indigo-900 ${blurCls}`}>
              Setor{" "}
              <span className="font-mono font-bold">
                {formatIdr(peg.rebalanceAction.restoreCashIdr)}
              </span>{" "}
              ke kas buku peg (Restore Peg) ATAU lunasi{" "}
              <span className="font-mono font-bold">
                {formatUsd(peg.rebalanceAction.repayDebtUsd)}
              </span>{" "}
              ke Aave V3.
            </p>
          ) : peg.rebalanceAction.status === "SURPLUS" ? (
            <p className={`mt-1 text-indigo-900 ${blurCls}`}>
              Kas surplus{" "}
              <span className="font-mono font-bold text-emerald-700">
                {formatIdr(peg.rebalanceAction.surplusIdr)}
              </span>
              . Siap untuk Burn Debt (Repay) atau Stack Collateral BTC!
            </p>
          ) : (
            <p className="mt-1 font-medium text-emerald-700">
              Kas IDR dan Utang Aave seimbang sempurna 1:1.
            </p>
          )}
        </div>
      </section>

      {/* Net Equity & Never-Sell BTC Reserve */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              BTC Reserve & Net Equity
            </h2>
          </div>
          <span className="font-mono text-[11px] font-medium text-slate-500">
            BTC {formatUsd(market.btcUsd, 0)}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">
              Agunan BTC (Never-Sell)
            </p>
            <p
              className={`mt-1 font-mono text-sm font-bold text-indigo-700 ${blurCls}`}
            >
              {formatBtc(aave.totalBtcCollateral)}
            </p>
            <p className={`text-[11px] text-slate-500 ${blurCls}`}>
              {formatUsd(aave.totalCollateralUsd)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">BTC Net Equity</p>
            <p
              className={`mt-1 font-mono text-sm font-bold text-emerald-600 ${blurCls}`}
            >
              {formatIdr(netEquity.idr, true)}
            </p>
            <p className={`text-[11px] text-slate-500 ${blurCls}`}>
              {formatUsd(netEquity.usd)}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
