"use client";

import { useState } from "react";
import { Fingerprint, Lock, ShieldCheck } from "lucide-react";

interface LockScreenProps {
  hasBiometric: boolean;
  onUnlock: () => void;
}

export function LockScreen({ hasBiometric, onUnlock }: LockScreenProps) {
  const [pin, setPin] = useState("");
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
        onUnlock();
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

  async function handleBiometric() {
    setError("");
    try {
      if (!window.PublicKeyCredential) {
        setError("Biometric WebAuthn tidak didukung di browser ini.");
        return;
      }
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      await navigator.credentials.get({
        publicKey: {
          challenge,
          timeout: 60000,
          userVerification: "required",
        },
      });
      onUnlock();
    } catch {
      setError("Verifikasi biometrik dibatalkan atau gagal.");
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

        {hasBiometric && (
          <button
            type="button"
            onClick={handleBiometric}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          >
            <Fingerprint className="h-4 w-4 text-indigo-600" />
            Gunakan Biometrik / Passkey
          </button>
        )}
      </div>
    </div>
  );
}
