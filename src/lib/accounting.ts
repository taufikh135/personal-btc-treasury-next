export interface DebtLotInput {
  remainingUsd: number;
  entryFxRate: number;
}

export interface PegSummary {
  totalCashIdr: number;
  onChainDebtUsd: number;
  ledgerPrincipalUsd: number;
  effectiveDebtUsd: number;
  debtSource: "on-chain" | "ledger";
  spotFxUsdIdr: number;
  weightedAvgEntryFx: number;
  totalDebtIdr: number;
  pegRatioPct: number;
  totalVarianceIdr: number;
  consumptionDeficitIdr: number;
  fxDriftIdr: number;
  accruedInterestUsd: number;
  accruedInterestIdr: number;
  rebalanceAction: {
    status: "PEGGED" | "DEFICIT" | "SURPLUS";
    restoreCashIdr: number;
    repayDebtUsd: number;
    surplusIdr: number;
  };
}

export function calculatePegSummary(params: {
  totalCashIdr: number;
  onChainDebtUsd: number;
  isOnChainConfigured: boolean;
  spotFxUsdIdr: number;
  debtLots: DebtLotInput[];
}): PegSummary {
  const { totalCashIdr, onChainDebtUsd, isOnChainConfigured, spotFxUsdIdr, debtLots } =
    params;

  let ledgerPrincipalUsd = 0;
  let weightedFxNumerator = 0;
  for (const lot of debtLots) {
    if (lot.remainingUsd > 0) {
      ledgerPrincipalUsd += lot.remainingUsd;
      weightedFxNumerator += lot.remainingUsd * lot.entryFxRate;
    }
  }

  const weightedAvgEntryFx =
    ledgerPrincipalUsd > 0 ? weightedFxNumerator / ledgerPrincipalUsd : spotFxUsdIdr;

  const useOnChain = isOnChainConfigured && onChainDebtUsd > 0;
  const effectiveDebtUsd = useOnChain ? onChainDebtUsd : ledgerPrincipalUsd;
  const debtSource = useOnChain ? "on-chain" : "ledger";

  const totalDebtIdr = Math.round(effectiveDebtUsd * spotFxUsdIdr);
  const pegRatioPct =
    totalDebtIdr > 0
      ? Number(((totalCashIdr / totalDebtIdr) * 100).toFixed(2))
      : totalCashIdr > 0
        ? 100
        : 100;

  const totalVarianceIdr = totalDebtIdr - totalCashIdr;

  const fxDriftIdr =
    ledgerPrincipalUsd > 0
      ? Math.round(ledgerPrincipalUsd * (spotFxUsdIdr - weightedAvgEntryFx))
      : 0;

  const accruedInterestUsd = useOnChain
    ? Math.max(0, onChainDebtUsd - ledgerPrincipalUsd)
    : 0;
  const accruedInterestIdr = Math.round(accruedInterestUsd * spotFxUsdIdr);

  // Exact reconciliation: totalVarianceIdr === consumptionDeficitIdr + fxDriftIdr + accruedInterestIdr
  const consumptionDeficitIdr = totalVarianceIdr - fxDriftIdr - accruedInterestIdr;

  let status: "PEGGED" | "DEFICIT" | "SURPLUS" = "PEGGED";
  if (totalVarianceIdr > 1000) status = "DEFICIT";
  else if (totalVarianceIdr < -1000) status = "SURPLUS";

  return {
    totalCashIdr,
    onChainDebtUsd,
    ledgerPrincipalUsd,
    effectiveDebtUsd,
    debtSource,
    spotFxUsdIdr,
    weightedAvgEntryFx,
    totalDebtIdr,
    pegRatioPct,
    totalVarianceIdr,
    consumptionDeficitIdr,
    fxDriftIdr,
    accruedInterestUsd,
    accruedInterestIdr,
    rebalanceAction: {
      status,
      restoreCashIdr: Math.max(0, totalVarianceIdr),
      repayDebtUsd:
        totalVarianceIdr > 0 && spotFxUsdIdr > 0
          ? Number((totalVarianceIdr / spotFxUsdIdr).toFixed(2))
          : 0,
      surplusIdr: totalVarianceIdr < 0 ? Math.abs(totalVarianceIdr) : 0,
    },
  };
}

export interface StressTestInput {
  totalBtcCollateral: number;
  currentBtcPriceUsd: number;
  totalDebtUsd: number;
  liquidationThresholdPct: number;
  spotFxUsdIdr: number;
  btcDropPct: number;
  fxRisePct: number;
  targetSafeHf: number;
}

export interface StressTestResult {
  simulatedBtcPriceUsd: number;
  simulatedFxUsdIdr: number;
  simulatedCollateralUsd: number;
  simulatedDebtIdr: number;
  simulatedHf: number;
  isLiquidated: boolean;
  isAtRisk: boolean;
  additionalBtcNeeded: number;
  debtRepayUsdNeeded: number;
  debtRepayIdrNeeded: number;
}

export function runStressTest(input: StressTestInput): StressTestResult {
  const simulatedBtcPriceUsd =
    input.currentBtcPriceUsd * (1 - input.btcDropPct / 100);
  const simulatedFxUsdIdr = input.spotFxUsdIdr * (1 + input.fxRisePct / 100);
  const simulatedCollateralUsd =
    input.totalBtcCollateral * simulatedBtcPriceUsd;
  const simulatedDebtIdr = Math.round(input.totalDebtUsd * simulatedFxUsdIdr);

  const liqThresh = input.liquidationThresholdPct / 100;
  const simulatedHf =
    input.totalDebtUsd > 0
      ? (simulatedCollateralUsd * liqThresh) / input.totalDebtUsd
      : 999;

  const isLiquidated = input.totalDebtUsd > 0 && simulatedHf <= 1.0;
  const isAtRisk = input.totalDebtUsd > 0 && simulatedHf < input.targetSafeHf;

  let additionalBtcNeeded = 0;
  let debtRepayUsdNeeded = 0;

  if (isAtRisk && simulatedBtcPriceUsd > 0 && liqThresh > 0) {
    const requiredCollateralUsd =
      (input.targetSafeHf * input.totalDebtUsd) / liqThresh;
    const shortfallUsd = Math.max(
      0,
      requiredCollateralUsd - simulatedCollateralUsd
    );
    additionalBtcNeeded = shortfallUsd / simulatedBtcPriceUsd;

    const maxSafeDebtUsd =
      (simulatedCollateralUsd * liqThresh) / input.targetSafeHf;
    debtRepayUsdNeeded = Math.max(0, input.totalDebtUsd - maxSafeDebtUsd);
  }

  return {
    simulatedBtcPriceUsd,
    simulatedFxUsdIdr,
    simulatedCollateralUsd,
    simulatedDebtIdr,
    simulatedHf: Number(Math.min(simulatedHf, 999).toFixed(2)),
    isLiquidated,
    isAtRisk,
    additionalBtcNeeded: Number(additionalBtcNeeded.toFixed(6)),
    debtRepayUsdNeeded: Number(debtRepayUsdNeeded.toFixed(2)),
    debtRepayIdrNeeded: Math.round(debtRepayUsdNeeded * simulatedFxUsdIdr),
  };
}
