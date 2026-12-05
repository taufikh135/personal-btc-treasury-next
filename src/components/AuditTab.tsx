"use client";

import { useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import { formatIdr, formatUsd } from "@/lib/format";
import { Camera, LineChart as LineChartIcon } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface AuditTabProps {
  data: TreasuryOverview;
  privacyBlur: boolean;
  onRefresh: () => Promise<void>;
}

export function AuditTab({ data, privacyBlur, onRefresh }: AuditTabProps) {
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const [savingSnap, setSavingSnap] = useState(false);
  const [msg, setMsg] = useState("");

  async function handleTakeSnapshot() {
    setSavingSnap(true);
    setMsg("");
    try {
      const res = await fetch("/api/snapshots", { method: "POST" });
      if (!res.ok) throw new Error("Gagal mengambil daily snapshot");
      setMsg("Daily Snapshot Net Equity berhasil disimpan.");
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSavingSnap(false);
    }
  }

  const snaps = data.snapshots;
  const isNegative = data.netEquity.idr < 0;
  const chartColor = isNegative ? "#e11d48" : "#059669";
  const latestTextCls = isNegative ? "text-rose-600" : "text-emerald-600";

  return (
    <div className="space-y-4 pb-4">
      {/* Daily Snapshot & Net Equity Growth */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LineChartIcon className="h-4 w-4 text-emerald-600" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Net Equity Growth
            </h2>
          </div>
          <button
            type="button"
            onClick={handleTakeSnapshot}
            disabled={savingSnap}
            className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Camera className="h-3.5 w-3.5" />
            {savingSnap ? "Menyimpan..." : "Snapshot Hari Ini"}
          </button>
        </div>

        {msg && (
          <p className="mt-2 text-xs font-medium text-emerald-600">{msg}</p>
        )}

        <div className="mt-3 rounded-2xl bg-slate-50 p-3">
          {snaps.length >= 2 ? (
            <div className={`h-44 w-full ${blurCls}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={snaps.map((s) => ({
                    date: s.snapshotDate.slice(5),
                    netEquityIdr: s.netEquityIdr,
                  }))}
                  margin={{ top: 6, right: 6, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 10, fill: "#64748b" }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={[
                      (dataMin: number) => Math.min(0, dataMin),
                      (dataMax: number) => Math.max(0, dataMax),
                    ]}
                    tick={{ fontSize: 10, fill: "#64748b" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      Math.abs(Number(v)) >= 1_000_000
                        ? `${(Number(v) / 1_000_000).toFixed(1)}jt`
                        : `${Math.round(Number(v) / 1000)}rb`
                    }
                  />
                  <ReferenceLine
                    y={0}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                  />
                  <Tooltip
                    formatter={(value) => [
                      formatIdr(Number(value ?? 0)),
                      "Net Equity",
                    ]}
                    contentStyle={{
                      borderRadius: "12px",
                      borderColor: "#e2e8f0",
                      fontSize: "11px",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="netEquityIdr"
                    stroke={chartColor}
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: chartColor }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-400">
              Butuh minimal 2 Daily Snapshot untuk menampilkan grafik Net Equity
              harian.
            </p>
          )}
          <div className="mt-2 flex justify-between text-[11px] text-slate-500">
            <span>{snaps.length} hari tercatat</span>
            <span
              className={`font-mono font-semibold ${latestTextCls} ${blurCls}`}
            >
              Terbaru: {formatIdr(data.netEquity.idr, true)}
            </span>
          </div>
        </div>
      </section>

      {/* Snapshot History List */}
      {snaps.length > 0 && (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Riwayat Daily Snapshot
          </h3>
          <div className="mt-3 space-y-2">
            {[...snaps]
              .reverse()
              .slice(0, 10)
              .map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-800">{s.snapshotDate}</p>
                    <p className={`text-[10px] text-slate-500 ${blurCls}`}>
                      BTC {Number(s.btcCollateral).toFixed(5)} · Utang{" "}
                      {formatUsd(Number(s.debtUsd))} · HF{" "}
                      {Number(s.healthFactor).toFixed(2)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`font-mono font-bold ${
                        s.netEquityIdr < 0 ? "text-rose-600" : "text-emerald-600"
                      } ${blurCls}`}
                    >
                      {formatIdr(s.netEquityIdr, true)}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Peg {Number(s.pegRatioPct).toFixed(1)}%
                    </p>
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}
    </div>
  );
}
