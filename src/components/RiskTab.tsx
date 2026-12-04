"use client";

import { useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import { runStressTest } from "@/lib/accounting";
import { formatBtc, formatIdr, formatUsd } from "@/lib/format";
import { Activity, ShieldAlert, Sliders } from "lucide-react";

interface RiskTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onGoSettings: () => void;
}

export function RiskTab({ data, privacyBlur, onGoSettings }: RiskTabProps) {
  const { aave, market, settings, peg } = data;
  const blurCls = privacyBlur ? "blur-sm select-none" : "";

  const [btcDropPct, setBtcDropPct] = useState(30);
  const [fxRisePct, setFxRisePct] = useState(10);

  const effectiveDebt = aave.isConfigured
    ? aave.totalDebtUsd
    : peg.effectiveDebtUsd;

  const sim = runStressTest({
    totalBtcCollateral: aave.totalBtcCollateral,
    currentBtcPriceUsd: market.btcUsd,
    totalDebtUsd: effectiveDebt,
    liquidationThresholdPct: aave.liquidationThresholdPct || 78,
    spotFxUsdIdr: market.usdIdr,
    btcDropPct,
    fxRisePct,
    targetSafeHf: settings.hfAlertThreshold || 2.5,
  });

  const hfColor =
    aave.healthFactor >= 2.5
      ? "text-emerald-600"
      : aave.healthFactor >= 1.5
        ? "text-amber-600"
        : "text-rose-600";

  return (
    <div className="space-y-4 pb-4">
      {/* Aave V3 Base Lending Hub */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Aave V3 Base (Read-Only)
            </h2>
          </div>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
            Base Mainnet
          </span>
        </div>

        {!aave.isConfigured ? (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
            <p className="text-xs text-slate-600">
              Alamat wallet publik Base belum diatur.
            </p>
            <button
              type="button"
              onClick={onGoSettings}
              className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Atur Alamat Wallet
            </button>
          </div>
        ) : (
          <>
            {aave.error && (
              <p className="mt-2 text-xs text-rose-600">
                RPC Warning: {aave.error}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-slate-50 p-3">
                <p className="text-[11px] text-slate-500">Health Factor</p>
                <p className={`mt-1 font-mono text-2xl font-bold ${hfColor}`}>
                  {aave.totalDebtUsd === 0 ? "∞" : aave.healthFactor.toFixed(2)}
                </p>
                <p className="text-[10px] text-slate-400">
                  Batas aman &ge; {settings.hfAlertThreshold.toFixed(2)}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-3">
                <p className="text-[11px] text-slate-500">
                  Harga Likuidasi BTC
                </p>
                <p
                  className={`mt-1 font-mono text-lg font-bold text-rose-600 ${blurCls}`}
                >
                  {aave.btcLiquidationPriceUsd
                    ? formatUsd(aave.btcLiquidationPriceUsd, 0)
                    : "-"}
                </p>
                <p className="text-[10px] text-slate-400">HF = 1.00</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-slate-50 p-2.5">
                <p className="text-[10px] text-slate-500">Agunan BTC</p>
                <p
                  className={`mt-0.5 font-mono text-xs font-semibold text-indigo-700 ${blurCls}`}
                >
                  {aave.totalBtcCollateral.toFixed(4)}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-2.5">
                <p className="text-[10px] text-slate-500">Utang USD</p>
                <p
                  className={`mt-0.5 font-mono text-xs font-semibold text-slate-900 ${blurCls}`}
                >
                  {formatUsd(aave.totalDebtUsd)}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-2.5">
                <p className="text-[10px] text-slate-500">Borrow APY</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-sky-600">
                  {aave.weightedBorrowApyPct.toFixed(2)}%
                </p>
              </div>
            </div>

            {aave.assets.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {aave.assets.map((asset) => (
                  <div
                    key={asset.underlyingAsset}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800">
                      {asset.symbol}
                    </span>
                    <div className={`text-right font-mono ${blurCls}`}>
                      {asset.collateralAmount > 0 && (
                        <span className="text-emerald-700">
                          +{asset.collateralAmount.toFixed(5)} (
                          {formatUsd(asset.collateralUsd)})
                        </span>
                      )}
                      {asset.debtAmount > 0 && (
                        <span className="text-rose-600">
                          -{asset.debtAmount.toFixed(2)} (APY{" "}
                          {asset.borrowApyPct.toFixed(2)}%)
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Stress-Test Simulator */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-indigo-600" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Stress-Test Simulator
          </h2>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-600">Penurunan Harga BTC</span>
              <span className="font-mono font-bold text-rose-600">
                -{btcDropPct}% ({formatUsd(sim.simulatedBtcPriceUsd, 0)})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={80}
              step={5}
              value={btcDropPct}
              onChange={(e) => setBtcDropPct(Number(e.target.value))}
              className="mt-2 w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-600">Kenaikan Kurs USD/IDR</span>
              <span className="font-mono font-bold text-indigo-600">
                +{fxRisePct}% (Rp{" "}
                {Math.round(sim.simulatedFxUsdIdr).toLocaleString("id-ID")})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={50}
              step={2}
              value={fxRisePct}
              onChange={(e) => setFxRisePct(Number(e.target.value))}
              className="mt-2 w-full accent-indigo-600"
            />
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Simulasi Health Factor</span>
            <span
              className={`font-mono text-base font-bold ${
                sim.isLiquidated
                  ? "text-rose-600"
                  : sim.isAtRisk
                    ? "text-amber-600"
                    : "text-emerald-600"
              }`}
            >
              {effectiveDebt === 0 ? "∞" : sim.simulatedHf.toFixed(2)}
              {sim.isLiquidated ? " (LIKUIDASI!)" : ""}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Simulasi Nilai Utang (IDR)</span>
            <span
              className={`font-mono font-semibold text-slate-900 ${blurCls}`}
            >
              {formatIdr(sim.simulatedDebtIdr)}
            </span>
          </div>

          {sim.isAtRisk && (
            <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[11px] text-rose-800">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Mitigasi ke HF {settings.hfAlertThreshold.toFixed(1)}:</span>
              </div>
              <p className={`mt-1 ${blurCls}`}>
                Tambah agunan{" "}
                <strong className="font-mono">
                  {formatBtc(sim.additionalBtcNeeded)}
                </strong>{" "}
                ATAU lunasi utang{" "}
                <strong className="font-mono">
                  {formatUsd(sim.debtRepayUsdNeeded)}
                </strong>{" "}
                ({formatIdr(sim.debtRepayIdrNeeded)}).
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
