"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { safeJson } from "@/lib/api";
import Swal from "@/lib/sweetalert";
import { MessageCircle, RotateCw, Save, ShieldCheck } from "lucide-react";

type Usage = {
  dailyLimit: number;
  sent: number;
  failed: number;
  blocked: number;
  remaining: number;
  botConnected?: boolean;
};

type OtpLog = {
  id: number;
  phone: string;
  email: string | null;
  channel: string | null;
  status: string | null;
  detail: string | null;
  createdAt: string | number;
};

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  sent: { label: "Terkirim", cls: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" },
  failed: { label: "Gagal", cls: "bg-rose-500/10 text-rose-600 border-rose-500/20" },
  blocked: { label: "Ditolak", cls: "bg-amber-500/10 text-amber-600 border-amber-500/20" },
};

const CHANNEL_LABEL: Record<string, string> = {
  bot: "Bot WA",
  kmsp: "Provider XL",
};

function fmtTime(value: string | number) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "-";
  try {
    return new Date(n).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "-";
  }
}

export function WaOtpPanel() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [logs, setLogs] = useState<OtpLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [limitInput, setLimitInput] = useState("");
  const [savingLimit, setSavingLimit] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [usageRes, logsRes] = await Promise.all([
        fetch("/api/admin/wa-otp/usage", { credentials: "include" }),
        fetch("/api/admin/wa-otp/logs", { credentials: "include" }),
      ]);
      const usageData = await safeJson(usageRes);
      const logsData = await safeJson(logsRes);

      if (usageRes.ok && usageData?.status) {
        const next: Usage = {
          dailyLimit: Number(usageData.dailyLimit) || 0,
          sent: Number(usageData.sent) || 0,
          failed: Number(usageData.failed) || 0,
          blocked: Number(usageData.blocked) || 0,
          remaining: Number(usageData.remaining) || 0,
          botConnected: Boolean(usageData.botConnected),
        };
        setUsage(next);
        setLimitInput((prev) => (prev ? prev : String(next.dailyLimit)));
      } else {
        setUsage(null);
        setLoadError(usageData?.message || "Gagal memuat pemakaian kode OTP.");
      }

      setLogs(logsRes.ok && Array.isArray(logsData?.data) ? logsData.data : []);
    } catch (e: any) {
      setUsage(null);
      setLogs([]);
      setLoadError(e?.message || "Gagal memuat data OTP WhatsApp.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveLimit = async () => {
    const limit = parseInt(limitInput, 10);
    if (!Number.isFinite(limit) || limit < 1 || limit > 500) {
      Swal.fire({ title: "Batas tidak valid", text: "Batas harian harus berupa angka antara 1 sampai 500." });
      return;
    }

    const confirm = await Swal.fire({
      title: "Ubah batas harian?",
      text: `Mulai sekarang maksimal ${limit} kode OTP WhatsApp per hari (sebelumnya ${usage?.dailyLimit ?? "-"}).`,
      showCancelButton: true,
      confirmButtonText: "Ya, Simpan",
      cancelButtonText: "Batal",
    });
    if (!confirm.isConfirmed) return;

    setSavingLimit(true);
    try {
      const res = await fetch("/api/admin/wa-otp/settings", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyLimit: limit }),
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ title: "Tersimpan", text: data.message || "Batas harian diperbarui." });
        load();
      } else {
        Swal.fire({ title: "Gagal", text: data?.message || "Gagal menyimpan batas harian." });
      }
    } catch (e: any) {
      Swal.fire({ title: "Error", text: e?.message || "Terjadi kesalahan jaringan." });
    } finally {
      setSavingLimit(false);
    }
  };

  const used = usage ? usage.sent + usage.failed : 0;

  return (
    <Card glass hoverable={false} className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-hairline">
        <div>
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-primary" />
            OTP WhatsApp
          </h3>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Kode verifikasi nomor yang dikirim bot WhatsApp hari ini (WIB). Kalau batas habis, pembeli tidak bisa menautkan nomor sendiri.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {usage && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                usage.botConnected
                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                  : "bg-rose-500/10 text-rose-600 border-rose-500/20"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${usage.botConnected ? "bg-emerald-500" : "bg-rose-500"}`} />
              {usage.botConnected ? "Bot terhubung" : "Bot tidak terhubung"}
            </span>
          )}
          <Button size="sm" variant="outline" onClick={load} disabled={loading} className="gap-1.5 text-xs">
            <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Segarkan
          </Button>
        </div>
      </div>

      {loadError && (
        <div className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">{loadError}</div>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-hairline bg-canvas px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Pemakaian hari ini</p>
          <p className="text-lg font-extrabold text-ink mt-1">
            {usage ? `${used} dari ${usage.dailyLimit} kode` : loading ? "..." : "-"}
          </p>
          <p className="text-[11px] text-ink-muted mt-0.5">
            {usage ? `${usage.remaining} kode sisa hari ini` : "Belum ada data"}
          </p>
        </div>
        <div className="rounded-xl border border-hairline bg-canvas px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Kegagalan</p>
          <p className="text-lg font-extrabold text-ink mt-1">{usage ? `${usage.failed} gagal` : "-"}</p>
          <p className="text-[11px] text-ink-muted mt-0.5">{usage ? `${usage.blocked} ditolak karena batas` : "Belum ada data"}</p>
        </div>
        <div className="rounded-xl border border-hairline bg-canvas px-4 py-3 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Batas harian</p>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={500}
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              className="w-20 h-8 rounded-lg border border-hairline bg-canvas px-2.5 text-xs font-semibold text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <Button size="sm" onClick={saveLimit} disabled={savingLimit} className="text-xs h-8 gap-1.5">
              <Save className="w-3.5 h-3.5" />
              Simpan
            </Button>
          </div>
          <p className="text-[11px] text-ink-muted">1 sampai 500 kode per hari.</p>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          50 kejadian terakhir
        </p>

        {loading && logs.length === 0 ? (
          <div className="py-8 text-center text-xs text-ink-muted">
            <RotateCw className="w-4 h-4 animate-spin mx-auto mb-1.5 text-primary" />
            Memuat riwayat OTP...
          </div>
        ) : logs.length === 0 ? (
          <div className="py-8 text-center text-xs text-ink-muted border border-dashed border-hairline rounded-xl">
            Belum ada kejadian OTP WhatsApp yang tercatat.
          </div>
        ) : (
          <div className="rounded-xl border border-hairline overflow-hidden">
            <div className="hidden md:grid grid-cols-[112px_116px_96px_90px_1fr] gap-2 px-3 py-2 bg-parchment text-[10px] font-bold uppercase tracking-wide text-ink-muted">
              <span>Waktu</span>
              <span>Nomor</span>
              <span>Saluran</span>
              <span>Status</span>
              <span>Keterangan</span>
            </div>
            <div className="divide-y divide-hairline max-h-80 overflow-y-auto">
              {logs.map((row) => {
                const st = STATUS_STYLE[String(row.status || "")] || {
                  label: row.status || "-",
                  cls: "bg-slate-500/10 text-slate-600 border-slate-500/20",
                };
                return (
                  <div
                    key={row.id}
                    className="grid md:grid-cols-[112px_116px_96px_90px_1fr] gap-1 md:gap-2 px-3 py-2 text-[11px] text-ink hover:bg-parchment/60"
                  >
                    <span className="text-ink-muted whitespace-nowrap">{fmtTime(row.createdAt)}</span>
                    <span className="font-semibold whitespace-nowrap">{row.phone || "-"}</span>
                    <span className="text-ink-muted whitespace-nowrap">{CHANNEL_LABEL[String(row.channel || "")] || row.channel || "-"}</span>
                    <span>
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}`}>{st.label}</span>
                    </span>
                    <span className="text-ink-muted break-words">{row.detail || "-"}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export default WaOtpPanel;
