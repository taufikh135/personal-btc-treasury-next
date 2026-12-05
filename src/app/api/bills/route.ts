import { NextResponse } from "next/server";
import { db } from "@/db";
import { bookBills, idrAccounts, ledgerTransactions } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";

const createBillSchema = z.object({
  entityId: z.number().int().positive(),
  title: z.string().min(1).max(120),
  amountIdr: z.number().int().positive(),
  category: z.string().max(64).optional(),
  cycle: z.enum(["ONCE", "WEEKLY", "MONTHLY", "YEARLY"]).default("MONTHLY"),
  dueDate: z.string().min(1).max(25),
  note: z.string().max(500).optional(),
});

const patchBillSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("PAY"),
    id: z.number().int().positive(),
    accountId: z.number().int().positive(),
    amountIdr: z.number().int().positive().optional(),
    occurredAt: z.string().optional(),
  }),
  z.object({
    action: z.literal("UPDATE"),
    id: z.number().int().positive(),
    title: z.string().min(1).max(120).optional(),
    amountIdr: z.number().int().positive().optional(),
    category: z.string().max(64).nullable().optional(),
    cycle: z.enum(["ONCE", "WEEKLY", "MONTHLY", "YEARLY"]).optional(),
    dueDate: z.string().min(1).max(25).optional(),
    note: z.string().max(500).nullable().optional(),
    status: z.enum(["UNPAID", "PAID"]).optional(),
  }),
]);

const deleteBillSchema = z.object({
  id: z.number().int().positive(),
});

function advanceDueDate(
  dueStr: string,
  cycle: "ONCE" | "WEEKLY" | "MONTHLY" | "YEARLY"
): string {
  const hasTime = dueStr.includes("T");
  const d = new Date(dueStr);
  if (Number.isNaN(d.getTime())) return dueStr;

  if (cycle === "WEEKLY") d.setDate(d.getDate() + 7);
  else if (cycle === "MONTHLY") d.setMonth(d.getMonth() + 1);
  else if (cycle === "YEARLY") d.setFullYear(d.getFullYear() + 1);

  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (!hasTime) return datePart;
  return `${datePart}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createBillSchema.parse(body);

    const [inserted] = await db.insert(bookBills).values({
      entityId: parsed.entityId,
      title: parsed.title.trim(),
      amountIdr: parsed.amountIdr,
      category: parsed.category || null,
      cycle: parsed.cycle,
      dueDate: parsed.dueDate,
      note: parsed.note || null,
      status: "UNPAID",
    });

    return NextResponse.json({ ok: true, id: inserted.insertId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create bill" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchBillSchema.parse(body);

    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bookBills)
        .where(eq(bookBills.id, parsed.id));
      if (!row) throw new Error("Tagihan tidak ditemukan");

      if (parsed.action === "PAY") {
        const payAmt = parsed.amountIdr ?? row.amountIdr;
        const paidAt = parsed.occurredAt
          ? new Date(parsed.occurredAt)
          : new Date();

        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} - ${payAmt}`,
          })
          .where(eq(idrAccounts.id, parsed.accountId));

        await tx.insert(ledgerTransactions).values({
          entityId: row.entityId,
          clientTxId: `bill-pay-${crypto.randomUUID()}`,
          txType: "EXPENSE",
          amountIdr: payAmt,
          fromAccountId: parsed.accountId,
          category: row.category || "Tagihan",
          note: `Bayar tagihan: ${row.title}`,
          occurredAt: paidAt,
        });

        if (row.cycle === "ONCE") {
          await tx
            .update(bookBills)
            .set({ status: "PAID", lastPaidAt: paidAt })
            .where(eq(bookBills.id, row.id));
        } else {
          const nextDue = advanceDueDate(row.dueDate, row.cycle);
          await tx
            .update(bookBills)
            .set({
              dueDate: nextDue,
              status: "UNPAID",
              lastPaidAt: paidAt,
            })
            .where(eq(bookBills.id, row.id));
        }
      } else {
        await tx
          .update(bookBills)
          .set({
            title: parsed.title !== undefined ? parsed.title.trim() : row.title,
            amountIdr: parsed.amountIdr ?? row.amountIdr,
            category:
              parsed.category === undefined ? row.category : parsed.category,
            cycle: parsed.cycle ?? row.cycle,
            dueDate: parsed.dueDate ?? row.dueDate,
            note: parsed.note === undefined ? row.note : parsed.note,
            status: parsed.status ?? row.status,
          })
          .where(eq(bookBills.id, row.id));
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update bill" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = await request.json();
    const parsed = deleteBillSchema.parse(body);

    await db.delete(bookBills).where(eq(bookBills.id, parsed.id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete bill" },
      { status: 400 }
    );
  }
}
