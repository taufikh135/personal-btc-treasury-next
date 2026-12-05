import type { AavePositionData } from "@/lib/aave";
import type { PegSummary } from "@/lib/accounting";
import type { MarketData } from "@/lib/market";

export interface TreasuryEntity {
  id: number;
  name: string;
  kind: "TREASURY" | "PERSONAL" | "BUSINESS";
  includeInPeg: boolean;
  description: string | null;
  totalCashIdr: number;
  totalGoalsIdr: number;
  totalPayableIdr: number;
  totalReceivableIdr: number;
  netWorthIdr: number;
}

export interface ObligationEvent {
  id: number;
  obligationId: number;
  eventType: "CREATE" | "TOPUP" | "PAYMENT";
  amountIdr: number;
  accountId: number | null;
  note: string | null;
  occurredAt: string;
}

export interface BookObligation {
  id: number;
  entityId: number;
  direction: "PAYABLE" | "RECEIVABLE";
  counterparty: string;
  totalAmountIdr: number;
  remainingAmountIdr: number;
  occurredAt: string;
  dueDate: string | null;
  note: string | null;
  status: "OPEN" | "PAID";
  createdAt: string;
  events: ObligationEvent[];
}

export interface TransactionCategory {
  id: number;
  entityId: number;
  name: string;
  kind: "EXPENSE" | "INCOME" | "BOTH";
  monthlyBudgetIdr: number | null;
  isActive: boolean;
}

export interface DueReminder {
  kind: "BILL" | "OBLIGATION";
  id: number;
  entityId: number;
  entityName: string;
  title: string;
  amountIdr: number;
  dueDate: string;
  isOverdue: boolean;
}

export interface BookGoal {
  id: number;
  entityId: number;
  title: string;
  targetAmountIdr: number;
  currentAmountIdr: number;
  targetDate: string | null;
  note: string | null;
  includeInNetWorth: boolean;
  status: "ACTIVE" | "COMPLETED";
  createdAt: string;
}

export interface BookBill {
  id: number;
  entityId: number;
  title: string;
  amountIdr: number;
  category: string | null;
  cycle: "ONCE" | "WEEKLY" | "MONTHLY" | "YEARLY";
  dueDate: string;
  note: string | null;
  status: "UNPAID" | "PAID";
  lastPaidAt: string | null;
}

export interface IdrAccount {
  id: number;
  entityId: number;
  name: string;
  type: "BANK" | "EWALLET" | "CASH";
  balanceIdr: number;
  isActive: boolean;
}

export interface LedgerTransaction {
  id: number;
  entityId: number;
  clientTxId: string;
  txType:
    | "BORROW"
    | "SPEND"
    | "RESTORE_PEG"
    | "REPAY_DEBT"
    | "STACK_COLLATERAL"
    | "TRANSFER"
    | "AUDIT_ADJUSTMENT"
    | "INCOME"
    | "EXPENSE"
    | "CROSS_BOOK_TRANSFER";
  amountIdr: number;
  amountUsd: string | null;
  amountBtc: string | null;
  fxRateUsed: string | null;
  fromAccountId: number | null;
  toAccountId: number | null;
  category: string | null;
  note: string | null;
  occurredAt: string;
}

export interface DailySnapshot {
  id: number;
  snapshotDate: string;
  btcCollateral: string;
  btcPriceUsd: string;
  collateralValueUsd: string;
  debtUsd: string;
  netEquityUsd: string;
  spotFxUsdIdr: string;
  netEquityIdr: number;
  totalCashIdr: number;
  pegRatioPct: string;
  healthFactor: string;
}

export interface BalanceAudit {
  id: number;
  accountId: number;
  systemBalanceIdr: number;
  actualBalanceIdr: number;
  varianceIdr: number;
  note: string | null;
  auditedAt: string;
}

export interface TreasuryOverview {
  settings: {
    walletAddress: string;
    hfAlertThreshold: number;
    pegDeviationThresholdPct: number;
    hasPin: boolean;
    privacyModeDefault: boolean;
  };
  entities: TreasuryEntity[];
  activeEntity: {
    id: number;
    name: string;
    kind: "TREASURY" | "PERSONAL" | "BUSINESS";
    includeInPeg: boolean;
    description: string | null;
  };
  market: MarketData;
  aave: AavePositionData;
  peg: PegSummary;
  netEquity: {
    usd: number;
    idr: number;
  };
  accounts: IdrAccount[];
  allAccounts: IdrAccount[];
  peggedAccounts: IdrAccount[];
  obligations: BookObligation[];
  goals: BookGoal[];
  bills: BookBill[];
  categories: TransactionCategory[];
  transactions: LedgerTransaction[];
  snapshots: DailySnapshot[];
  audits: BalanceAudit[];
  alerts: Array<{
    level: "WARNING" | "CRITICAL";
    code: string;
    message: string;
  }>;
  dueReminders: DueReminder[];
  onChainDebtDeltaUsd: number;
}
