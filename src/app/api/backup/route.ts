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
} from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [
      ents,
      accs,
      txs,
      lots,
      obls,
      oblEvents,
      cats,
      goals,
      bills,
      snaps,
      audits,
    ] = await Promise.all([
      db.select().from(entities),
      db.select().from(idrAccounts),
      db.select().from(ledgerTransactions),
      db.select().from(debtLots),
      db.select().from(bookObligations),
      db.select().from(obligationEvents),
      db.select().from(transactionCategories),
      db.select().from(bookGoals),
      db.select().from(bookBills),
      db.select().from(dailySnapshots),
      db.select().from(balanceAudits),
    ]);

    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        entities: ents,
        idrAccounts: accs,
        ledgerTransactions: txs,
        debtLots: lots,
        bookObligations: obls,
        obligationEvents: oblEvents,
        transactionCategories: cats,
        bookGoals: goals,
        bookBills: bills,
        dailySnapshots: snaps,
        balanceAudits: audits,
      },
    };

    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="btc-treasury-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Export failed" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      version?: number;
      data?: Record<string, unknown[]>;
    };
    if (!body?.data || typeof body.data !== "object") {
      return NextResponse.json(
        { error: "Format file backup JSON tidak valid." },
        { status: 400 }
      );
    }

    const d = body.data;
    const toDate = (v: unknown) =>
      v ? new Date(String(v)) : new Date();

    await db.transaction(async (tx) => {
      await tx.delete(obligationEvents);
      await tx.delete(bookObligations);
      await tx.delete(bookBills);
      await tx.delete(bookGoals);
      await tx.delete(transactionCategories);
      await tx.delete(balanceAudits);
      await tx.delete(dailySnapshots);
      await tx.delete(debtLots);
      await tx.delete(ledgerTransactions);
      await tx.delete(idrAccounts);
      await tx.delete(entities);

      if (Array.isArray(d.entities) && d.entities.length > 0) {
        await tx.insert(entities).values(
          (d.entities as Array<typeof entities.$inferInsert>).map((r) => ({
            ...r,
            createdAt: toDate(r.createdAt),
          }))
        );
      }
      if (Array.isArray(d.idrAccounts) && d.idrAccounts.length > 0) {
        await tx.insert(idrAccounts).values(
          (d.idrAccounts as Array<typeof idrAccounts.$inferInsert>).map(
            (r) => ({
              ...r,
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })
          )
        );
      }
      if (
        Array.isArray(d.ledgerTransactions) &&
        d.ledgerTransactions.length > 0
      ) {
        await tx.insert(ledgerTransactions).values(
          (
            d.ledgerTransactions as Array<
              typeof ledgerTransactions.$inferInsert
            >
          ).map((r) => ({
            ...r,
            occurredAt: toDate(r.occurredAt),
            syncedAt: toDate(r.syncedAt),
            createdAt: toDate(r.createdAt),
          }))
        );
      }
      if (Array.isArray(d.debtLots) && d.debtLots.length > 0) {
        await tx.insert(debtLots).values(
          (d.debtLots as Array<typeof debtLots.$inferInsert>).map((r) => ({
            ...r,
            borrowedAt: toDate(r.borrowedAt),
          }))
        );
      }
      if (Array.isArray(d.bookObligations) && d.bookObligations.length > 0) {
        await tx.insert(bookObligations).values(
          (
            d.bookObligations as Array<typeof bookObligations.$inferInsert>
          ).map((r) => ({
            ...r,
            occurredAt: toDate(r.occurredAt),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          }))
        );
      }
      if (Array.isArray(d.obligationEvents) && d.obligationEvents.length > 0) {
        await tx.insert(obligationEvents).values(
          (
            d.obligationEvents as Array<typeof obligationEvents.$inferInsert>
          ).map((r) => ({
            ...r,
            occurredAt: toDate(r.occurredAt),
            createdAt: toDate(r.createdAt),
          }))
        );
      }
      if (
        Array.isArray(d.transactionCategories) &&
        d.transactionCategories.length > 0
      ) {
        await tx.insert(transactionCategories).values(
          (
            d.transactionCategories as Array<
              typeof transactionCategories.$inferInsert
            >
          ).map((r) => ({
            ...r,
            createdAt: toDate(r.createdAt),
          }))
        );
      }
      if (Array.isArray(d.bookGoals) && d.bookGoals.length > 0) {
        await tx.insert(bookGoals).values(
          (d.bookGoals as Array<typeof bookGoals.$inferInsert>).map((r) => ({
            ...r,
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          }))
        );
      }
      if (Array.isArray(d.bookBills) && d.bookBills.length > 0) {
        await tx.insert(bookBills).values(
          (d.bookBills as Array<typeof bookBills.$inferInsert>).map((r) => ({
            ...r,
            lastPaidAt: r.lastPaidAt ? toDate(r.lastPaidAt) : null,
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          }))
        );
      }
      if (Array.isArray(d.dailySnapshots) && d.dailySnapshots.length > 0) {
        await tx.insert(dailySnapshots).values(
          (d.dailySnapshots as Array<typeof dailySnapshots.$inferInsert>).map(
            (r) => ({
              ...r,
              createdAt: toDate(r.createdAt),
            })
          )
        );
      }
      if (Array.isArray(d.balanceAudits) && d.balanceAudits.length > 0) {
        await tx.insert(balanceAudits).values(
          (d.balanceAudits as Array<typeof balanceAudits.$inferInsert>).map(
            (r) => ({
              ...r,
              auditedAt: toDate(r.auditedAt),
            })
          )
        );
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Restore failed" },
      { status: 400 }
    );
  }
}
