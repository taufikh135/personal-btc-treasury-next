import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  bookGoals,
  bookObligations,
  dailySnapshots,
  debtLots,
  entities,
  idrAccounts,
  treasurySettings,
} from "@/db/schema";
import { eq, gt } from "drizzle-orm";
import { getMarketData } from "@/lib/market";
import { getAaveBasePosition } from "@/lib/aave";
import { calculatePegSummary } from "@/lib/accounting";

export async function POST() {
  try {
    const [settingsRow] = await db
      .select()
      .from(treasurySettings)
      .where(eq(treasurySettings.id, 1));

    const [allEntities, accounts, allGoals, allObligations, activeLots] =
      await Promise.all([
        db.select().from(entities).where(eq(entities.isActive, true)),
        db.select().from(idrAccounts).where(eq(idrAccounts.isActive, true)),
        db.select().from(bookGoals),
        db.select().from(bookObligations),
        db.select().from(debtLots).where(gt(debtLots.remainingUsd, "0")),
      ]);

    const peggedEntityIds = new Set(
      allEntities.filter((e) => e.includeInPeg).map((e) => e.id)
    );

    const [market, aave] = await Promise.all([
      getMarketData(true),
      getAaveBasePosition(settingsRow?.walletAddress),
    ]);

    const totalCashIdr =
      accounts
        .filter((a) => peggedEntityIds.has(a.entityId))
        .reduce((sum, acc) => sum + acc.balanceIdr, 0) +
      allGoals
        .filter((g) => peggedEntityIds.has(g.entityId))
        .reduce((sum, g) => sum + g.currentAmountIdr, 0) +
      allObligations
        .filter(
          (o) =>
            peggedEntityIds.has(o.entityId) &&
            o.direction === "RECEIVABLE" &&
            o.status === "OPEN"
        )
        .reduce((sum, o) => sum + o.remainingAmountIdr, 0) -
      allObligations
        .filter(
          (o) =>
            peggedEntityIds.has(o.entityId) &&
            o.direction === "PAYABLE" &&
            o.status === "OPEN"
        )
        .reduce((sum, o) => sum + o.remainingAmountIdr, 0);
    const peg = calculatePegSummary({
      totalCashIdr,
      onChainDebtUsd: aave.totalDebtUsd,
      isOnChainConfigured: aave.isConfigured && !aave.error,
      spotFxUsdIdr: market.usdIdr,
      debtLots: activeLots.map((l) => ({
        remainingUsd: Number(l.remainingUsd),
        entryFxRate: Number(l.entryFxRate),
      })),
    });

    const netEquityUsd = aave.totalCollateralUsd - peg.effectiveDebtUsd;
    const netEquityIdr = Math.round(netEquityUsd * market.usdIdr);
    const snapshotDate = new Date().toISOString().slice(0, 10);

    const existing = await db
      .select()
      .from(dailySnapshots)
      .where(eq(dailySnapshots.snapshotDate, snapshotDate));

    const payload = {
      snapshotDate,
      btcCollateral: aave.totalBtcCollateral.toFixed(8),
      btcPriceUsd: market.btcUsd.toFixed(2),
      collateralValueUsd: aave.totalCollateralUsd.toFixed(2),
      debtUsd: peg.effectiveDebtUsd.toFixed(6),
      netEquityUsd: netEquityUsd.toFixed(2),
      spotFxUsdIdr: market.usdIdr.toFixed(2),
      netEquityIdr,
      totalCashIdr,
      pegRatioPct: peg.pegRatioPct.toFixed(2),
      healthFactor: Math.min(aave.healthFactor, 999).toFixed(4),
    };

    if (existing.length > 0) {
      await db
        .update(dailySnapshots)
        .set(payload)
        .where(eq(dailySnapshots.snapshotDate, snapshotDate));
    } else {
      await db.insert(dailySnapshots).values(payload);
    }

    return NextResponse.json({ ok: true, snapshot: payload });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Snapshot failed" },
      { status: 500 }
    );
  }
}
