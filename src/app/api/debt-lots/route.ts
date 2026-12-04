import { NextResponse } from "next/server";
import { db } from "@/db";
import { debtLots, idrAccounts, ledgerTransactions } from "@/db/schema";
import { asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";

const syncDebtSchema = z.object({
  direction: z.enum(["BORROW", "REPAY"]),
  amountUsd: z.number().positive(),
  fxRateUsdIdr: z.number().positive(),
  assetSymbol: z.string().max(16).default("USDC"),
  accountId: z.number().int().positive().optional(),
  note: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = syncDebtSchema.parse(body);
    const amountIdr = Math.round(parsed.amountUsd * parsed.fxRateUsdIdr);

    await db.transaction(async (tx) => {
      if (parsed.direction === "BORROW") {
        let ledgerTxId: number | null = null;
        if (parsed.accountId) {
          const [acc] = await tx
            .select()
            .from(idrAccounts)
            .where(eq(idrAccounts.id, parsed.accountId));
          if (acc) {
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} + ${amountIdr}`,
              })
              .where(eq(idrAccounts.id, acc.id));

            const [ins] = await tx.insert(ledgerTransactions).values({
              entityId: acc.entityId,
              clientTxId: `aave-sync-bor-${crypto.randomUUID()}`,
              txType: "BORROW",
              amountIdr,
              amountUsd: parsed.amountUsd.toFixed(6),
              fxRateUsed: parsed.fxRateUsdIdr.toFixed(2),
              toAccountId: acc.id,
              category: "Borrow Aave",
              note:
                parsed.note ||
                `Sync Borrow ${parsed.amountUsd.toFixed(2)} ${parsed.assetSymbol} @ Rp ${Math.round(parsed.fxRateUsdIdr).toLocaleString("id-ID")}`,
            });
            ledgerTxId = ins.insertId;
          }
        }

        await tx.insert(debtLots).values({
          ledgerTxId,
          assetSymbol: parsed.assetSymbol,
          originalUsd: parsed.amountUsd.toFixed(6),
          remainingUsd: parsed.amountUsd.toFixed(6),
          entryFxRate: parsed.fxRateUsdIdr.toFixed(2),
          borrowedAt: new Date(),
        });
      } else {
        if (parsed.accountId) {
          const [acc] = await tx
            .select()
            .from(idrAccounts)
            .where(eq(idrAccounts.id, parsed.accountId));
          if (acc) {
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${amountIdr}`,
              })
              .where(eq(idrAccounts.id, acc.id));

            await tx.insert(ledgerTransactions).values({
              entityId: acc.entityId,
              clientTxId: `aave-sync-rep-${crypto.randomUUID()}`,
              txType: "REPAY_DEBT",
              amountIdr,
              amountUsd: parsed.amountUsd.toFixed(6),
              fxRateUsed: parsed.fxRateUsdIdr.toFixed(2),
              fromAccountId: acc.id,
              category: "Repay Aave",
              note:
                parsed.note ||
                `Sync Repay ${parsed.amountUsd.toFixed(2)} ${parsed.assetSymbol}`,
            });
          }
        }

        let rem = parsed.amountUsd;
        const lots = await tx
          .select()
          .from(debtLots)
          .where(gt(debtLots.remainingUsd, "0"))
          .orderBy(asc(debtLots.borrowedAt), asc(debtLots.id));

        for (const lot of lots) {
          if (rem <= 0) break;
          const lotRem = Number(lot.remainingUsd);
          const consume = Math.min(lotRem, rem);
          rem -= consume;
          await tx
            .update(debtLots)
            .set({ remainingUsd: Math.max(0, lotRem - consume).toFixed(6) })
            .where(eq(debtLots.id, lot.id));
        }
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Debt lot sync failed" },
      { status: 400 }
    );
  }
}
