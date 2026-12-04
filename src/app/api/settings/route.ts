import { NextResponse } from "next/server";
import { db } from "@/db";
import { treasurySettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";
import { isAddress } from "viem";
import { ensureInitialTreasuryData } from "@/lib/seed";

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(pin, salt, 32);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

const patchSettingsSchema = z.object({
  walletAddress: z.string().optional(),
  hfAlertThreshold: z.number().min(1.05).max(10).optional(),
  pegDeviationThresholdPct: z.number().min(0.1).max(50).optional(),
  privacyModeDefault: z.boolean().optional(),
  newPin: z.string().min(4).max(12).nullable().optional(),
  webauthnCredentialId: z.string().nullable().optional(),
});

export async function PATCH(request: Request) {
  try {
    await ensureInitialTreasuryData();
    const body = await request.json();
    const parsed = patchSettingsSchema.parse(body);

    const updates: Partial<typeof treasurySettings.$inferInsert> = {};

    if (parsed.walletAddress !== undefined) {
      const trimmed = parsed.walletAddress.trim();
      if (trimmed !== "" && !isAddress(trimmed)) {
        return NextResponse.json(
          { error: "Alamat wallet Base tidak valid (harus 0x...)." },
          { status: 400 }
        );
      }
      updates.walletAddress = trimmed;
    }
    if (parsed.hfAlertThreshold !== undefined) {
      updates.hfAlertThreshold = parsed.hfAlertThreshold.toFixed(2);
    }
    if (parsed.pegDeviationThresholdPct !== undefined) {
      updates.pegDeviationThresholdPct =
        parsed.pegDeviationThresholdPct.toFixed(2);
    }
    if (parsed.privacyModeDefault !== undefined) {
      updates.privacyModeDefault = parsed.privacyModeDefault;
    }
    if (parsed.newPin !== undefined) {
      updates.pinHash = parsed.newPin ? hashPin(parsed.newPin) : null;
    }
    if (parsed.webauthnCredentialId !== undefined) {
      updates.webauthnCredentialId = parsed.webauthnCredentialId;
    }

    if (Object.keys(updates).length > 0) {
      await db
        .update(treasurySettings)
        .set(updates)
        .where(eq(treasurySettings.id, 1));
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update settings" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { pin?: string };
    const [settings] = await db
      .select()
      .from(treasurySettings)
      .where(eq(treasurySettings.id, 1));

    if (!settings?.pinHash) {
      return NextResponse.json({ valid: true });
    }
    if (!body.pin) {
      return NextResponse.json({ valid: false }, { status: 401 });
    }
    const valid = verifyPinHash(body.pin, settings.pinHash);
    return NextResponse.json({ valid }, { status: valid ? 200 : 401 });
  } catch {
    return NextResponse.json({ valid: false }, { status: 400 });
  }
}
