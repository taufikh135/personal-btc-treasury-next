import { NextResponse } from "next/server";
import { db } from "@/db";
import { balanceAudits, idrAccounts, ledgerTransactions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";

const auditSchema = z.object({
  audits: z
    .array(
      z.object({
        accountId: z.number().int().positive(),
        actualBalanceIdr: z.number().int().min(0),
        note: z.string().max(300).optional(),
      })
    )
    .min(1),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = auditSchema.parse(body);

    const now = new Date();
    const auditResults: Array<{
      accountId: number;
      varianceIdr: number;
    }> = [];

    await db.transaction(async (tx) => {
      for (const item of parsed.audits) {
        const [account] = await tx
          .select()
          .from(idrAccounts)
          .where(eq(idrAccounts.id, item.accountId));
        if (!account) continue;

        const systemBalanceIdr = account.balanceIdr;
        const varianceIdr = item.actualBalanceIdr - systemBalanceIdr;

        await tx.insert(balanceAudits).values({
          entityId: account.entityId,
          accountId: item.accountId,
          systemBalanceIdr,
          actualBalanceIdr: item.actualBalanceIdr,
          varianceIdr,
          note: item.note ?? "Sensus Saldo",
          auditedAt: now,
        });

        if (varianceIdr !== 0) {
          await tx
            .update(idrAccounts)
            .set({ balanceIdr: item.actualBalanceIdr })
            .where(eq(idrAccounts.id, item.accountId));

          await tx.insert(ledgerTransactions).values({
            entityId: account.entityId,
            clientTxId: `audit-${item.accountId}-${crypto.randomUUID()}`,
            txType: "AUDIT_ADJUSTMENT",
            amountIdr: Math.abs(varianceIdr),
            fromAccountId: varianceIdr < 0 ? item.accountId : null,
            toAccountId: varianceIdr > 0 ? item.accountId : null,
            category: "Sensus Saldo",
            note: `Penyesuaian audit (${varianceIdr > 0 ? "+" : ""}${varianceIdr} IDR)${item.note ? `: ${item.note}` : ""}`,
            occurredAt: now,
          });
        }

        auditResults.push({ accountId: item.accountId, varianceIdr });
      }
    });

    return NextResponse.json({ ok: true, results: auditResults });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Audit failed" },
      { status: 400 }
    );
  }
}
