import { NextResponse } from "next/server";
import { db } from "@/db";
import { debtLots, entities, idrAccounts, ledgerTransactions } from "@/db/schema";
import { asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";

const txItemSchema = z.object({
  entityId: z.number().int().positive().default(1),
  clientTxId: z.string().min(4).max(64),
  txType: z.enum([
    "BORROW",
    "SPEND",
    "RESTORE_PEG",
    "REPAY_DEBT",
    "STACK_COLLATERAL",
    "TRANSFER",
    "INCOME",
    "EXPENSE",
    "CROSS_BOOK_TRANSFER",
  ]),
  amountIdr: z.number().int().positive(),
  amountUsd: z.number().positive().optional(),
  amountBtc: z.number().positive().optional(),
  fxRateUsed: z.number().positive().optional(),
  assetSymbol: z.string().max(16).optional(),
  fromAccountId: z.number().int().positive().optional(),
  toAccountId: z.number().int().positive().optional(),
  category: z.string().max(64).optional(),
  note: z.string().max(500).optional(),
  occurredAt: z.string().optional(),
});

const bodySchema = z.union([
  txItemSchema,
  z.object({ transactions: z.array(txItemSchema).min(1) }),
]);

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = bodySchema.parse(json);
    const items = "transactions" in parsed ? parsed.transactions : [parsed];

    const results: Array<{
      id?: number;
      clientTxId: string;
      status: "created" | "deduplicated";
    }> = [];

    for (const item of items) {
      const existing = await db
        .select({ id: ledgerTransactions.id })
        .from(ledgerTransactions)
        .where(eq(ledgerTransactions.clientTxId, item.clientTxId));

      if (existing.length > 0) {
        results.push({
          id: existing[0].id,
          clientTxId: item.clientTxId,
          status: "deduplicated",
        });
        continue;
      }

      let createdTxId: number | undefined;
      await db.transaction(async (tx) => {
        const occurredAtDate = item.occurredAt
          ? new Date(item.occurredAt)
          : new Date();

        const [inserted] = await tx.insert(ledgerTransactions).values({
          entityId: item.entityId,
          clientTxId: item.clientTxId,
          txType: item.txType,
          amountIdr: item.amountIdr,
          amountUsd:
            item.amountUsd !== undefined ? item.amountUsd.toFixed(6) : null,
          amountBtc:
            item.amountBtc !== undefined ? item.amountBtc.toFixed(8) : null,
          fxRateUsed:
            item.fxRateUsed !== undefined ? item.fxRateUsed.toFixed(2) : null,
          fromAccountId: item.fromAccountId ?? null,
          toAccountId: item.toAccountId ?? null,
          category: item.category ?? null,
          note: item.note ?? null,
          occurredAt: occurredAtDate,
          syncedAt: new Date(),
        });
        createdTxId = inserted.insertId;

        switch (item.txType) {
          case "BORROW": {
            if (!item.toAccountId) {
              throw new Error("toAccountId required for BORROW");
            }
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} + ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.toAccountId));

            const usdAmt =
              item.amountUsd ??
              (item.fxRateUsed ? item.amountIdr / item.fxRateUsed : 0);
            const fxRate =
              item.fxRateUsed ?? (usdAmt > 0 ? item.amountIdr / usdAmt : 15850);

            if (usdAmt > 0) {
              await tx.insert(debtLots).values({
                ledgerTxId: inserted.insertId,
                assetSymbol: item.assetSymbol ?? "USDC",
                originalUsd: usdAmt.toFixed(6),
                remainingUsd: usdAmt.toFixed(6),
                entryFxRate: fxRate.toFixed(2),
                borrowedAt: occurredAtDate,
              });
            }
            break;
          }

          case "SPEND":
          case "EXPENSE": {
            if (!item.fromAccountId) {
              throw new Error("fromAccountId required for SPEND/EXPENSE");
            }
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.fromAccountId));
            break;
          }

          case "RESTORE_PEG":
          case "INCOME": {
            if (!item.toAccountId) {
              throw new Error("toAccountId required for RESTORE_PEG/INCOME");
            }
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} + ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.toAccountId));
            break;
          }

          case "REPAY_DEBT": {
            if (!item.fromAccountId) {
              throw new Error("fromAccountId required for REPAY_DEBT");
            }
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.fromAccountId));

            let remainingToRepay =
              item.amountUsd ??
              (item.fxRateUsed ? item.amountIdr / item.fxRateUsed : 0);

            if (remainingToRepay > 0) {
              const lots = await tx
                .select()
                .from(debtLots)
                .where(gt(debtLots.remainingUsd, "0"))
                .orderBy(asc(debtLots.borrowedAt), asc(debtLots.id));

              for (const lot of lots) {
                if (remainingToRepay <= 0) break;
                const lotRem = Number(lot.remainingUsd);
                const consume = Math.min(lotRem, remainingToRepay);
                const nextRem = Math.max(0, lotRem - consume);
                remainingToRepay -= consume;

                await tx
                  .update(debtLots)
                  .set({ remainingUsd: nextRem.toFixed(6) })
                  .where(eq(debtLots.id, lot.id));
              }
            }
            break;
          }

          case "STACK_COLLATERAL": {
            if (!item.fromAccountId) {
              throw new Error("fromAccountId required for STACK_COLLATERAL");
            }
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.fromAccountId));
            break;
          }

          case "TRANSFER": {
            if (!item.fromAccountId || !item.toAccountId) {
              throw new Error(
                "fromAccountId and toAccountId required for TRANSFER"
              );
            }
            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.fromAccountId));

            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} + ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.toAccountId));
            break;
          }

          case "CROSS_BOOK_TRANSFER": {
            if (!item.fromAccountId || !item.toAccountId) {
              throw new Error(
                "fromAccountId and toAccountId required for CROSS_BOOK_TRANSFER"
              );
            }
            const [fromAcc] = await tx
              .select()
              .from(idrAccounts)
              .where(eq(idrAccounts.id, item.fromAccountId));
            const [toAcc] = await tx
              .select()
              .from(idrAccounts)
              .where(eq(idrAccounts.id, item.toAccountId));
            if (!fromAcc || !toAcc) {
              throw new Error("Pocket asal atau tujuan tidak ditemukan");
            }

            const [fromEnt] = await tx
              .select()
              .from(entities)
              .where(eq(entities.id, fromAcc.entityId));
            const [toEnt] = await tx
              .select()
              .from(entities)
              .where(eq(entities.id, toAcc.entityId));

            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} - ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.fromAccountId));

            await tx
              .update(idrAccounts)
              .set({
                balanceIdr: sql`${idrAccounts.balanceIdr} + ${item.amountIdr}`,
              })
              .where(eq(idrAccounts.id, item.toAccountId));

            // Update source note & insert paired entry in target book
            await tx
              .update(ledgerTransactions)
              .set({
                category: item.category ?? "Transfer Antar Buku",
                note: `Ke ${toEnt?.name ?? "Buku Lain"} (${toAcc.name})${item.note ? ` · ${item.note}` : ""}`,
              })
              .where(eq(ledgerTransactions.id, inserted.insertId));

            await tx.insert(ledgerTransactions).values({
              entityId: toAcc.entityId,
              clientTxId: `${item.clientTxId}-in`,
              txType: "CROSS_BOOK_TRANSFER",
              amountIdr: item.amountIdr,
              fromAccountId: item.fromAccountId,
              toAccountId: item.toAccountId,
              category: item.category ?? "Transfer Antar Buku",
              note: `Dari ${fromEnt?.name ?? "Buku Lain"} (${fromAcc.name})${item.note ? ` · ${item.note}` : ""}`,
              occurredAt: occurredAtDate,
              syncedAt: new Date(),
            });
            break;
          }
        }
      });

      results.push({ id: createdTxId, clientTxId: item.clientTxId, status: "created" });
    }

    return NextResponse.json({ ok: true, id: results[0]?.id, results });
  } catch (err) {
    console.error("Transaction error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Transaction failed" },
      { status: 400 }
    );
  }
}

const patchTxSchema = z.object({
  id: z.number().int().positive(),
  txType: z.enum(["EXPENSE", "INCOME", "TRANSFER", "SPEND", "RESTORE_PEG"]),
  amountIdr: z.number().int().positive(),
  fromAccountId: z.number().int().positive().nullable().optional(),
  toAccountId: z.number().int().positive().nullable().optional(),
  category: z.string().max(64).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  occurredAt: z.string().optional(),
});

const deleteTxSchema = z.object({
  id: z.number().int().positive(),
});

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function reverseBalanceEffect(
  tx: DbTx,
  row: typeof ledgerTransactions.$inferSelect
) {
  switch (row.txType) {
    case "SPEND":
    case "EXPENSE":
    case "REPAY_DEBT":
    case "STACK_COLLATERAL": {
      if (row.fromAccountId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} + ${row.amountIdr}`,
          })
          .where(eq(idrAccounts.id, row.fromAccountId));
      }
      break;
    }
    case "BORROW":
    case "RESTORE_PEG":
    case "INCOME": {
      if (row.toAccountId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} - ${row.amountIdr}`,
          })
          .where(eq(idrAccounts.id, row.toAccountId));
      }
      break;
    }
    case "TRANSFER":
    case "CROSS_BOOK_TRANSFER": {
      if (row.fromAccountId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} + ${row.amountIdr}`,
          })
          .where(eq(idrAccounts.id, row.fromAccountId));
      }
      if (row.toAccountId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} - ${row.amountIdr}`,
          })
          .where(eq(idrAccounts.id, row.toAccountId));
      }
      break;
    }
    case "AUDIT_ADJUSTMENT": {
      if (row.fromAccountId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} + ${row.amountIdr}`,
          })
          .where(eq(idrAccounts.id, row.fromAccountId));
      }
      if (row.toAccountId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} - ${row.amountIdr}`,
          })
          .where(eq(idrAccounts.id, row.toAccountId));
      }
      break;
    }
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchTxSchema.parse(body);

    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(ledgerTransactions)
        .where(eq(ledgerTransactions.id, parsed.id));
      if (!existing) throw new Error("Transaksi tidak ditemukan");
      if (existing.txType === "CROSS_BOOK_TRANSFER") {
        throw new Error(
          "Transfer Antar Buku hanya dapat dihapus lalu dicatat ulang."
        );
      }

      // 1. Reverse old balance effect
      await reverseBalanceEffect(tx, existing);

      // 2. Apply new balance effect
      const needsFrom =
        parsed.txType === "EXPENSE" ||
        parsed.txType === "SPEND" ||
        parsed.txType === "TRANSFER";
      const needsTo =
        parsed.txType === "INCOME" ||
        parsed.txType === "RESTORE_PEG" ||
        parsed.txType === "TRANSFER";

      const nextFromId = needsFrom ? parsed.fromAccountId ?? null : null;
      const nextToId = needsTo ? parsed.toAccountId ?? null : null;

      if (needsFrom && !nextFromId) {
        throw new Error("Pocket asal wajib dipilih");
      }
      if (needsTo && !nextToId) {
        throw new Error("Pocket tujuan wajib dipilih");
      }

      if (nextFromId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} - ${parsed.amountIdr}`,
          })
          .where(eq(idrAccounts.id, nextFromId));
      }
      if (nextToId) {
        await tx
          .update(idrAccounts)
          .set({
            balanceIdr: sql`${idrAccounts.balanceIdr} + ${parsed.amountIdr}`,
          })
          .where(eq(idrAccounts.id, nextToId));
      }

      await tx
        .update(ledgerTransactions)
        .set({
          txType: parsed.txType,
          amountIdr: parsed.amountIdr,
          fromAccountId: nextFromId,
          toAccountId: nextToId,
          category: parsed.category ?? null,
          note: parsed.note ?? null,
          occurredAt: parsed.occurredAt
            ? new Date(parsed.occurredAt)
            : existing.occurredAt,
        })
        .where(eq(ledgerTransactions.id, existing.id));
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update tx" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = await request.json();
    const parsed = deleteTxSchema.parse(body);

    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(ledgerTransactions)
        .where(eq(ledgerTransactions.id, parsed.id));
      if (!existing) throw new Error("Transaksi tidak ditemukan");

      await reverseBalanceEffect(tx, existing);

      await tx
        .delete(ledgerTransactions)
        .where(eq(ledgerTransactions.id, existing.id));

      // Also delete paired entry if CROSS_BOOK_TRANSFER
      if (existing.txType === "CROSS_BOOK_TRANSFER") {
        const baseClientId = existing.clientTxId.endsWith("-in")
          ? existing.clientTxId.slice(0, -3)
          : existing.clientTxId;
        const pairClientId = existing.clientTxId.endsWith("-in")
          ? baseClientId
          : `${baseClientId}-in`;
        await tx
          .delete(ledgerTransactions)
          .where(eq(ledgerTransactions.clientTxId, pairClientId));
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete tx" },
      { status: 400 }
    );
  }
}
