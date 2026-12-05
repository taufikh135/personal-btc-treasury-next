import { NextResponse } from "next/server";
import { db } from "@/db";
import { bookGoals, idrAccounts, ledgerTransactions } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";

const createGoalSchema = z.object({
  entityId: z.number().int().positive(),
  title: z.string().min(1).max(120),
  targetAmountIdr: z.number().int().positive(),
  currentAmountIdr: z.number().int().min(0).default(0),
  targetDate: z.string().max(10).optional(),
  note: z.string().max(500).optional(),
  includeInNetWorth: z.boolean().default(true),
});

const patchGoalSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("DEPOSIT"),
    id: z.number().int().positive(),
    amountIdr: z.number().int().positive(),
    accountId: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("WITHDRAW"),
    id: z.number().int().positive(),
    amountIdr: z.number().int().positive(),
    accountId: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("UPDATE"),
    id: z.number().int().positive(),
    title: z.string().min(1).max(120).optional(),
    targetAmountIdr: z.number().int().positive().optional(),
    targetDate: z.string().max(10).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
    includeInNetWorth: z.boolean().optional(),
  }),
]);

const deleteGoalSchema = z.object({
  id: z.number().int().positive(),
  returnToAccountId: z.number().int().positive().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createGoalSchema.parse(body);

    const status =
      parsed.currentAmountIdr >= parsed.targetAmountIdr
        ? "COMPLETED"
        : "ACTIVE";

    const [inserted] = await db.insert(bookGoals).values({
      entityId: parsed.entityId,
      title: parsed.title.trim(),
      targetAmountIdr: parsed.targetAmountIdr,
      currentAmountIdr: parsed.currentAmountIdr,
      targetDate: parsed.targetDate || null,
      note: parsed.note || null,
      includeInNetWorth: parsed.includeInNetWorth,
      status,
    });

    return NextResponse.json({ ok: true, id: inserted.insertId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create goal" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchGoalSchema.parse(body);

    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bookGoals)
        .where(eq(bookGoals.id, parsed.id));
      if (!row) {
        throw new Error("Goal tidak ditemukan");
      }

      if (parsed.action === "DEPOSIT") {
        const nextCurrent = row.currentAmountIdr + parsed.amountIdr;
        const nextStatus =
          nextCurrent >= row.targetAmountIdr ? "COMPLETED" : "ACTIVE";

        await tx
          .update(bookGoals)
          .set({ currentAmountIdr: nextCurrent, status: nextStatus })
          .where(eq(bookGoals.id, row.id));

        if (parsed.accountId) {
          await tx
            .update(idrAccounts)
            .set({
              balanceIdr: sql`${idrAccounts.balanceIdr} - ${parsed.amountIdr}`,
            })
            .where(eq(idrAccounts.id, parsed.accountId));

          await tx.insert(ledgerTransactions).values({
            entityId: row.entityId,
            clientTxId: `goal-dep-${crypto.randomUUID()}`,
            txType: "EXPENSE",
            amountIdr: parsed.amountIdr,
            fromAccountId: parsed.accountId,
            category: "Setor Goal",
            note: `Setor ke Goal: ${row.title}`,
          });
        }
      } else if (parsed.action === "WITHDRAW") {
        const withdrawAmt = Math.min(parsed.amountIdr, row.currentAmountIdr);
        const nextCurrent = Math.max(0, row.currentAmountIdr - withdrawAmt);
        const nextStatus =
          nextCurrent >= row.targetAmountIdr ? "COMPLETED" : "ACTIVE";

        await tx
          .update(bookGoals)
          .set({ currentAmountIdr: nextCurrent, status: nextStatus })
          .where(eq(bookGoals.id, row.id));

        if (parsed.accountId && withdrawAmt > 0) {
          await tx
            .update(idrAccounts)
            .set({
              balanceIdr: sql`${idrAccounts.balanceIdr} + ${withdrawAmt}`,
            })
            .where(eq(idrAccounts.id, parsed.accountId));

          await tx.insert(ledgerTransactions).values({
            entityId: row.entityId,
            clientTxId: `goal-wd-${crypto.randomUUID()}`,
            txType: "INCOME",
            amountIdr: withdrawAmt,
            toAccountId: parsed.accountId,
            category: "Tarik Goal",
            note: `Tarik dari Goal: ${row.title}`,
          });
        }
      } else {
        const nextTarget = parsed.targetAmountIdr ?? row.targetAmountIdr;
        const nextStatus =
          row.currentAmountIdr >= nextTarget ? "COMPLETED" : "ACTIVE";
        await tx
          .update(bookGoals)
          .set({
            title: parsed.title !== undefined ? parsed.title.trim() : row.title,
            targetAmountIdr: nextTarget,
            targetDate:
              parsed.targetDate === undefined
                ? row.targetDate
                : parsed.targetDate,
            note: parsed.note === undefined ? row.note : parsed.note,
            includeInNetWorth:
              parsed.includeInNetWorth !== undefined
                ? parsed.includeInNetWorth
                : row.includeInNetWorth,
            status: nextStatus,
          })
          .where(eq(bookGoals.id, row.id));
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update goal" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = await request.json();
    const parsed = deleteGoalSchema.parse(body);

    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bookGoals)
        .where(eq(bookGoals.id, parsed.id));
      if (!row) throw new Error("Goal tidak ditemukan");

      if (parsed.returnToAccountId && row.currentAmountIdr > 0) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} + ${row.currentAmountIdr}`,
          })
          .where(eq(idrAccounts.id, parsed.returnToAccountId));

        await tx.insert(ledgerTransactions).values({
          entityId: row.entityId,
          clientTxId: `goal-del-${crypto.randomUUID()}`,
          txType: "INCOME",
          amountIdr: row.currentAmountIdr,
          toAccountId: parsed.returnToAccountId,
          category: "Tarik Goal",
          note: `Pengembalian saldo Goal dihapus: ${row.title}`,
        });
      }

      await tx.delete(bookGoals).where(eq(bookGoals.id, row.id));
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete goal" },
      { status: 400 }
    );
  }
}
