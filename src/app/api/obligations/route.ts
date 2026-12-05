import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  bookObligations,
  idrAccounts,
  ledgerTransactions,
  obligationEvents,
} from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";

const createObligationSchema = z.object({
  entityId: z.number().int().positive(),
  direction: z.enum(["PAYABLE", "RECEIVABLE"]),
  counterparty: z.string().min(1).max(120),
  amountIdr: z.number().int().positive(),
  occurredAt: z.string().optional(),
  dueDate: z.string().max(25).optional(),
  note: z.string().max(500).optional(),
  affectCashAccountId: z.number().int().positive().optional(),
});

const patchObligationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("PAYMENT"),
    id: z.number().int().positive(),
    paymentAmountIdr: z.number().int().positive(),
    occurredAt: z.string().optional(),
    accountId: z.number().int().positive().optional(),
    note: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal("TOPUP"),
    id: z.number().int().positive(),
    amountIdr: z.number().int().positive(),
    occurredAt: z.string().optional(),
    accountId: z.number().int().positive().optional(),
    note: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal("UPDATE_META"),
    id: z.number().int().positive(),
    counterparty: z.string().min(1).max(120).optional(),
    occurredAt: z.string().optional(),
    dueDate: z.string().max(25).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
  }),
]);

const deleteObligationSchema = z.union([
  z.object({
    id: z.number().int().positive(),
    revertCash: z.boolean().default(true),
  }),
  z.object({
    eventId: z.number().int().positive(),
    revertCash: z.boolean().default(true),
  }),
]);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createObligationSchema.parse(body);
    const occurredDate = parsed.occurredAt
      ? new Date(parsed.occurredAt)
      : new Date();

    let createdId: number | undefined;
    await db.transaction(async (tx) => {
      const [inserted] = await tx.insert(bookObligations).values({
        entityId: parsed.entityId,
        direction: parsed.direction,
        counterparty: parsed.counterparty.trim(),
        totalAmountIdr: parsed.amountIdr,
        remainingAmountIdr: parsed.amountIdr,
        occurredAt: occurredDate,
        dueDate: parsed.dueDate || null,
        note: parsed.note || null,
        status: "OPEN",
      });

      createdId = inserted.insertId;
      await tx.insert(obligationEvents).values({
        obligationId: inserted.insertId,
        eventType: "CREATE",
        amountIdr: parsed.amountIdr,
        accountId: parsed.affectCashAccountId ?? null,
        note: parsed.note || "Pencatatan awal",
        occurredAt: occurredDate,
      });

      if (parsed.affectCashAccountId) {
        if (parsed.direction === "PAYABLE") {
          await tx
            .update(idrAccounts)
            .set({
              balanceIdr: sql`${idrAccounts.balanceIdr} + ${parsed.amountIdr}`,
            })
            .where(eq(idrAccounts.id, parsed.affectCashAccountId));

          await tx.insert(ledgerTransactions).values({
            entityId: parsed.entityId,
            clientTxId: `obl-in-${crypto.randomUUID()}`,
            txType: "INCOME",
            amountIdr: parsed.amountIdr,
            toAccountId: parsed.affectCashAccountId,
            category: "Pinjaman Masuk",
            note: `Utang dari ${parsed.counterparty}${parsed.note ? `: ${parsed.note}` : ""}`,
            occurredAt: occurredDate,
          });
        } else {
          await tx
            .update(idrAccounts)
            .set({
              balanceIdr: sql`${idrAccounts.balanceIdr} - ${parsed.amountIdr}`,
            })
            .where(eq(idrAccounts.id, parsed.affectCashAccountId));

          await tx.insert(ledgerTransactions).values({
            entityId: parsed.entityId,
            clientTxId: `obl-out-${crypto.randomUUID()}`,
            txType: "EXPENSE",
            amountIdr: parsed.amountIdr,
            fromAccountId: parsed.affectCashAccountId,
            category: "Piutang Keluar",
            note: `Pinjamkan ke ${parsed.counterparty}${parsed.note ? `: ${parsed.note}` : ""}`,
            occurredAt: occurredDate,
          });
        }
      }
    });

    return NextResponse.json({ ok: true, id: createdId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save obligation" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchObligationSchema.parse({
      action: body.action ?? "PAYMENT",
      ...body,
    });

    let createdId: number | undefined;
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bookObligations)
        .where(eq(bookObligations.id, parsed.id));
      if (!row) throw new Error("Data utang/piutang tidak ditemukan");

      if (parsed.action === "UPDATE_META") {
        await tx
          .update(bookObligations)
          .set({
            counterparty:
              parsed.counterparty !== undefined
                ? parsed.counterparty.trim()
                : row.counterparty,
            occurredAt:
              parsed.occurredAt !== undefined
                ? new Date(parsed.occurredAt)
                : row.occurredAt,
            dueDate: parsed.dueDate === undefined ? row.dueDate : parsed.dueDate,
            note: parsed.note === undefined ? row.note : parsed.note,
          })
          .where(eq(bookObligations.id, row.id));
        return;
      }

      const occurredDate = parsed.occurredAt
        ? new Date(parsed.occurredAt)
        : new Date();

      if (parsed.action === "TOPUP") {
        await tx
          .update(bookObligations)
          .set({
            totalAmountIdr: row.totalAmountIdr + parsed.amountIdr,
            remainingAmountIdr: row.remainingAmountIdr + parsed.amountIdr,
            status: "OPEN",
          })
          .where(eq(bookObligations.id, row.id));

        await tx.insert(obligationEvents).values({
          obligationId: row.id,
          eventType: "TOPUP",
          amountIdr: parsed.amountIdr,
          accountId: parsed.accountId ?? null,
          note:
            parsed.note ||
            (row.direction === "PAYABLE"
              ? "Ambil utang lagi"
              : "Tambah piutang lagi"),
          occurredAt: occurredDate,
        });

        if (parsed.accountId) {
          if (row.direction === "PAYABLE") {
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} + ${parsed.amountIdr}`,
              })
              .where(eq(idrAccounts.id, parsed.accountId));
            await tx.insert(ledgerTransactions).values({
              entityId: row.entityId,
              clientTxId: `obl-topin-${crypto.randomUUID()}`,
              txType: "INCOME",
              amountIdr: parsed.amountIdr,
              toAccountId: parsed.accountId,
              category: "Pinjaman Masuk",
              note: `Tambah utang dari ${row.counterparty}${parsed.note ? `: ${parsed.note}` : ""}`,
              occurredAt: occurredDate,
            });
          } else {
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${parsed.amountIdr}`,
              })
              .where(eq(idrAccounts.id, parsed.accountId));
            await tx.insert(ledgerTransactions).values({
              entityId: row.entityId,
              clientTxId: `obl-topout-${crypto.randomUUID()}`,
              txType: "EXPENSE",
              amountIdr: parsed.amountIdr,
              fromAccountId: parsed.accountId,
              category: "Piutang Keluar",
              note: `Tambah piutang ke ${row.counterparty}${parsed.note ? `: ${parsed.note}` : ""}`,
              occurredAt: occurredDate,
            });
          }
        }
        return;
      }

      // PAYMENT
      const payAmt = Math.min(parsed.paymentAmountIdr, row.remainingAmountIdr);
      const nextRemaining = Math.max(0, row.remainingAmountIdr - payAmt);
      const nextStatus = nextRemaining === 0 ? "PAID" : "OPEN";

      await tx
        .update(bookObligations)
        .set({
          remainingAmountIdr: nextRemaining,
          status: nextStatus,
        })
        .where(eq(bookObligations.id, row.id));

      await tx.insert(obligationEvents).values({
        obligationId: row.id,
        eventType: "PAYMENT",
        amountIdr: payAmt,
        accountId: parsed.accountId ?? null,
        note:
          parsed.note ||
          (nextRemaining === 0 ? "Pelunasan penuh" : "Bayar sebagian"),
        occurredAt: occurredDate,
      });

      if (parsed.accountId && payAmt > 0) {
        if (row.direction === "PAYABLE") {
          await tx
            .update(idrAccounts)
            .set({
              balanceIdr: sql`${idrAccounts.balanceIdr} - ${payAmt}`,
            })
            .where(eq(idrAccounts.id, parsed.accountId));

          await tx.insert(ledgerTransactions).values({
            entityId: row.entityId,
            clientTxId: `obl-pay-${crypto.randomUUID()}`,
            txType: "EXPENSE",
            amountIdr: payAmt,
            fromAccountId: parsed.accountId,
            category: "Bayar Utang",
            note: `Bayar utang ke ${row.counterparty}${parsed.note ? `: ${parsed.note}` : ""}`,
            occurredAt: occurredDate,
          });
        } else {
          await tx
            .update(idrAccounts)
            .set({
              balanceIdr: sql`${idrAccounts.balanceIdr} + ${payAmt}`,
            })
            .where(eq(idrAccounts.id, parsed.accountId));

          await tx.insert(ledgerTransactions).values({
            entityId: row.entityId,
            clientTxId: `obl-col-${crypto.randomUUID()}`,
            txType: "INCOME",
            amountIdr: payAmt,
            toAccountId: parsed.accountId,
            category: "Pelunasan Piutang",
            note: `Terima piutang dari ${row.counterparty}${parsed.note ? `: ${parsed.note}` : ""}`,
            occurredAt: occurredDate,
          });
        }
      }
    });

    return NextResponse.json({ ok: true, id: createdId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = await request.json();
    const parsed = deleteObligationSchema.parse(body);

    let createdId: number | undefined;
    await db.transaction(async (tx) => {
      const revertEventCash = async (
        direction: "PAYABLE" | "RECEIVABLE",
        ev: typeof obligationEvents.$inferSelect
      ) => {
        if (!ev.accountId || ev.amountIdr <= 0) return;
        const wasCashIn =
          (direction === "PAYABLE" &&
            (ev.eventType === "CREATE" || ev.eventType === "TOPUP")) ||
          (direction === "RECEIVABLE" && ev.eventType === "PAYMENT");

        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: wasCashIn
              ? sql`${idrAccounts.balanceIdr} - ${ev.amountIdr}`
              : sql`${idrAccounts.balanceIdr} + ${ev.amountIdr}`,
          })
          .where(eq(idrAccounts.id, ev.accountId));
      };

      if ("eventId" in parsed) {
        const [ev] = await tx
          .select()
          .from(obligationEvents)
          .where(eq(obligationEvents.id, parsed.eventId));
        if (!ev) throw new Error("Mutasi tidak ditemukan");
        if (ev.eventType === "CREATE") {
          throw new Error(
            "Mutasi awal tidak bisa dihapus satuan; hapus seluruh item utang/piutang."
          );
        }

        const [obl] = await tx
          .select()
          .from(bookObligations)
          .where(eq(bookObligations.id, ev.obligationId));
        if (!obl) throw new Error("Utang/piutang tidak ditemukan");

        if (parsed.revertCash) {
          await revertEventCash(obl.direction, ev);
        }

        if (ev.eventType === "PAYMENT") {
          const nextRem = obl.remainingAmountIdr + ev.amountIdr;
          await tx
            .update(bookObligations)
            .set({ remainingAmountIdr: nextRem, status: "OPEN" })
            .where(eq(bookObligations.id, obl.id));
        } else if (ev.eventType === "TOPUP") {
          const nextTotal = Math.max(0, obl.totalAmountIdr - ev.amountIdr);
          const nextRem = Math.max(0, obl.remainingAmountIdr - ev.amountIdr);
          await tx
            .update(bookObligations)
            .set({
              totalAmountIdr: nextTotal,
              remainingAmountIdr: nextRem,
              status: nextRem === 0 ? "PAID" : "OPEN",
            })
            .where(eq(bookObligations.id, obl.id));
        }

        await tx
          .delete(obligationEvents)
          .where(eq(obligationEvents.id, ev.id));
        return;
      }

      // Delete entire obligation item
      const [obl] = await tx
        .select()
        .from(bookObligations)
        .where(eq(bookObligations.id, parsed.id));
      if (!obl) throw new Error("Utang/piutang tidak ditemukan");

      const events = await tx
        .select()
        .from(obligationEvents)
        .where(eq(obligationEvents.obligationId, obl.id));

      if (parsed.revertCash) {
        for (const ev of events) {
          await revertEventCash(obl.direction, ev);
        }
      }

      await tx
        .delete(obligationEvents)
        .where(eq(obligationEvents.obligationId, obl.id));
      await tx.delete(bookObligations).where(eq(bookObligations.id, obl.id));
    });

    return NextResponse.json({ ok: true, id: createdId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Delete failed" },
      { status: 400 }
    );
  }
}
