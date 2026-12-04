import { NextResponse } from "next/server";
import { db } from "@/db";
import { idrAccounts } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

const createAccountSchema = z.object({
  entityId: z.number().int().positive().default(1),
  name: z.string().min(1).max(100),
  type: z.enum(["BANK", "EWALLET", "CASH"]),
  balanceIdr: z.number().int().min(0).default(0),
});

const patchAccountSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(100).optional(),
  type: z.enum(["BANK", "EWALLET", "CASH"]).optional(),
  isActive: z.boolean().optional(),
});

export async function GET() {
  const rows = await db
    .select()
    .from(idrAccounts)
    .where(eq(idrAccounts.isActive, true));
  return NextResponse.json({ accounts: rows });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createAccountSchema.parse(body);
    const [result] = await db.insert(idrAccounts).values({
      entityId: parsed.entityId,
      name: parsed.name,
      type: parsed.type,
      balanceIdr: parsed.balanceIdr,
      isActive: true,
    });
    return NextResponse.json({ ok: true, id: result.insertId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchAccountSchema.parse(body);
    const updates: Partial<typeof idrAccounts.$inferInsert> = {};
    if (parsed.name !== undefined) updates.name = parsed.name;
    if (parsed.type !== undefined) updates.type = parsed.type;
    if (parsed.isActive !== undefined) updates.isActive = parsed.isActive;

    await db
      .update(idrAccounts)
      .set(updates)
      .where(eq(idrAccounts.id, parsed.id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request" },
      { status: 400 }
    );
  }
}
