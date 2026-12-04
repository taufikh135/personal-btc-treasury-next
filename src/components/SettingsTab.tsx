"use client";

import { useState } from "react";
import type { TreasuryOverview } from "@/types/treasury";
import {
  Bell,
  Download,
  EyeOff,
  Fingerprint,
  KeyRound,
  Upload,
  Wallet,
} from "lucide-react";

interface SettingsTabProps {
  data: TreasuryOverview;
  onRefresh: () => Promise<void>;
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function SettingsTab({ data, onRefresh }: SettingsTabProps) {
  const [walletAddress, setWalletAddress] = useState(
    data.settings.walletAddress
  );
  const [hfThreshold, setHfThreshold] = useState(
    String(data.settings.hfAlertThreshold)
  );
  const [pegThreshold, setPegThreshold] = useState(
    String(data.settings.pegDeviationThresholdPct)
  );
  const [privacyDefault, setPrivacyDefault] = useState(
    data.settings.privacyModeDefault
  );
  const [newPin, setNewPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [pushStatus, setPushStatus] = useState("");
  const [bioStatus, setBioStatus] = useState("");
  const [backupStatus, setBackupStatus] = useState("");

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      const payload: Record<string, unknown> = {
        walletAddress: walletAddress.trim(),
        hfAlertThreshold: Number(hfThreshold),
        pegDeviationThresholdPct: Number(pegThreshold),
        privacyModeDefault: privacyDefault,
      };
      if (newPin.trim()) {
        payload.newPin = newPin.trim();
      }
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Gagal menyimpan pengaturan");
      setNewPin("");
      setMsg("Pengaturan berhasil disimpan.");
      await onRefresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemovePin() {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPin: null }),
    });
    setMsg("App PIN dinonaktifkan.");
    await onRefresh();
  }

  async function handleEnablePush() {
    setPushStatus("");
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setPushStatus("Browser tidak mendukung Web Push.");
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setPushStatus("Izin notifikasi ditolak.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidKey) {
        setPushStatus("VAPID public key belum dikonfigurasi.");
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      const res = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) throw new Error("Gagal mendaftarkan push");
      setPushStatus("Web Push aktif! Mengirim notifikasi uji...");
      await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
    } catch (err) {
      setPushStatus(
        err instanceof Error ? err.message : "Gagal mengaktifkan Push"
      );
    }
  }

  async function handleRegisterBiometric() {
    setBioStatus("");
    try {
      if (!window.PublicKeyCredential) {
        setBioStatus("Browser/perangkat tidak mendukung WebAuthn Biometrik.");
        return;
      }
      const challenge = new Uint8Array(32);
      const userId = new Uint8Array(16);
      window.crypto.getRandomValues(challenge);
      window.crypto.getRandomValues(userId);
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "Personal BTC Treasury" },
          user: {
            id: userId,
            name: "treasury-owner",
            displayName: "Treasury Owner",
          },
          pubKeyCredParams: [
            { alg: -7, type: "public-key" },
            { alg: -257, type: "public-key" },
          ],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required",
          },
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!cred) throw new Error("Pendaftaran biometrik dibatalkan.");
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webauthnCredentialId: cred.id }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan kredensial biometrik.");
      setBioStatus("Biometrik / Passkey berhasil diaktifkan!");
      await onRefresh();
    } catch (err) {
      setBioStatus(
        err instanceof Error ? err.message : "Gagal mendaftarkan biometrik."
      );
    }
  }

  async function handleRestoreBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupStatus("Memulihkan data...");
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? "Restore gagal");
      setBackupStatus("Backup berhasil dipulihkan!");
      await onRefresh();
    } catch (err) {
      setBackupStatus(
        err instanceof Error ? err.message : "Gagal restore backup"
      );
    } finally {
      e.target.value = "";
    }
  }

  return (
    <div className="space-y-4 pb-4">
      <form
        onSubmit={handleSaveSettings}
        className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-indigo-600" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Lending Hub & Thresholds
          </h2>
        </div>

        <div>
          <label className="text-[11px] font-medium text-slate-500">
            Public Wallet Address (Base Aave V3 - Read Only)
          </label>
          <input
            type="text"
            placeholder="0x..."
            value={walletAddress}
            onChange={(e) => setWalletAddress(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-medium text-slate-500">
              Batas Aman HF (&lt;)
            </label>
            <input
              type="number"
              step="0.1"
              value={hfThreshold}
              onChange={(e) => setHfThreshold(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500">
              Deviasi Peg Alert (%)
            </label>
            <input
              type="number"
              step="0.5"
              value={pegThreshold}
              onChange={(e) => setPegThreshold(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>
        </div>

        <div className="border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-indigo-600" />
            <h3 className="text-xs font-semibold text-slate-700">
              Keamanan & Privasi
            </h3>
          </div>

          <div className="mt-2.5">
            <label className="text-[11px] font-medium text-slate-500">
              {data.settings.hasPin
                ? "Ganti App PIN (kosongkan jika tetap)"
                : "Set App PIN (4-12 digit)"}
            </label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="••••••"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900"
            />
            {data.settings.hasPin && (
              <button
                type="button"
                onClick={handleRemovePin}
                className="mt-1.5 text-[11px] text-rose-600 underline"
              >
                Hapus App PIN
              </button>
            )}
          </div>

          <label className="mt-3 flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2.5 text-xs">
            <span className="flex items-center gap-2 text-slate-700">
              <EyeOff className="h-4 w-4 text-slate-400" />
              Privacy Blur Default saat buka app
            </span>
            <input
              type="checkbox"
              checked={privacyDefault}
              onChange={(e) => setPrivacyDefault(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
          </label>
        </div>

        {msg && <p className="text-xs font-medium text-emerald-600">{msg}</p>}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {saving ? "Menyimpan..." : "Simpan Pengaturan"}
        </button>
      </form>

      {/* Web Push Notifications */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-indigo-600" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Web Push Alerts
          </h2>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          Terima peringatan real-time saat Health Factor di bawah batas aman
          atau rasio peg menyimpang.
        </p>
        <button
          type="button"
          onClick={handleEnablePush}
          className="mt-3 w-full rounded-xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
        >
          Aktifkan & Test Web Push
        </button>
        {pushStatus && (
          <p className="mt-2 text-xs text-slate-600">{pushStatus}</p>
        )}
      </section>

      {/* Biometric Passkey */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Fingerprint className="h-4 w-4 text-indigo-600" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Biometrik / Passkey Lock
          </h2>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          {data.settings.hasBiometric
            ? "Biometrik sudah aktif untuk membuka kunci PIN lebih cepat."
            : "Daftarkan sidik jari / FaceID perangkat untuk membuka Vault."}
        </p>
        <button
          type="button"
          onClick={handleRegisterBiometric}
          className="mt-3 w-full rounded-xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
        >
          {data.settings.hasBiometric
            ? "Perbarui Biometrik / Passkey"
            : "Aktifkan Biometrik / Passkey"}
        </button>
        {bioStatus && (
          <p className="mt-2 text-xs text-slate-600">{bioStatus}</p>
        )}
      </section>

      {/* Backup & Restore JSON */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Backup &amp; Restore Database (JSON)
        </h2>
        <p className="mt-1 text-[11px] text-slate-500">
          Unduh seluruh buku kas, rekening, transaksi, utang/piutang, goals,
          dan tagihan sebagai arsip JSON.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href="/api/backup"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Backup JSON
          </a>
          <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            <Upload className="h-3.5 w-3.5" /> Restore JSON
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreBackup}
              className="hidden"
            />
          </label>
        </div>
        {backupStatus && (
          <p className="mt-2 text-xs font-medium text-indigo-700">
            {backupStatus}
          </p>
        )}
      </section>
    </div>
  );
}
