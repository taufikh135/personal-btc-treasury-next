"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import { formatIdr } from "@/lib/format";
import {
  getCachedDashboard,
  getPendingMutations,
  getPendingOfflineTxs,
  setCachedDashboard,
  type OfflineTxItem,
} from "@/lib/offline-db";
import { syncAllOfflineQueues } from "@/lib/offline-sync";
import { MonitorTab } from "./MonitorTab";
import { RiskTab } from "./RiskTab";
import { AuditTab } from "./AuditTab";
import { SettingsTab } from "./SettingsTab";
import { EntityLedgerView } from "./EntityLedgerView";
import { ObligationsTab } from "./ObligationsTab";
import { ReportsTab } from "./ReportsTab";
import { BookAccountTab } from "./BookAccountTab";
import { LockScreen } from "./LockScreen";
import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Briefcase,
  Check,
  ChevronDown,
  ClipboardCheck,
  Eye,
  EyeOff,
  HandCoins,
  Landmark,
  Layers,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  Trash2,
  User,
  UserCog,
  WifiOff,
  X,
} from "lucide-react";

type ParentTabId = "monitor" | "risk" | "audit" | "settings";
type ChildTabId = "ledger" | "obligations" | "reports" | "account";

const REMEMBER_DEVICE_KEY = "btc_treasury_remember_device";
const ACTIVE_ENTITY_KEY = "btc_treasury_active_entity_id";

function getStoredEntityId(): number | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(ACTIVE_ENTITY_KEY);
  const num = raw ? Number(raw) : NaN;
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function TreasuryApp() {
  const [data, setData] = useState<TreasuryOverview | null>(null);
  const [activeEntityId, setActiveEntityId] = useState<number>(1);
  const [showEntityModal, setShowEntityModal] = useState(false);
  const [newEntName, setNewEntName] = useState("");
  const [newEntKind, setNewEntKind] = useState<"BUSINESS" | "PERSONAL">(
    "BUSINESS"
  );
  const [newEntPeg, setNewEntPeg] = useState(false);
  const [newEntPocket, setNewEntPocket] = useState("");
  const [editingEntityId, setEditingEntityId] = useState<number | null>(null);
  const [editingEntityName, setEditingEntityName] = useState("");
  const [confirmArchiveEnt, setConfirmArchiveEnt] = useState<{
    id: number;
    name: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [parentTab, setParentTab] = useState<ParentTabId>("monitor");
  const [childTab, setChildTab] = useState<ChildTabId>("ledger");
  const [privacyBlur, setPrivacyBlur] = useState(false);
  const [locked, setLocked] = useState(false);
  const [pinCheckedOnce, setPinCheckedOnce] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingOffline, setPendingOffline] = useState<OfflineTxItem[]>([]);
  const [pendingMutationCount, setPendingMutationCount] = useState(0);

  const applyOptimistic = useCallback(
    (updater: (prev: TreasuryOverview) => TreasuryOverview) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        const activeId = next.activeEntity.id;
        const nextCash = next.accounts.reduce((s, a) => s + a.balanceIdr, 0);
        const nextGoals = next.goals
          .filter((g) => g.includeInNetWorth)
          .reduce((s, g) => s + g.currentAmountIdr, 0);
        const nextRec = next.obligations
          .filter((o) => o.direction === "RECEIVABLE" && o.status === "OPEN")
          .reduce((s, o) => s + o.remainingAmountIdr, 0);
        const nextPay = next.obligations
          .filter((o) => o.direction === "PAYABLE" && o.status === "OPEN")
          .reduce((s, o) => s + o.remainingAmountIdr, 0);
        const syncedNext: TreasuryOverview = {
          ...next,
          entities: next.entities.map((ent) =>
            ent.id === activeId
              ? {
                  ...ent,
                  cashIdr: nextCash,
                  totalGoalsIdr: nextGoals,
                  totalReceivableIdr: nextRec,
                  totalPayableIdr: nextPay,
                  netWorthIdr: nextCash + nextGoals + nextRec - nextPay,
                }
              : ent
          ),
        };
        void setCachedDashboard(syncedNext, activeId);
        return syncedNext;
      });
    },
    []
  );

  const loadPendingOffline = useCallback(async () => {
    try {
      const [items, muts] = await Promise.all([
        getPendingOfflineTxs(),
        getPendingMutations(),
      ]);
      setPendingOffline(items);
      setPendingMutationCount(items.length + muts.length);
    } catch {
      // Ignore SSR/IndexedDB unavailable
    }
  }, []);

  const fetchOverview = useCallback(
    async (forceRefresh = false, entityIdOverride?: number) => {
      const targetEntityId = entityIdOverride ?? activeEntityId;
      setRefreshing(true);

      const loadFromCache = async () => {
        const cached = await getCachedDashboard<TreasuryOverview>(targetEntityId);
        if (cached) {
          setData(cached.data);
          if (!pinCheckedOnce) {
            setPrivacyBlur(cached.data.settings.privacyModeDefault);
            setPinCheckedOnce(true);
          }
        }
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await loadFromCache();
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        const res = await fetch(
          `/api/treasury/overview?entityId=${targetEntityId}${forceRefresh ? "&refresh=1&notify=1" : ""}`,
          { cache: "no-store" }
        );
        if (!res.ok) throw new Error("Failed to fetch overview");
        const json = (await res.json()) as TreasuryOverview;
        setData(json);
        await setCachedDashboard(json, targetEntityId);
        if (!pinCheckedOnce) {
          setPrivacyBlur(json.settings.privacyModeDefault);
          const remembered =
            typeof window !== "undefined" &&
            window.localStorage.getItem(REMEMBER_DEVICE_KEY) === "1";
          if (json.settings.hasPin && !remembered) {
            setLocked(true);
          }
          setPinCheckedOnce(true);
        }
      } catch {
        await loadFromCache();
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeEntityId, pinCheckedOnce]
  );

  const syncOfflineQueue = useCallback(async () => {
    await loadPendingOffline();
    if (!navigator.onLine) return;
    try {
      const { syncedCount } = await syncAllOfflineQueues();
      await loadPendingOffline();
      if (syncedCount > 0) {
        await fetchOverview(false);
      }
    } catch {
      // Retry on next online event
    }
  }, [fetchOverview, loadPendingOffline]);

  const didInitRef = useRef(false);

  useEffect(() => {
    const initTimer = window.setTimeout(async () => {
      if (!didInitRef.current) {
        didInitRef.current = true;
        const storedId = getStoredEntityId();
        const targetId = storedId ?? 1;
        if (storedId && storedId !== 1) {
          setActiveEntityId(storedId);
        }
        const onlineNow =
          typeof navigator !== "undefined" ? navigator.onLine : true;
        setIsOnline(onlineNow);
        if (onlineNow) {
          await syncAllOfflineQueues().catch(() => {});
        }
        await loadPendingOffline();
        await fetchOverview(false, targetId);
      }
    }, 0);

    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [fetchOverview, loadPendingOffline, syncOfflineQueue]);

  async function handleSelectEntity(id: number) {
    setActiveEntityId(id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ACTIVE_ENTITY_KEY, String(id));
    }
    setShowEntityModal(false);
    setChildTab("ledger");
    await fetchOverview(false, id);
  }

  async function handleToggleEntityPeg(id: number, includeInPeg: boolean) {
    await fetch("/api/entities", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, includeInPeg }),
    });
    await fetchOverview(false);
  }

  async function handleRenameEntity(id: number) {
    if (!editingEntityName.trim()) return;
    await fetch("/api/entities", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, name: editingEntityName.trim() }),
    });
    setEditingEntityId(null);
    setEditingEntityName("");
    await fetchOverview(false);
  }

  async function handleArchiveEntity(id: number) {
    await fetch("/api/entities", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isActive: false }),
    });
    if (activeEntityId === id) {
      setActiveEntityId(1);
      await fetchOverview(false, 1);
    } else {
      await fetchOverview(false);
    }
  }

  async function handleCreateEntity(e: React.FormEvent) {
    e.preventDefault();
    if (!newEntName.trim()) return;
    const res = await fetch("/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newEntName.trim(),
        kind: newEntKind,
        includeInPeg: newEntPeg,
        initialPocketName: newEntPocket.trim() || undefined,
      }),
    });
    const json = await res.json();
    if (res.ok && json.id) {
      setNewEntName("");
      setNewEntPocket("");
      await handleSelectEntity(json.id);
    }
  }

  if (loading || !data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 text-slate-600">
        <Landmark className="h-10 w-10 animate-pulse text-indigo-600" />
        <p className="mt-3 text-xs font-medium text-slate-500">
          Memuat BTC Treasury...
        </p>
      </div>
    );
  }

  const isTreasury = data.activeEntity.kind === "TREASURY";
  const blurCls = privacyBlur ? "blur-sm select-none" : "";
  const treasuryEntity = data.entities.find((e) => e.kind === "TREASURY");

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-slate-50 text-slate-900 shadow-xl">
      {locked && (
        <LockScreen
          onUnlock={(rememberDevice) => {
            if (typeof window !== "undefined") {
              if (rememberDevice) {
                window.localStorage.setItem(REMEMBER_DEVICE_KEY, "1");
              } else {
                window.localStorage.removeItem(REMEMBER_DEVICE_KEY);
              }
            }
            setLocked(false);
          }}
        />
      )}

      {/* Parent / Child Switcher Modal */}
      {confirmArchiveEnt && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 px-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">
              Hapus / Arsipkan Buku Kas?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Buku kas{" "}
              <strong className="text-slate-900">
                {confirmArchiveEnt.name}
              </strong>{" "}
              akan disembunyikan dari daftar aktif. Riwayat transaksi tetap aman
              di database.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmArchiveEnt(null)}
                className="rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = confirmArchiveEnt.id;
                  setConfirmArchiveEnt(null);
                  await handleArchiveEntity(targetId);
                }}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {showEntityModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Parent &amp; Buku Kas Anak
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowEntityModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {data.entities.map((ent) => {
                const selected = ent.id === data.activeEntity.id;
                const isEditing = editingEntityId === ent.id;
                return (
                  <div
                    key={ent.id}
                    className={`flex items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                      selected
                        ? "border-indigo-500 bg-indigo-50/70"
                        : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={editingEntityName}
                          onChange={(e) => setEditingEntityName(e.target.value)}
                          className="w-full rounded-xl border border-indigo-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameEntity(ent.id)}
                          className="rounded-lg bg-indigo-600 p-1.5 text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEntityId(null)}
                          className="rounded-lg bg-slate-200 p-1.5 text-slate-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSelectEntity(ent.id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white ${
                              ent.kind === "TREASURY"
                                ? "bg-indigo-600"
                                : ent.kind === "BUSINESS"
                                  ? "bg-emerald-600"
                                  : "bg-sky-600"
                            }`}
                          >
                            {ent.kind === "TREASURY" ? (
                              <Landmark className="h-4 w-4" />
                            ) : ent.kind === "BUSINESS" ? (
                              <Briefcase className="h-4 w-4" />
                            ) : (
                              <User className="h-4 w-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {ent.name}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {ent.kind === "TREASURY"
                                ? "Parent: Monitor 1:1 & Aave"
                                : `${ent.kind === "BUSINESS" ? "Bisnis" : "Pribadi"} · ${ent.includeInPeg ? "Ikut 1:1 Peg" : "Non-Peg"}`}
                            </p>
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          {ent.kind !== "TREASURY" && (
                            <>
                              <span
                                className={`mr-1 font-mono text-xs font-bold text-slate-800 ${blurCls}`}
                              >
                                {formatIdr(ent.netWorthIdr, true)}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEntityId(ent.id);
                                  setEditingEntityName(ent.name);
                                }}
                                title="Edit Nama Buku Kas"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-indigo-600"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmArchiveEnt({
                                    id: ent.id,
                                    name: ent.name,
                                  })
                                }
                                title="Arsipkan / Hapus Buku Kas"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleCreateEntity}
              className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3"
            >
              <p className="flex items-center gap-1 text-xs font-semibold text-slate-700">
                <Plus className="h-3.5 w-3.5 text-indigo-600" /> Tambah Buku
                Kas Baru
              </p>
              <input
                type="text"
                required
                placeholder="Nama (mis. Toko Sembako / Tabungan)"
                value={newEntName}
                onChange={(e) => setNewEntName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newEntKind}
                  onChange={(e) => {
                    const k = e.target.value as "BUSINESS" | "PERSONAL";
                    setNewEntKind(k);
                    setNewEntPeg(k === "PERSONAL");
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="BUSINESS">Bisnis</option>
                  <option value="PERSONAL">Pribadi</option>
                </select>
                <input
                  type="text"
                  placeholder="Nama pocket awal"
                  value={newEntPocket}
                  onChange={(e) => setNewEntPocket(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-600">
                <input
                  type="checkbox"
                  checked={newEntPeg}
                  onChange={(e) => setNewEntPeg(e.target.checked)}
                  className="accent-indigo-600"
                />
                Ikut hitungan 1:1 Peg BTC Treasury
              </label>
              <button
                type="submit"
                className="w-full rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white"
              >
                Buat Buku Kas
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Top App Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-2">
          {!isTreasury && treasuryEntity && (
            <button
              type="button"
              onClick={() => handleSelectEntity(treasuryEntity.id)}
              title="Kembali ke BTC Treasury"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 active:scale-95"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowEntityModal(true)}
            className="flex items-center gap-2.5 rounded-xl pr-2 text-left active:scale-[0.98]"
          >
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm ${
                data.activeEntity.kind === "TREASURY"
                  ? "bg-indigo-600"
                  : data.activeEntity.kind === "BUSINESS"
                    ? "bg-emerald-600"
                    : "bg-sky-600"
              }`}
            >
              {data.activeEntity.kind === "TREASURY" ? (
                <Landmark className="h-5 w-5" />
              ) : data.activeEntity.kind === "BUSINESS" ? (
                <Briefcase className="h-5 w-5" />
              ) : (
                <User className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-1">
                <h1 className="max-w-[140px] truncate text-sm font-bold tracking-tight text-slate-900">
                  {data.activeEntity.name}
                </h1>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                <span>
                  {data.activeEntity.kind === "TREASURY"
                    ? "Parent Holding 1:1"
                    : data.activeEntity.kind === "BUSINESS"
                      ? "Buku Kas Bisnis"
                      : "Buku Kas Pribadi"}
                </span>
                {!isOnline && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.2 text-rose-700">
                    <WifiOff className="h-2.5 w-2.5" /> Offline
                  </span>
                )}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPrivacyBlur((v) => !v)}
            title="Privacy Blur Mode"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 active:scale-95"
          >
            {privacyBlur ? (
              <EyeOff className="h-4 w-4 text-indigo-600" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => fetchOverview(true)}
            disabled={refreshing}
            title="Refresh Market & Aave"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 active:scale-95"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin text-indigo-600" : ""}`}
            />
          </button>

          {data.settings.hasPin && (
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.localStorage.removeItem(REMEMBER_DEVICE_KEY);
                }
                setLocked(true);
              }}
              title="Kunci Aplikasi"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 active:scale-95"
            >
              <Lock className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Global Offline / Pending Sync Banner */}
      {(!isOnline || pendingMutationCount > 0) && (
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-4 py-2 text-[11px] font-medium text-amber-800">
          <span>
            {!isOnline
              ? `Mode Offline${pendingMutationCount > 0 ? ` · ${pendingMutationCount} perubahan antre sync` : " · perubahan disimpan lokal"}`
              : `${pendingMutationCount} perubahan offline siap disinkronkan`}
          </span>
          {isOnline && pendingMutationCount > 0 && (
            <button
              type="button"
              onClick={() => void syncOfflineQueue()}
              className="rounded-lg bg-amber-600 px-2.5 py-1 text-[10px] font-bold text-white active:scale-95"
            >
              Sync Sekarang
            </button>
          )}
        </div>
      )}

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto px-4 pt-4 pb-24">
        {isTreasury ? (
          <>
            {parentTab === "monitor" && (
              <MonitorTab
                data={data}
                privacyBlur={privacyBlur}
                onSelectEntity={handleSelectEntity}
                onToggleEntityPeg={handleToggleEntityPeg}
                onRefresh={() => fetchOverview(false)}
              />
            )}
            {parentTab === "risk" && (
              <RiskTab
                data={data}
                privacyBlur={privacyBlur}
                onGoSettings={() => setParentTab("settings")}
              />
            )}
            {parentTab === "audit" && (
              <AuditTab
                data={data}
                privacyBlur={privacyBlur}
                onRefresh={() => fetchOverview(false)}
              />
            )}
            {parentTab === "settings" && (
              <SettingsTab
                data={data}
                onRefresh={() => fetchOverview(true)}
              />
            )}
          </>
        ) : (
          <>
            {childTab === "ledger" && (
              <EntityLedgerView
                data={data}
                privacyBlur={privacyBlur}
                isOnline={isOnline}
                pendingOffline={pendingOffline}
                onRefresh={() => fetchOverview(false)}
                onSyncOffline={syncOfflineQueue}
                onOptimistic={applyOptimistic}
                onGoAccountTab={() => setChildTab("account")}
              />
            )}
            {childTab === "obligations" && (
              <ObligationsTab
                data={data}
                privacyBlur={privacyBlur}
                onRefresh={() => fetchOverview(false)}
                onSyncOffline={syncOfflineQueue}
                onOptimistic={applyOptimistic}
              />
            )}
            {childTab === "reports" && (
              <ReportsTab data={data} privacyBlur={privacyBlur} />
            )}
            {childTab === "account" && (
              <BookAccountTab
                data={data}
                privacyBlur={privacyBlur}
                onRefresh={() => fetchOverview(false)}
                onSyncOffline={syncOfflineQueue}
                onOptimistic={applyOptimistic}
                onArchiveBook={handleArchiveEntity}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      {isTreasury ? (
        <nav className="fixed bottom-0 left-1/2 z-30 grid w-full max-w-md -translate-x-1/2 grid-cols-4 border-t border-slate-200 bg-white/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md">
          {(
            [
              { id: "monitor", label: "Monitor", icon: Scale },
              { id: "risk", label: "Aave Risk", icon: Activity },
              { id: "audit", label: "Snapshot", icon: ClipboardCheck },
              { id: "settings", label: "Setting", icon: Settings },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = parentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setParentTab(item.id)}
                className={`flex flex-col items-center gap-1 rounded-xl py-1.5 text-[10px] font-medium transition ${
                  active
                    ? "text-indigo-600"
                    : "text-slate-400 hover:text-slate-700"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      ) : (
        <nav className="fixed bottom-0 left-1/2 z-30 grid w-full max-w-md -translate-x-1/2 grid-cols-4 border-t border-slate-200 bg-white/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md">
          {(
            [
              { id: "ledger", label: "Kas & Catat", icon: ArrowLeftRight },
              { id: "obligations", label: "Utang/Piutang", icon: HandCoins },
              { id: "reports", label: "Laporan", icon: BarChart3 },
              { id: "account", label: "Akun", icon: UserCog },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = childTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setChildTab(item.id)}
                className={`flex flex-col items-center gap-1 rounded-xl py-1.5 text-[10px] font-medium transition ${
                  active
                    ? "text-indigo-600"
                    : "text-slate-400 hover:text-slate-700"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
