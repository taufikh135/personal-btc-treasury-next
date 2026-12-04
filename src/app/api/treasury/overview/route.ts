import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  balanceAudits,
  bookBills,
  bookGoals,
  bookObligations,
  dailySnapshots,
  debtLots,
  entities,
  idrAccounts,
  ledgerTransactions,
  obligationEvents,
  transactionCategories,
  treasurySettings,
} from "@/db/schema";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { ensureInitialTreasuryData } from "@/lib/seed";
import { getMarketData } from "@/lib/market";
import { getAaveBasePosition } from "@/lib/aave";
import { calculatePegSummary } from "@/lib/accounting";
import { sendPushAlertToAll } from "@/lib/push";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get("refresh") === "1";
    const shouldNotify = searchParams.get("notify") === "1";
    const requestedEntityId = Number(searchParams.get("entityId") ?? "1") || 1;

    await ensureInitialTreasuryData();

    const [settingsRow] = await db
      .select()
      .from(treasurySettings)
      .where(eq(treasurySettings.id, 1));

    const allEntities = await db
      .select()
      .from(entities)
      .where(eq(entities.isActive, true));

    const activeEntity =
      allEntities.find((e) => e.id === requestedEntityId) ??
      allEntities[0] ?? {
        id: 1,
        name: "BTC Treasury",
        kind: "TREASURY" as const,
        includeInPeg: false,
        description: "",
        isActive: true,
      };

    const allAccounts = await db
      .select()
      .from(idrAccounts)
      .where(eq(idrAccounts.isActive, true));

    const allObligations = await db
      .select()
      .from(bookObligations)
      .orderBy(desc(bookObligations.createdAt));

    const allGoals = await db
      .select()
      .from(bookGoals)
      .orderBy(desc(bookGoals.createdAt));

    const peggedEntityIds = new Set(
      allEntities.filter((e) => e.includeInPeg).map((e) => e.id)
    );

    // Sum Net Worth (Kas + Goals + Piutang - Utang) across all child books checked "Ikut 1:1 Peg"
    const totalPeggedPocketCashIdr = allAccounts
      .filter((a) => peggedEntityIds.has(a.entityId))
      .reduce((sum, acc) => sum + acc.balanceIdr, 0);
    const totalPeggedGoalsIdr = allGoals
      .filter((g) => peggedEntityIds.has(g.entityId))
      .reduce((sum, g) => sum + g.currentAmountIdr, 0);
    const totalPeggedReceivableIdr = allObligations
      .filter(
        (o) =>
          peggedEntityIds.has(o.entityId) &&
          o.direction === "RECEIVABLE" &&
          o.status === "OPEN"
      )
      .reduce((sum, o) => sum + o.remainingAmountIdr, 0);
    const totalPeggedPayableIdr = allObligations
      .filter(
        (o) =>
          peggedEntityIds.has(o.entityId) &&
          o.direction === "PAYABLE" &&
          o.status === "OPEN"
      )
      .reduce((sum, o) => sum + o.remainingAmountIdr, 0);
    const totalPeggedNetWorthIdr =
      totalPeggedPocketCashIdr +
      totalPeggedGoalsIdr +
      totalPeggedReceivableIdr -
      totalPeggedPayableIdr;

    const activeAccounts = allAccounts.filter(
      (a) => a.entityId === activeEntity.id
    );

    const allObligationEvents = await db
      .select()
      .from(obligationEvents)
      .orderBy(desc(obligationEvents.occurredAt), desc(obligationEvents.id));

    const eventsByObligation = new Map<number, typeof allObligationEvents>();
    for (const ev of allObligationEvents) {
      const list = eventsByObligation.get(ev.obligationId) ?? [];
      list.push(ev);
      eventsByObligation.set(ev.obligationId, list);
    }

    const activeObligations = allObligations
      .filter((o) => o.entityId === activeEntity.id)
      .map((o) => ({
        ...o,
        events: eventsByObligation.get(o.id) ?? [],
      }));

    const activeGoals = allGoals.filter((g) => g.entityId === activeEntity.id);

    const activeBills = await db
      .select()
      .from(bookBills)
      .where(eq(bookBills.entityId, activeEntity.id))
      .orderBy(asc(bookBills.dueDate));

    const activeCategories = await db
      .select()
      .from(transactionCategories)
      .where(
        and(
          eq(transactionCategories.entityId, activeEntity.id),
          eq(transactionCategories.isActive, true)
        )
      );

    const activeLots = await db
      .select()
      .from(debtLots)
      .where(gt(debtLots.remainingUsd, "0"));

    const transactions = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.entityId, activeEntity.id))
      .orderBy(desc(ledgerTransactions.occurredAt), desc(ledgerTransactions.id))
      .limit(50);

    const snapshots = await db
      .select()
      .from(dailySnapshots)
      .orderBy(desc(dailySnapshots.snapshotDate))
      .limit(30);

    const audits = await db
      .select()
      .from(balanceAudits)
      .where(eq(balanceAudits.entityId, activeEntity.id))
      .orderBy(desc(balanceAudits.auditedAt))
      .limit(20);

    const [market, aave] = await Promise.all([
      getMarketData(forceRefresh),
      getAaveBasePosition(settingsRow?.walletAddress),
    ]);

    const peg = calculatePegSummary({
      totalCashIdr: totalPeggedNetWorthIdr,
      onChainDebtUsd: aave.totalDebtUsd,
      isOnChainConfigured: aave.isConfigured && !aave.error,
      spotFxUsdIdr: market.usdIdr,
      debtLots: activeLots.map((l) => ({
        remainingUsd: Number(l.remainingUsd),
        entryFxRate: Number(l.entryFxRate),
      })),
    });

    const hfThreshold = Number(settingsRow?.hfAlertThreshold ?? 2.5);
    const pegThreshold = Number(settingsRow?.pegDeviationThresholdPct ?? 2.0);
    const alerts: Array<{
      level: "WARNING" | "CRITICAL";
      code: string;
      message: string;
    }> = [];

    if (
      aave.isConfigured &&
      aave.totalDebtUsd > 0 &&
      aave.healthFactor < hfThreshold
    ) {
      alerts.push({
        level: aave.healthFactor < 1.5 ? "CRITICAL" : "WARNING",
        code: "LOW_HEALTH_FACTOR",
        message: `Health Factor Aave (${aave.healthFactor.toFixed(2)}) di bawah batas aman (${hfThreshold.toFixed(2)}).`,
      });
    }

    if (
      peg.totalDebtIdr > 0 &&
      Math.abs(100 - peg.pegRatioPct) > pegThreshold
    ) {
      alerts.push({
        level: Math.abs(100 - peg.pegRatioPct) > 10 ? "CRITICAL" : "WARNING",
        code: "PEG_DEVIATION",
        message: `Rasio Peg 1:1 saat ini ${peg.pegRatioPct.toFixed(1)}% (deviasi > ${pegThreshold}%).`,
      });
    }

    if (shouldNotify && alerts.length > 0) {
      sendPushAlertToAll({
        title: `BTC Treasury: ${alerts[0].level}`,
        body: alerts.map((a) => a.message).join(" "),
        tag: "treasury-auto-alert",
        url: "/",
      }).catch(() => {});
    }

    // Due reminders (Bills UNPAID & Obligations OPEN due within 3 days or overdue)
    const nowMs = Date.now();
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    const entityNameMap = new Map(allEntities.map((e) => [e.id, e.name]));

    const allBills = await db.select().from(bookBills);
    const dueReminders: Array<{
      kind: "BILL" | "OBLIGATION";
      id: number;
      entityId: number;
      entityName: string;
      title: string;
      amountIdr: number;
      dueDate: string;
      isOverdue: boolean;
    }> = [];

    for (const b of allBills) {
      if (b.status !== "UNPAID") continue;
      const t = new Date(b.dueDate).getTime();
      if (!Number.isNaN(t) && t - nowMs <= threeDaysMs) {
        dueReminders.push({
          kind: "BILL",
          id: b.id,
          entityId: b.entityId,
          entityName: entityNameMap.get(b.entityId) ?? "",
          title: b.title,
          amountIdr: b.amountIdr,
          dueDate: b.dueDate,
          isOverdue: t < nowMs,
        });
      }
    }

    for (const o of allObligations) {
      if (o.status !== "OPEN" || !o.dueDate) continue;
      const t = new Date(o.dueDate).getTime();
      if (!Number.isNaN(t) && t - nowMs <= threeDaysMs) {
        dueReminders.push({
          kind: "OBLIGATION",
          id: o.id,
          entityId: o.entityId,
          entityName: entityNameMap.get(o.entityId) ?? "",
          title: `${o.direction === "PAYABLE" ? "Utang" : "Piutang"}: ${o.counterparty}`,
          amountIdr: o.remainingAmountIdr,
          dueDate: o.dueDate,
          isOverdue: t < nowMs,
        });
      }
    }

    const onChainDebtDeltaUsd =
      aave.isConfigured && !aave.error
        ? Number((aave.totalDebtUsd - peg.ledgerPrincipalUsd).toFixed(4))
        : 0;

    const peggedAccounts = allAccounts.filter((a) =>
      peggedEntityIds.has(a.entityId)
    );

    const netEquityUsd = aave.totalCollateralUsd - peg.effectiveDebtUsd;
    const netEquityIdr = Math.round(netEquityUsd * market.usdIdr);

    const entitySummaries = allEntities.map((ent) => {
      const cash = allAccounts
        .filter((a) => a.entityId === ent.id)
        .reduce((s, a) => s + a.balanceIdr, 0);
      const goalsTotal = allGoals
        .filter((g) => g.entityId === ent.id)
        .reduce((s, g) => s + g.currentAmountIdr, 0);
      const openPayable = allObligations
        .filter(
          (o) =>
            o.entityId === ent.id &&
            o.direction === "PAYABLE" &&
            o.status === "OPEN"
        )
        .reduce((s, o) => s + o.remainingAmountIdr, 0);
      const openReceivable = allObligations
        .filter(
          (o) =>
            o.entityId === ent.id &&
            o.direction === "RECEIVABLE" &&
            o.status === "OPEN"
        )
        .reduce((s, o) => s + o.remainingAmountIdr, 0);
      return {
        ...ent,
        totalCashIdr: cash,
        totalGoalsIdr: goalsTotal,
        totalPayableIdr: openPayable,
        totalReceivableIdr: openReceivable,
        netWorthIdr: cash + goalsTotal + openReceivable - openPayable,
      };
    });

    return NextResponse.json({
      settings: {
        walletAddress: settingsRow?.walletAddress ?? "",
        hfAlertThreshold: hfThreshold,
        pegDeviationThresholdPct: pegThreshold,
        hasPin: Boolean(settingsRow?.pinHash),
        hasBiometric: Boolean(settingsRow?.webauthnCredentialId),
        privacyModeDefault: Boolean(settingsRow?.privacyModeDefault),
      },
      entities: entitySummaries,
      activeEntity,
      market,
      aave,
      peg,
      netEquity: {
        usd: netEquityUsd,
        idr: netEquityIdr,
      },
      accounts: activeAccounts,
      allAccounts,
      peggedAccounts,
      obligations: activeObligations,
      goals: activeGoals,
      bills: activeBills,
      categories: activeCategories,
      transactions,
      snapshots: [...snapshots].reverse(),
      audits,
      alerts,
      dueReminders,
      onChainDebtDeltaUsd,
    });
  } catch (err) {
    console.error("Overview error:", err);
    return NextResponse.json(
      { error: "Failed to load treasury overview" },
      { status: 500 }
    );
  }
}
