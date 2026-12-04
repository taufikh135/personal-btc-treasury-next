import { NextResponse } from "next/server";
import { db } from "@/db";
import { idrAccounts, ledgerTransactions, transactionCategories } from "@/db/schema";
import { and, desc, eq, gte, lte } from "drizzle-orm";

export const dynamic = "force-dynamic";

interface CategoryBucket {
  category: string;
  amountIdr: number;
  pct: number;
  count: number;
  transactions: Array<{
    id: number;
    amountIdr: number;
    note: string | null;
    occurredAt: string;
    accountName: string;
  }>;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const entityId = Number(searchParams.get("entityId") ?? "2") || 2;
    const period = searchParams.get("period") ?? "month"; // today | 7d | month | custom_month | all
    const monthParam = searchParams.get("month"); // YYYY-MM

    const now = new Date();
    let startDate: Date | null = null;
    let endDate: Date | null = null;

    if (period === "today") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (period === "7d") {
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (period === "month") {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (period === "custom_month" && monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      const [y, m] = monthParam.split("-").map(Number);
      startDate = new Date(y, m - 1, 1);
      endDate = new Date(y, m, 0, 23, 59, 59, 999);
    }

    const conditions = [eq(ledgerTransactions.entityId, entityId)];
    if (startDate) {
      conditions.push(gte(ledgerTransactions.occurredAt, startDate));
    }
    if (endDate) {
      conditions.push(lte(ledgerTransactions.occurredAt, endDate));
    }

    const [txs, allAccs, cats] = await Promise.all([
      db
        .select()
        .from(ledgerTransactions)
        .where(and(...conditions))
        .orderBy(desc(ledgerTransactions.occurredAt), desc(ledgerTransactions.id)),
      db.select().from(idrAccounts),
      db
        .select()
        .from(transactionCategories)
        .where(
          and(
            eq(transactionCategories.entityId, entityId),
            eq(transactionCategories.isActive, true)
          )
        ),
    ]);

    const budgetMap = new Map(
      cats.map((c) => [c.name, c.monthlyBudgetIdr ?? null])
    );

    const accMap = new Map(allAccs.map((a) => [a.id, a]));

    let totalIncomeIdr = 0;
    let totalExpenseIdr = 0;
    let crossBookInIdr = 0;
    let crossBookOutIdr = 0;

    const expenseMap = new Map<string, Omit<CategoryBucket, "pct">>();
    const incomeMap = new Map<string, Omit<CategoryBucket, "pct">>();
    const dailyMap = new Map<
      string,
      { date: string; incomeIdr: number; expenseIdr: number }
    >();

    const toLocalKey = (d: Date) => {
      const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
      return wib.toISOString().slice(0, 10);
    };

    for (const tx of txs) {
      const dKey = toLocalKey(tx.occurredAt);
      if (tx.txType === "INCOME" || tx.txType === "RESTORE_PEG") {
        totalIncomeIdr += tx.amountIdr;
        const day = dailyMap.get(dKey) ?? {
          date: dKey,
          incomeIdr: 0,
          expenseIdr: 0,
        };
        day.incomeIdr += tx.amountIdr;
        dailyMap.set(dKey, day);
        const cat = tx.category?.trim() || "Tanpa Kategori";
        const bucket = incomeMap.get(cat) ?? {
          category: cat,
          amountIdr: 0,
          count: 0,
          transactions: [],
        };
        bucket.amountIdr += tx.amountIdr;
        bucket.count += 1;
        bucket.transactions.push({
          id: tx.id,
          amountIdr: tx.amountIdr,
          note: tx.note,
          occurredAt: tx.occurredAt.toISOString(),
          accountName: tx.toAccountId
            ? accMap.get(tx.toAccountId)?.name ?? "-"
            : "-",
        });
        incomeMap.set(cat, bucket);
      } else if (tx.txType === "EXPENSE" || tx.txType === "SPEND") {
        totalExpenseIdr += tx.amountIdr;
        const day = dailyMap.get(dKey) ?? {
          date: dKey,
          incomeIdr: 0,
          expenseIdr: 0,
        };
        day.expenseIdr += tx.amountIdr;
        dailyMap.set(dKey, day);
        const cat = tx.category?.trim() || "Tanpa Kategori";
        const bucket = expenseMap.get(cat) ?? {
          category: cat,
          amountIdr: 0,
          count: 0,
          transactions: [],
        };
        bucket.amountIdr += tx.amountIdr;
        bucket.count += 1;
        bucket.transactions.push({
          id: tx.id,
          amountIdr: tx.amountIdr,
          note: tx.note,
          occurredAt: tx.occurredAt.toISOString(),
          accountName: tx.fromAccountId
            ? accMap.get(tx.fromAccountId)?.name ?? "-"
            : "-",
        });
        expenseMap.set(cat, bucket);
      } else if (tx.txType === "CROSS_BOOK_TRANSFER") {
        const toAcc = tx.toAccountId ? accMap.get(tx.toAccountId) : undefined;
        if (toAcc && toAcc.entityId === entityId) {
          crossBookInIdr += tx.amountIdr;
        } else {
          crossBookOutIdr += tx.amountIdr;
        }
      }
    }

    const finalize = (
      map: Map<string, Omit<CategoryBucket, "pct">>,
      total: number,
      includeBudget = false
    ): Array<CategoryBucket & { budgetIdr: number | null }> =>
      Array.from(map.values())
        .sort((a, b) => b.amountIdr - a.amountIdr)
        .map((b) => ({
          ...b,
          pct: total > 0 ? Number(((b.amountIdr / total) * 100).toFixed(1)) : 0,
          budgetIdr: includeBudget ? (budgetMap.get(b.category) ?? null) : null,
        }));

    const dailySeries = Array.from(dailyMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    return NextResponse.json({
      entityId,
      period,
      totalIncomeIdr,
      totalExpenseIdr,
      netCashflowIdr: totalIncomeIdr - totalExpenseIdr,
      crossBookInIdr,
      crossBookOutIdr,
      dailySeries,
      expenseByCategory: finalize(expenseMap, totalExpenseIdr, true),
      incomeByCategory: finalize(incomeMap, totalIncomeIdr, false),
    });
  } catch (err) {
    console.error("Reports error:", err);
    return NextResponse.json(
      { error: "Failed to generate report" },
      { status: 500 }
    );
  }
}
