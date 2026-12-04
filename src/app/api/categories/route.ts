import { NextResponse } from "next/server";
import { db } from "@/db";
import { transactionCategories } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

const createCategorySchema = z.object({
  entityId: z.number().int().positive(),
  name: z.string().min(1).max(64),
  kind: z.enum(["EXPENSE", "INCOME", "BOTH"]).default("EXPENSE"),
  monthlyBudgetIdr: z.number().int().positive().nullable().optional(),
});

const patchCategorySchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(64).optional(),
  kind: z.enum(["EXPENSE", "INCOME", "BOTH"]).optional(),
  monthlyBudgetIdr: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createCategorySchema.parse(body);

    const [inserted] = await db.insert(transactionCategories).values({
      entityId: parsed.entityId,
      name: parsed.name.trim(),
      kind: parsed.kind,
      monthlyBudgetIdr: parsed.monthlyBudgetIdr ?? null,
      isActive: true,
    });

    return NextResponse.json({ ok: true, id: inserted.insertId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create category" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchCategorySchema.parse(body);

    const updates: Partial<typeof transactionCategories.$inferInsert> = {};
    if (parsed.name !== undefined) updates.name = parsed.name.trim();
    if (parsed.kind !== undefined) updates.kind = parsed.kind;
    if (parsed.monthlyBudgetIdr !== undefined)
      updates.monthlyBudgetIdr = parsed.monthlyBudgetIdr;
    if (parsed.isActive !== undefined) updates.isActive = parsed.isActive;

    await db
      .update(transactionCategories)
      .set(updates)
      .where(eq(transactionCategories.id, parsed.id));

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update category" },
      { status: 400 }
    );
  }
}
