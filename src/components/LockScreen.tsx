"use client";

import { useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";

interface LockScreenProps {
  onUnlock: (rememberDevice: boolean) => void;
}

export function LockScreen({ onUnlock }: LockScreenProps) {
  const [pin, setPin] = useState("");
  const [rememberDevice, setRememberDevice] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!pin) return;
    setChecking(true);
    setError("");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      if (res.ok) {
        onUnlock(rememberDevice);
      } else {
        setError("PIN salah. Coba lagi.");
        setPin("");
      }
    } catch {
      setError("Gagal verifikasi (offline?).");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-100 px-6 text-slate-900">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
          <Lock className="h-7 w-7" />
        </div>
        <h1 className="text-center text-lg font-semibold text-slate-900">
          BTC Treasury Vault
        </h1>
        <p className="mt-1 text-center text-xs text-slate-500">
          Masukkan PIN untuk membuka akses Currency Board
        </p>

        <form onSubmit={handleVerify} className="mt-6 space-y-4">
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••••"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-center text-2xl tracking-[0.4em] text-slate-900 outline-none focus:border-indigo-500"
          />

          <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={rememberDevice}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
            <span>Ingat perangkat ini (tanpa PIN berikutnya)</span>
          </label>

          {error && (
            <p className="text-center text-xs font-medium text-rose-600">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={checking || !pin}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {checking ? "Memverifikasi..." : "Buka Vault"}
          </button>
        </form>
      </div>
    </div>
  );
}
