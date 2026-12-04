"use client";

import { useCallback, useEffect, useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import {
  formatDateSectionLabel,
  formatDateTime,
  formatIdr,
  getLocalDateKey,
} from "@/lib/format";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Download,
  Repeat,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface CategoryBucket {
  category: string;
  amountIdr: number;
  pct: number;
  budgetIdr: number | null;
  count: number;
  transactions: Array<{
    id: number;
    amountIdr: number;
    note: string | null;
    occurredAt: string;
    accountName: string;
  }>;
}

interface DailyPoint {
  date: string;
  incomeIdr: number;
  expenseIdr: number;
}

interface ReportData {
  entityId: number;
  period: string;
  totalIncomeIdr: number;
  totalExpenseIdr: number;
  netCashflowIdr: number;
  crossBookInIdr: number;
  crossBookOutIdr: number;
  dailySeries: DailyPoint[];
  expenseByCategory: CategoryBucket[];
  incomeByCategory: CategoryBucket[];
}

interface ReportsTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
}

type PeriodOption = "today" | "7d" | "month" | "custom_month" | "all";

export function ReportsTab({ data, privacyBlur }: ReportsTabProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const entity = data.activeEntity;

  const [period, setPeriod] = useState<PeriodOption>("month");
  const [monthValue, setMonthValue] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [viewKind, setViewKind] = useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        entityId: String(entity.id),
        period,
      });
      if (period === "custom_month") {
        qs.set("month", monthValue);
      }
      const res = await fetch(`/api/reports?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as ReportData;
        setReport(json);
      }
    } finally {
      setLoading(false);
    }
  }, [entity.id, monthValue, period]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReport();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadReport]);

  const buckets =
    viewKind === "EXPENSE"
      ? report?.expenseByCategory ?? []
      : report?.incomeByCategory ?? [];

  function handleExportCsv() {
    if (!report) return;
    const rows: string[] = [
      "Jenis,Kategori,Tanggal,Rekening,Nominal_IDR,Catatan",
    ];
    for (const b of report.expenseByCategory) {
      for (const tx of b.transactions) {
        rows.push(
          `"PENGELUARAN","${b.category.replace(/"/g, '""')}","${tx.occurredAt}","${tx.accountName.replace(/"/g, '""')}",${tx.amountIdr},"${(tx.note ?? "").replace(/"/g, '""')}"`
        );
      }
    }
    for (const b of report.incomeByCategory) {
      for (const tx of b.transactions) {
        rows.push(
          `"PEMASUKAN","${b.category.replace(/"/g, '""')}","${tx.occurredAt}","${tx.accountName.replace(/"/g, '""')}",${tx.amountIdr},"${(tx.note ?? "").replace(/"/g, '""')}"`
        );
      }
    }
    const blob = new Blob([rows.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `laporan-${entity.name.toLowerCase().replace(/\s+/g, "-")}-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 pb-4">
      {/* Period Filter */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-indigo-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Laporan {entity.name}
            </h2>
          </div>
          {report && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              <Download className="h-3 w-3" /> CSV
            </button>
          )}
        </div>

        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {(
            [
              { id: "today", label: "Hari Ini" },
              { id: "7d", label: "7 Hari" },
              { id: "month", label: "Bulan Ini" },
              { id: "custom_month", label: "Pilih Bulan" },
              { id: "all", label: "Semua" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPeriod(p.id);
                setExpandedCat(null);
              }}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                period === p.id
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {period === "custom_month" && (
          <input
            type="month"
            value={monthValue}
            onChange={(e) => setMonthValue(e.target.value)}
            className="mt-2.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
          />
        )}

        {/* Cashflow Summary */}
        {report && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-2xl bg-emerald-50/70 p-2.5">
                <p className="flex items-center gap-0.5 text-[10px] font-medium text-emerald-700">
                  <ArrowDownLeft className="h-3 w-3" /> Pemasukan
                </p>
                <p
                  className={`mt-0.5 font-mono text-xs font-bold text-emerald-700 ${blurCls}`}
                >
                  {formatIdr(report.totalIncomeIdr, true)}
                </p>
              </div>
              <div className="rounded-2xl bg-rose-50/70 p-2.5">
                <p className="flex items-center gap-0.5 text-[10px] font-medium text-rose-700">
                  <ArrowUpRight className="h-3 w-3" /> Pengeluaran
                </p>
                <p
                  className={`mt-0.5 font-mono text-xs font-bold text-rose-700 ${blurCls}`}
                >
                  {formatIdr(report.totalExpenseIdr, true)}
                </p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-2.5">
                <p className="text-[10px] font-medium text-slate-500">
                  Net Cashflow
                </p>
                <p
                  className={`mt-0.5 font-mono text-xs font-bold ${
                    report.netCashflowIdr >= 0
                      ? "text-indigo-700"
                      : "text-rose-600"
                  } ${blurCls}`}
                >
                  {report.netCashflowIdr >= 0 ? "+" : ""}
                  {formatIdr(report.netCashflowIdr, true)}
                </p>
              </div>
            </div>

            {(report.crossBookInIdr > 0 || report.crossBookOutIdr > 0) && (
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <Repeat className="h-3.5 w-3.5 text-indigo-600" />
                  Mutasi Antar Buku (Terpisah)
                </span>
                <div className={`flex gap-3 font-mono font-semibold ${blurCls}`}>
                  <span className="text-emerald-600">
                    +{formatIdr(report.crossBookInIdr, true)}
                  </span>
                  <span className="text-rose-600">
                    -{formatIdr(report.crossBookOutIdr, true)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Dual Line Chart (Recharts): Daily Income vs Expense Trend */}
      {report && report.dailySeries.length > 0 && (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Grafik Tren Harian
            </h3>
            <div className="flex items-center gap-3 text-[10px] font-semibold">
              <span className="flex items-center gap-1 text-emerald-600">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Masuk
              </span>
              <span className="flex items-center gap-1 text-rose-600">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                Keluar
              </span>
            </div>
          </div>

          <div
            className={`mt-3 h-48 w-full rounded-2xl bg-slate-50 p-2 ${blurCls}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={report.dailySeries.map((p) => ({
                  ...p,
                  shortDate: p.date.slice(5),
                }))}
                margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="shortDate"
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) =>
                    Number(v) >= 1_000_000
                      ? `${(Number(v) / 1_000_000).toFixed(1)}jt`
                      : Number(v) >= 1000
                        ? `${Math.round(Number(v) / 1000)}rb`
                        : String(v)
                  }
                />
                <Tooltip
                  formatter={(value, name) => [
                    formatIdr(Number(value ?? 0)),
                    name === "incomeIdr" ? "Masuk" : "Keluar",
                  ]}
                  labelFormatter={(label) => `Tanggal ${label}`}
                  contentStyle={{
                    borderRadius: "12px",
                    borderColor: "#e2e8f0",
                    fontSize: "11px",
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="incomeIdr"
                  name="incomeIdr"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: "#10b981" }}
                  activeDot={{ r: 5 }}
                />
                <Line
                  type="monotone"
                  dataKey="expenseIdr"
                  name="expenseIdr"
                  stroke="#f43f5e"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: "#f43f5e" }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Category Breakdown */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setViewKind("EXPENSE");
              setExpandedCat(null);
            }}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              viewKind === "EXPENSE"
                ? "bg-rose-600 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            Pengeluaran per Kategori
          </button>
          <button
            type="button"
            onClick={() => {
              setViewKind("INCOME");
              setExpandedCat(null);
            }}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              viewKind === "INCOME"
                ? "bg-emerald-600 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            Pemasukan per Kategori
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {loading ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Memuat laporan...
            </p>
          ) : buckets.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Belum ada transaksi{" "}
              {viewKind === "EXPENSE" ? "pengeluaran" : "pemasukan"} pada
              periode ini.
            </p>
          ) : (
            buckets.map((b) => {
              const isOpen = expandedCat === b.category;
              return (
                <div
                  key={b.category}
                  className="overflow-hidden rounded-2xl border border-slate-100 bg-slate-50"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCat(isOpen ? null : b.category)
                    }
                    className="w-full p-3 text-left"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5">
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                        )}
                        <span className="font-bold text-slate-800">
                          {b.category}
                        </span>
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">
                          {b.count}x
                        </span>
                      </div>
                      <div className="text-right">
                        <span
                          className={`font-mono font-bold text-slate-900 ${blurCls}`}
                        >
                          {formatIdr(b.amountIdr)}
                        </span>
                        <span className="ml-1.5 font-mono text-[10px] text-slate-500">
                          ({b.pct}%)
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full ${
                          viewKind === "EXPENSE"
                            ? "bg-rose-500"
                            : "bg-emerald-500"
                        }`}
                        style={{ width: `${Math.min(b.pct, 100)}%` }}
                      />
                    </div>
                    {viewKind === "EXPENSE" && b.budgetIdr && b.budgetIdr > 0 && (
                      <div className="mt-1.5 flex items-center justify-between text-[10px]">
                        <span className="text-slate-500">
                          Budget: {formatIdr(b.budgetIdr, true)}
                        </span>
                        <span
                          className={`font-semibold ${
                            b.amountIdr > b.budgetIdr
                              ? "text-rose-600"
                              : b.amountIdr >= b.budgetIdr * 0.8
                                ? "text-amber-600"
                                : "text-emerald-600"
                          }`}
                        >
                          {Math.round((b.amountIdr / b.budgetIdr) * 100)}%
                          terpakai
                          {b.amountIdr > b.budgetIdr ? " (Melebihi!)" : ""}
                        </span>
                      </div>
                    )}
                  </button>

                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-200/70 bg-white px-3 py-2.5">
                      {(() => {
                        const dateGroups = new Map<
                          string,
                          {
                            dateKey: string;
                            subtotalIdr: number;
                            items: typeof b.transactions;
                          }
                        >();
                        for (const tx of b.transactions) {
                          const key = getLocalDateKey(tx.occurredAt);
                          const grp = dateGroups.get(key) ?? {
                            dateKey: key,
                            subtotalIdr: 0,
                            items: [],
                          };
                          grp.subtotalIdr += tx.amountIdr;
                          grp.items.push(tx);
                          dateGroups.set(key, grp);
                        }
                        return Array.from(dateGroups.values()).map((grp) => (
                          <div key={grp.dateKey} className="space-y-1.5">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-1 text-[10px]">
                              <span className="font-bold text-slate-600">
                                {formatDateSectionLabel(grp.dateKey)}
                              </span>
                              <span
                                className={`font-mono font-bold ${
                                  viewKind === "EXPENSE"
                                    ? "text-rose-600"
                                    : "text-emerald-600"
                                } ${blurCls}`}
                              >
                                {viewKind === "EXPENSE" ? "-" : "+"}
                                {formatIdr(grp.subtotalIdr)}
                              </span>
                            </div>
                            {grp.items.map((tx) => (
                              <div
                                key={tx.id}
                                className="flex items-center justify-between text-[11px]"
                              >
                                <div className="min-w-0 pr-2">
                                  <p className="truncate font-medium text-slate-700">
                                    {tx.accountName}
                                    {tx.note ? ` · ${tx.note}` : ""}
                                  </p>
                                  <p className="text-[10px] text-slate-400">
                                    {formatDateTime(tx.occurredAt)}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 font-mono font-semibold ${
                                    viewKind === "EXPENSE"
                                      ? "text-rose-600"
                                      : "text-emerald-600"
                                  } ${blurCls}`}
                                >
                                  {viewKind === "EXPENSE" ? "-" : "+"}
                                  {formatIdr(tx.amountIdr)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
