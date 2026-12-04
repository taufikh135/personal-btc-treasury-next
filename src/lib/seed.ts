import { db } from "@/db";
import {
  entities,
  idrAccounts,
  transactionCategories,
  treasurySettings,
} from "@/db/schema";
import { eq } from "drizzle-orm";

export async function ensureInitialTreasuryData() {
  const existingSettings = await db
    .select()
    .from(treasurySettings)
    .where(eq(treasurySettings.id, 1));

  if (existingSettings.length === 0) {
    await db.insert(treasurySettings).values({
      id: 1,
      walletAddress: "",
      hfAlertThreshold: "2.50",
      pegDeviationThresholdPct: "2.00",
      privacyModeDefault: false,
    });
  }

  const existingEntities = await db.select().from(entities);
  if (existingEntities.length === 0) {
    await db.insert(entities).values([
      {
        id: 1,
        name: "BTC Treasury",
        kind: "TREASURY",
        includeInPeg: false,
        description: "Parent Holding & 1:1 Currency Board Monitor",
        isActive: true,
      },
      {
        id: 2,
        name: "Pribadi Harian",
        kind: "PERSONAL",
        includeInPeg: true,
        description: "Kas & transaksi pribadi (ikut hitungan 1:1 Peg)",
        isActive: true,
      },
      {
        id: 3,
        name: "Bisnis Konter / PPOB",
        kind: "BUSINESS",
        includeInPeg: false,
        description: "Operasional usaha konter & PPOB terpisah dari peg",
        isActive: true,
      },
    ]);
  }

  const existingAccounts = await db.select().from(idrAccounts);
  if (existingAccounts.length === 0) {
    await db.insert(idrAccounts).values([
      {
        entityId: 2,
        name: "BCA Treasury",
        type: "BANK",
        balanceIdr: 0,
        isActive: true,
      },
      {
        entityId: 2,
        name: "SeaBank Reserve",
        type: "BANK",
        balanceIdr: 0,
        isActive: true,
      },
      {
        entityId: 2,
        name: "GoPay / QRIS",
        type: "EWALLET",
        balanceIdr: 0,
        isActive: true,
      },
      {
        entityId: 2,
        name: "Dompet Tunai",
        type: "CASH",
        balanceIdr: 0,
        isActive: true,
      },
      {
        entityId: 2,
        name: "Dompet Pribadi",
        type: "CASH",
        balanceIdr: 0,
        isActive: true,
      },
      {
        entityId: 3,
        name: "Kas Laci Konter",
        type: "CASH",
        balanceIdr: 0,
        isActive: true,
      },
      {
        entityId: 3,
        name: "Saldo Server PPOB",
        type: "EWALLET",
        balanceIdr: 0,
        isActive: true,
      },
    ]);
  }

  const existingCategories = await db.select().from(transactionCategories);
  if (existingCategories.length === 0) {
    await db.insert(transactionCategories).values([
      { entityId: 2, name: "Makan & Minum", kind: "EXPENSE", isActive: true },
      { entityId: 2, name: "Transportasi", kind: "EXPENSE", isActive: true },
      { entityId: 2, name: "Tagihan & Utilitas", kind: "EXPENSE", isActive: true },
      { entityId: 2, name: "Gaji / Pemasukan", kind: "INCOME", isActive: true },
      { entityId: 3, name: "Deposit Server PPOB", kind: "EXPENSE", isActive: true },
      { entityId: 3, name: "Operasional Konter", kind: "EXPENSE", isActive: true },
      { entityId: 3, name: "Penjualan Pulsa/PPOB", kind: "INCOME", isActive: true },
      { entityId: 3, name: "Jasa / Servis", kind: "INCOME", isActive: true },
    ]);
  }
}
