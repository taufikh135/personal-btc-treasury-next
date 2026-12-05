import {
  mysqlTable,
  serial,
  varchar,
  bigint,
  decimal,
  boolean,
  text,
  timestamp,
  mysqlEnum,
  int,
} from "drizzle-orm/mysql-core";

export const treasurySettings = mysqlTable("treasury_settings", {
  id: int("id").primaryKey().default(1),
  walletAddress: varchar("wallet_address", { length: 42 }).default(""),
  hfAlertThreshold: decimal("hf_alert_threshold", { precision: 6, scale: 2 })
    .notNull()
    .default("2.50"),
  pegDeviationThresholdPct: decimal("peg_deviation_threshold_pct", {
    precision: 5,
    scale: 2,
  })
    .notNull()
    .default("2.00"),
  pinHash: varchar("pin_hash", { length: 255 }),
  webauthnCredentialId: text("webauthn_credential_id"),
  webauthnPublicKey: text("webauthn_public_key"),
  privacyModeDefault: boolean("privacy_mode_default").notNull().default(false),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const entities = mysqlTable("entities", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  kind: mysqlEnum("kind", ["TREASURY", "PERSONAL", "BUSINESS"]).notNull(),
  includeInPeg: boolean("include_in_peg").notNull().default(false),
  description: varchar("description", { length: 255 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const idrAccounts = mysqlTable("idr_accounts", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(1),
  groupKind: mysqlEnum("group_kind", ["PERSONAL", "BUSINESS", "OTHER"])
    .notNull()
    .default("PERSONAL"),
  includeInPeg: boolean("include_in_peg").notNull().default(true),
  name: varchar("name", { length: 100 }).notNull(),
  type: mysqlEnum("type", ["BANK", "EWALLET", "CASH"]).notNull(),
  balanceIdr: bigint("balance_idr", { mode: "number" }).notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const ledgerTransactions = mysqlTable("ledger_transactions", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(1),
  clientTxId: varchar("client_tx_id", { length: 64 }).notNull().unique(),
  txType: mysqlEnum("tx_type", [
    "BORROW",
    "SPEND",
    "RESTORE_PEG",
    "REPAY_DEBT",
    "STACK_COLLATERAL",
    "TRANSFER",
    "AUDIT_ADJUSTMENT",
    "INCOME",
    "EXPENSE",
    "CROSS_BOOK_TRANSFER",
  ]).notNull(),
  amountIdr: bigint("amount_idr", { mode: "number" }).notNull().default(0),
  amountUsd: decimal("amount_usd", { precision: 18, scale: 6 }),
  amountBtc: decimal("amount_btc", { precision: 18, scale: 8 }),
  fxRateUsed: decimal("fx_rate_used", { precision: 14, scale: 2 }),
  fromAccountId: bigint("from_account_id", { mode: "number", unsigned: true }),
  toAccountId: bigint("to_account_id", { mode: "number", unsigned: true }),
  category: varchar("category", { length: 64 }),
  note: text("note"),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  syncedAt: timestamp("synced_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const debtLots = mysqlTable("debt_lots", {
  id: serial("id").primaryKey(),
  ledgerTxId: bigint("ledger_tx_id", { mode: "number", unsigned: true }),
  assetSymbol: varchar("asset_symbol", { length: 16 }).notNull().default("USDC"),
  originalUsd: decimal("original_usd", { precision: 18, scale: 6 }).notNull(),
  remainingUsd: decimal("remaining_usd", { precision: 18, scale: 6 }).notNull(),
  entryFxRate: decimal("entry_fx_rate", { precision: 14, scale: 2 }).notNull(),
  borrowedAt: timestamp("borrowed_at").defaultNow().notNull(),
});

export const balanceAudits = mysqlTable("balance_audits", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(1),
  accountId: bigint("account_id", { mode: "number", unsigned: true }).notNull(),
  systemBalanceIdr: bigint("system_balance_idr", { mode: "number" }).notNull(),
  actualBalanceIdr: bigint("actual_balance_idr", { mode: "number" }).notNull(),
  varianceIdr: bigint("variance_idr", { mode: "number" }).notNull(),
  note: text("note"),
  auditedAt: timestamp("audited_at").defaultNow().notNull(),
});

export const dailySnapshots = mysqlTable("daily_snapshots", {
  id: serial("id").primaryKey(),
  snapshotDate: varchar("snapshot_date", { length: 10 }).notNull().unique(),
  btcCollateral: decimal("btc_collateral", { precision: 18, scale: 8 }).notNull(),
  btcPriceUsd: decimal("btc_price_usd", { precision: 14, scale: 2 }).notNull(),
  collateralValueUsd: decimal("collateral_value_usd", {
    precision: 18,
    scale: 2,
  }).notNull(),
  debtUsd: decimal("debt_usd", { precision: 18, scale: 6 }).notNull(),
  netEquityUsd: decimal("net_equity_usd", { precision: 18, scale: 2 }).notNull(),
  spotFxUsdIdr: decimal("spot_fx_usd_idr", { precision: 14, scale: 2 }).notNull(),
  netEquityIdr: bigint("net_equity_idr", { mode: "number" }).notNull(),
  totalCashIdr: bigint("total_cash_idr", { mode: "number" }).notNull(),
  pegRatioPct: decimal("peg_ratio_pct", { precision: 8, scale: 2 }).notNull(),
  healthFactor: decimal("health_factor", { precision: 8, scale: 4 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const marketCache = mysqlTable("market_cache", {
  pair: varchar("pair", { length: 32 }).primaryKey(),
  price: decimal("price", { precision: 18, scale: 4 }).notNull(),
  source: varchar("source", { length: 64 }).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  endpoint: varchar("endpoint", { length: 512 }).notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const bookObligations = mysqlTable("book_obligations", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(1),
  direction: mysqlEnum("direction", ["PAYABLE", "RECEIVABLE"]).notNull(),
  counterparty: varchar("counterparty", { length: 120 }).notNull(),
  totalAmountIdr: bigint("total_amount_idr", { mode: "number" }).notNull(),
  remainingAmountIdr: bigint("remaining_amount_idr", {
    mode: "number",
  }).notNull(),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  dueDate: varchar("due_date", { length: 25 }),
  note: text("note"),
  status: mysqlEnum("status", ["OPEN", "PAID"]).notNull().default("OPEN"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const obligationEvents = mysqlTable("obligation_events", {
  id: serial("id").primaryKey(),
  obligationId: bigint("obligation_id", {
    mode: "number",
    unsigned: true,
  }).notNull(),
  eventType: mysqlEnum("event_type", ["CREATE", "TOPUP", "PAYMENT"]).notNull(),
  amountIdr: bigint("amount_idr", { mode: "number" }).notNull(),
  accountId: bigint("account_id", { mode: "number", unsigned: true }),
  note: text("note"),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const transactionCategories = mysqlTable("transaction_categories", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(2),
  name: varchar("name", { length: 64 }).notNull(),
  kind: mysqlEnum("kind", ["EXPENSE", "INCOME", "BOTH"])
    .notNull()
    .default("EXPENSE"),
  monthlyBudgetIdr: bigint("monthly_budget_idr", { mode: "number" }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const bookGoals = mysqlTable("book_goals", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(2),
  title: varchar("title", { length: 120 }).notNull(),
  targetAmountIdr: bigint("target_amount_idr", { mode: "number" }).notNull(),
  currentAmountIdr: bigint("current_amount_idr", { mode: "number" })
    .notNull()
    .default(0),
  targetDate: varchar("target_date", { length: 10 }),
  note: text("note"),
  includeInNetWorth: boolean("include_in_net_worth").notNull().default(true),
  status: mysqlEnum("status", ["ACTIVE", "COMPLETED"])
    .notNull()
    .default("ACTIVE"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const bookBills = mysqlTable("book_bills", {
  id: serial("id").primaryKey(),
  entityId: bigint("entity_id", { mode: "number", unsigned: true })
    .notNull()
    .default(2),
  title: varchar("title", { length: 120 }).notNull(),
  amountIdr: bigint("amount_idr", { mode: "number" }).notNull(),
  category: varchar("category", { length: 64 }),
  cycle: mysqlEnum("cycle", ["ONCE", "WEEKLY", "MONTHLY", "YEARLY"])
    .notNull()
    .default("MONTHLY"),
  dueDate: varchar("due_date", { length: 25 }).notNull(),
  note: text("note"),
  status: mysqlEnum("status", ["UNPAID", "PAID"]).notNull().default("UNPAID"),
  lastPaidAt: timestamp("last_paid_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
