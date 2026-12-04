import { NextResponse } from "next/server";
import { db } from "@/db";
import { entities, idrAccounts } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ensureInitialTreasuryData } from "@/lib/seed";

const createEntitySchema = z.object({
  name: z.string().min(1).max(100),
  kind: z.enum(["PERSONAL", "BUSINESS"]),
  includeInPeg: z.boolean().optional(),
  description: z.string().max(255).optional(),
  initialPocketName: z.string().max(100).optional(),
});

const patchEntitySchema = z.object({
  id: z.number().int().positive(),
  includeInPeg: z.boolean().optional(),
  name: z.string().min(1).max(100).optional(),
  kind: z.enum(["PERSONAL", "BUSINESS"]).optional(),
  isActive: z.boolean().optional(),
});

export async function GET() {
  await ensureInitialTreasuryData();
  const rows = await db
    .select()
    .from(entities)
    .where(eq(entities.isActive, true));
  return NextResponse.json({ entities: rows });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createEntitySchema.parse(body);

    const [inserted] = await db.insert(entities).values({
      name: parsed.name.trim(),
      kind: parsed.kind,
      includeInPeg: parsed.includeInPeg ?? parsed.kind === "PERSONAL",
      description: parsed.description?.trim() ?? null,
      isActive: true,
    });

    await db.insert(idrAccounts).values({
      entityId: inserted.insertId,
      name:
        parsed.initialPocketName?.trim() ||
        (parsed.kind === "BUSINESS" ? "Kas Operasional" : "Dompet Utama"),
      type: "CASH",
      balanceIdr: 0,
      isActive: true,
    });

    return NextResponse.json({ ok: true, id: inserted.insertId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create entity" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = patchEntitySchema.parse(body);
    const updates: Partial<typeof entities.$inferInsert> = {};
    if (parsed.includeInPeg !== undefined)
      updates.includeInPeg = parsed.includeInPeg;
    if (parsed.name !== undefined) updates.name = parsed.name.trim();
    if (parsed.kind !== undefined && parsed.id !== 1) updates.kind = parsed.kind;
    if (parsed.isActive !== undefined && parsed.id !== 1) {
      updates.isActive = parsed.isActive;
    }

    await db.update(entities).set(updates).where(eq(entities.id, parsed.id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update entity" },
      { status: 400 }
    );
  }
}
