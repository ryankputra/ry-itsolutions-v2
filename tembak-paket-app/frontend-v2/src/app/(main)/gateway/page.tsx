"use client";

import React, { useState, useEffect } from "react";
import { useApp } from "@/lib/store";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Swal from "@/lib/sweetalert";
import { safeJson } from "@/lib/api";
import jsQR from "jsqr";

interface GatewayKey {
  id: string;
  name: string;
  apiKey: string;
  status: "active" | "expired" | "suspended";
  pricePerMonth: number;
  createdAt: string;
  expiresAt: string;
  daysRemaining: number;
  isExpired: boolean;
  autoRenew: boolean;
  gopayPhone: string | null;
  merchantId: string | null;
  outletName: string | null;
  isGopayConnected: boolean;
  qrisTemplate: string;
  webhookUrl: string;
  totalRequests: number;
  lastUsedAt: string | null;
}

export default function GatewayDeveloperPage() {
  const { user } = useApp();
  const router = useRouter();

  const [keys, setKeys] = useState<GatewayKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [userBalance, setUserBalance] = useState<number>(0);
  // Harga resmi dari server (GET /api/gateway/keys); fallback hanya untuk pengunjung yang belum login
  const [prices, setPrices] = useState({ activation: 35000, subscription: 10000 });
  const rp = (n: number) => Number(n || 0).toLocaleString("id-ID");
  const [activeTab, setActiveTab] = useState<"keys" | "docs" | "tester">(() => {
    if (typeof window !== "undefined" && window.location.hash) {
      const hash = window.location.hash.replace("#", "");
      if (hash === "keys" || hash === "docs" || hash === "tester") return hash;
    }
    return user ? "keys" : "docs";
  });
  const [docLang, setDocLang] = useState<"php" | "nodejs" | "curl" | "python">("php");
  const [showRealKeyInDocs, setShowRealKeyInDocs] = useState(false);
  const [isExtractingQr, setIsExtractingQr] = useState(false);
  const [copiedPostmanCurl, setCopiedPostmanCurl] = useState(false);

  useEffect(() => {
    if (user?.balance !== undefined) {
      setUserBalance(Number(user.balance));
    }
  }, [user]);

  const displayBalance = user?.balance !== undefined ? Number(user.balance) : (userBalance || 0);

  // Handler: Ekstraksi String QRIS Statis dari Upload Foto Gambar (PNG/JPG/WEBP)
  const handleExtractQrisFromImage = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: "create" | "config"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value agar file yang sama bisa dipilih ulang jika perlu
    e.target.value = "";

    setIsExtractingQr(true);
    const reader = new FileReader();

    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            Swal.fire("Error", "Gagal memproses gambar pada canvas browser.", "error");
            setIsExtractingQr(false);
            return;
          }

          canvas.width = img.width;
          canvas.height = img.height;
          ctx.drawImage(img, 0, 0, img.width, img.height);

          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "dontInvert",
          });

          if (code && code.data) {
            const rawQr = code.data.trim();
            if (rawQr.startsWith("000201")) {
              // Deteksi nama merchant dari tag 59 jika tersedia (format: 59XXName)
              let detectedMerchant = "";
              const match59 = rawQr.match(/59(\d{2})([A-Za-z0-9\s.,&'-]+)/);
              if (match59) {
                const len = parseInt(match59[1], 10);
                detectedMerchant = match59[2].substring(0, len);
              }

              if (target === "create") {
                setCreateQris(rawQr);
              } else {
                setConfigQris(rawQr);
              }

              Swal.fire({
                icon: "success",
                title: "QRIS Berhasil Diekstrak!",
                html: `
                  <p class="text-xs text-slate-600 dark:text-slate-300 mb-2">Kode string QRIS toko Anda berhasil dibaca otomatis:</p>
                  <p class="text-sm font-bold text-emerald-600 dark:text-emerald-400">${detectedMerchant ? `Merchant: ${detectedMerchant}` : "Format QRIS EMVCo Standar Valid"}</p>
                `,
                confirmButtonColor: "#0066cc",
              });
            } else {
              Swal.fire({
                icon: "warning",
                title: "Bukan Format QRIS Standar",
                text: "QR Code berhasil dibaca, namun bukan format QRIS Nasional (harus berawalan '000201'). Pastikan yang diunggah adalah QRIS pembayaran.",
              });
            }
          } else {
            Swal.fire({
              icon: "error",
              title: "QR Code Tidak Terdeteksi",
              text: "Pastikan foto atau screenshot QR code toko Anda jelas, terang, fokus, dan tidak terpotong.",
            });
          }
        } catch (err: any) {
          Swal.fire("Error", "Gagal membaca QR code: " + err.message, "error");
        } finally {
          setIsExtractingQr(false);
        }
      };

      img.src = event.target?.result as string;
    };

    reader.readAsDataURL(file);
  };

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createQris, setCreateQris] = useState("");
  const [createWebhook, setCreateWebhook] = useState("");
  const [createAutoRenew, setCreateAutoRenew] = useState(true);
  const [creating, setCreating] = useState(false);

  // OTP GoBiz Pairing Modal
  const [selectedKeyForOtp, setSelectedKeyForOtp] = useState<GatewayKey | null>(null);
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);

  // Settings Modal
  const [selectedKeyForConfig, setSelectedKeyForConfig] = useState<GatewayKey | null>(null);
  const [configName, setConfigName] = useState("");
  const [configQris, setConfigQris] = useState("");
  const [configWebhook, setConfigWebhook] = useState("");
  const [configAutoRenew, setConfigAutoRenew] = useState(true);
  const [configSaving, setConfigSaving] = useState(false);

  // Key Visibility and Copy
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sandbox Tester
  const [testKey, setTestKey] = useState("");
  const [testAmount, setTestAmount] = useState("1000");
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  const fetchKeys = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await fetch("/api/gateway/keys", { credentials: "include" });
      const d = await safeJson(res);
      if (d?.status && Array.isArray(d.data)) {
        setKeys(d.data);
        setUserBalance(d.userBalance || 0);
        setPrices({
          activation: Number(d.activationPrice) || 35000,
          subscription: Number(d.subscriptionPrice) || 10000
        });
        if (d.data.length > 0 && !testKey) {
          setTestKey(d.data[0].apiKey);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchKeys();
  }, []);

  const handleCopyKey = (keyText: string, id: string) => {
    navigator.clipboard.writeText(keyText);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) {
      Swal.fire({ icon: "warning", title: "Nama Wajib Diisi", text: "Masukkan label nama aplikasi atau toko Anda." });
      return;
    }

    if (userBalance < prices.activation) {
      Swal.fire({
        icon: "error",
        title: "Saldo Kurang",
        text: `Saldo Anda saat ini Rp ${rp(userBalance)}. Dibutuhkan Rp ${rp(prices.activation)} untuk aktivasi perdana (termasuk masa aktif 30 hari). Silakan top up saldo terlebih dahulu.`,
        showCancelButton: true,
        confirmButtonText: "Top Up Saldo",
        cancelButtonText: "Batal"
      }).then((result) => {
        if (result.isConfirmed) router.push("/topup");
      });
      return;
    }

    const confirm = await Swal.fire({
      title: "Konfirmasi Pendaftaran API Key",
      text: `Saldo akun Anda akan dipotong Rp ${rp(prices.activation)} untuk biaya pendaftaran (sudah termasuk 30 hari pertama). Langganan bulan berikutnya Rp ${rp(prices.subscription)}/bln. Lanjutkan?`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Ya, Aktivasi Key",
      cancelButtonText: "Batal",
      confirmButtonColor: "#2563eb"
    });

    if (!confirm.isConfirmed) return;

    setCreating(true);
    try {
      const res = await fetch("/api/gateway/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: createName,
          qrisTemplate: createQris,
          webhookUrl: createWebhook,
          autoRenew: createAutoRenew
        })
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ icon: "success", title: "Berhasil!", text: data.message });
        setShowCreateModal(false);
        setCreateName("");
        setCreateQris("");
        setCreateWebhook("");
        fetchKeys();
      } else {
        Swal.fire({ icon: "error", title: "Gagal", text: data?.message || "Terjadi kesalahan sistem." });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    } finally {
      setCreating(false);
    }
  };

  const handleRenewKey = async (key: GatewayKey) => {
    if (userBalance < prices.subscription) {
      Swal.fire({
        icon: "error",
        title: "Saldo Kurang",
        text: `Saldo Anda saat ini Rp ${rp(userBalance)}. Dibutuhkan Rp ${rp(prices.subscription)} untuk perpanjangan 30 hari.`,
        showCancelButton: true,
        confirmButtonText: "Top Up Saldo",
        cancelButtonText: "Batal"
      }).then((result) => {
        if (result.isConfirmed) router.push("/topup");
      });
      return;
    }

    const confirm = await Swal.fire({
      title: "Perpanjang Masa Aktif",
      text: `Perpanjang masa aktif '${key.name}' selama +30 hari seharga Rp ${rp(prices.subscription)}?`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Perpanjang (+30 Hari)",
      cancelButtonText: "Batal",
      confirmButtonColor: "#16a34a"
    });

    if (!confirm.isConfirmed) return;

    try {
      const res = await fetch(`/api/gateway/keys/${key.id}/renew`, {
        method: "POST",
        credentials: "include"
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ icon: "success", title: "Sukses!", text: data.message });
        fetchKeys();
      } else {
        Swal.fire({ icon: "error", title: "Gagal", text: data?.message || "Gagal memperpanjang." });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    }
  };

  const handleDeleteKey = async (key: GatewayKey) => {
    const confirm = await Swal.fire({
      title: "Hapus API Key?",
      text: `Aplikasi yang menggunakan API Key '${key.name}' tidak akan dapat memproses pembayaran lagi. Yakin ingin menghapus?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Ya, Hapus",
      cancelButtonText: "Batal",
      confirmButtonColor: "#ef4444"
    });

    if (!confirm.isConfirmed) return;

    try {
      const res = await fetch(`/api/gateway/keys/${key.id}`, {
        method: "DELETE",
        credentials: "include"
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ icon: "success", title: "Terhapus", text: data.message });
        fetchKeys();
      } else {
        Swal.fire({ icon: "error", title: "Gagal", text: data?.message || "Gagal menghapus." });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    }
  };

  const handleOpenOtpModal = (key: GatewayKey) => {
    setSelectedKeyForOtp(key);
    setOtpPhone(key.gopayPhone || user?.verifiedPhone || user?.phone || "");
    setOtpCode("");
    setOtpSent(false);
  };

  const handleRequestOtp = async () => {
    if (!selectedKeyForOtp) return;
    if (!otpPhone.trim() || otpPhone.replace(/\D/g, "").length < 9) {
      Swal.fire({ icon: "warning", title: "Nomor HP Tidak Valid", text: "Masukkan nomor HP GoBiz yang terdaftar (contoh: 08123456789)." });
      return;
    }

    setOtpLoading(true);
    try {
      const res = await fetch(`/api/gateway/keys/${selectedKeyForOtp.id}/otp-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ phone: otpPhone })
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        setOtpSent(true);
        Swal.fire({ icon: "info", title: "Kode OTP Terkirim", text: data.message });
      } else {
        Swal.fire({ icon: "error", title: "Gagal Kirim OTP", text: data?.message || "Gagal meminta OTP GoPay." });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!selectedKeyForOtp) return;
    if (!otpCode.trim() || otpCode.trim().length !== 4) {
      Swal.fire({ icon: "warning", title: "Kode OTP Salah", text: "Masukkan 4 digit kode OTP yang Anda terima via SMS." });
      return;
    }

    setOtpLoading(true);
    try {
      const res = await fetch(`/api/gateway/keys/${selectedKeyForOtp.id}/otp-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ otp: otpCode })
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ icon: "success", title: "GoBiz Terhubung!", text: data.message });
        setSelectedKeyForOtp(null);
        fetchKeys();
      } else {
        Swal.fire({ icon: "error", title: "Verifikasi Gagal", text: data?.message || "Kode OTP salah atau kedaluwarsa." });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleDisconnectGoBiz = async (key: GatewayKey) => {
    const confirm = await Swal.fire({
      title: "Putuskan Akun GoBiz?",
      text: `Apakah Anda yakin ingin memutuskan akun GoBiz (${key.outletName || key.gopayPhone}) dari API Key ini?`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Ya, Putuskan",
      cancelButtonText: "Batal",
      confirmButtonColor: "#ef4444"
    });

    if (!confirm.isConfirmed) return;

    try {
      const res = await fetch(`/api/gateway/keys/${key.id}/logout-gopay`, {
        method: "POST",
        credentials: "include"
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ icon: "success", title: "Terputus", text: data.message });
        fetchKeys();
      } else {
        Swal.fire({ icon: "error", title: "Gagal", text: data?.message });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    }
  };

  const handleOpenConfigModal = (key: GatewayKey) => {
    setSelectedKeyForConfig(key);
    setConfigName(key.name);
    setConfigQris(key.qrisTemplate || "");
    setConfigWebhook(key.webhookUrl || "");
    setConfigAutoRenew(key.autoRenew);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKeyForConfig) return;

    setConfigSaving(true);
    try {
      const res = await fetch(`/api/gateway/keys/${selectedKeyForConfig.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: configName,
          qrisTemplate: configQris,
          webhookUrl: configWebhook,
          autoRenew: configAutoRenew
        })
      });
      const data = await safeJson(res);
      if (res.ok && data?.status) {
        Swal.fire({ icon: "success", title: "Tersimpan", text: data.message });
        setSelectedKeyForConfig(null);
        fetchKeys();
      } else {
        Swal.fire({ icon: "error", title: "Gagal", text: data?.message });
      }
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleShowLogs = async (key: GatewayKey) => {
    const esc = (v: any) => String(v ?? "-").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c] as string);
    Swal.fire({ title: "Memuat log...", didOpen: () => Swal.showLoading() });
    try {
      const res = await fetch(`/api/gateway/keys/${key.id}/logs`, { credentials: "include" });
      const d = await safeJson(res);
      if (!res.ok || !d?.status) {
        Swal.fire({ icon: "error", title: "Gagal Memuat Log", text: d?.message || "Coba lagi sebentar." });
        return;
      }
      const rows: any[] = Array.isArray(d.data) ? d.data : [];
      if (rows.length === 0) {
        Swal.fire({
          icon: "info",
          title: "Belum Ada Request Masuk",
          text: "Log akan terisi begitu aplikasi Anda memanggil /create-qris atau /check-payment memakai key ini. Kalau masih kosong padahal sudah memanggil, cek kembali header x-api-key."
        });
        return;
      }
      const html = `
        <div style="text-align:left;max-height:320px;overflow:auto;font-size:12px">
          ${rows.map((r) => `
            <div style="padding:6px 0;border-bottom:1px solid #e2e8f0">
              <div style="font-family:monospace;font-weight:700">${esc(r.endpoint)} · ${esc(r.status)}</div>
              <div style="color:#475569">Nominal Rp ${esc(r.amount ? Number(r.amount).toLocaleString("id-ID") : "-")} · ${esc(r.ip)}</div>
              <div style="color:#64748b;font-size:11px">${esc(r.createdAt ? new Date(r.createdAt).toLocaleString("id-ID") : "-")}</div>
            </div>
          `).join("")}
        </div>`;
      Swal.fire({ title: "Log Pemakaian (50 Terakhir)", html, width: 560, confirmButtonText: "Tutup" });
    } catch (e: any) {
      Swal.fire({ icon: "error", title: "Error", text: e.message });
    }
  };

  const handleRunSandboxTest = async () => {
    if (!testKey) {
      Swal.fire({ icon: "warning", title: "Pilih API Key", text: "Pilih API Key yang akan digunakan untuk pengujian." });
      return;
    }

    setTestLoading(true);
    setTestResult(null);
    try {
      const res = await fetch("/create-qris", {
        method: "POST",
        headers: {
          "x-api-key": testKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          amount: parseInt(testAmount, 10) || 1000
        })
      });
      const data = await safeJson(res);
      setTestResult(data);
    } catch (e: any) {
      setTestResult({ success: false, error: e.message });
    } finally {
      setTestLoading(false);
    }
  };

  const docApiKey = showRealKeyInDocs && keys[0]?.apiKey ? keys[0].apiKey : "ry_live_your_api_key_here";

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6 pb-28">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-blue-400/40 p-6 sm:p-8 text-white shadow-xl min-h-[220px]">
        {/* Real Commercial Photography Background - Bright & Clear */}
        <img
          src="/banners/banner_gopay.jpg"
          alt="GoPay Merchant Banner"
          className="absolute inset-0 w-full h-full object-cover object-[65%_center] sm:object-[60%_35%] transition-transform duration-700"
        />
        {/* Soft edge gradient to keep left text 100% readable while keeping the photo fully visible */}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 sm:via-slate-950/55 to-transparent" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-300 text-xs font-bold uppercase tracking-wider">
              <span>Payment Gateway GoPay &amp; QRIS Unofficial (SaaS)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center flex-wrap gap-2">
              <span>GoPay &amp; QRIS Merchant Hub</span>
              <span className="px-2 py-0.5 rounded-lg bg-amber-400/20 border border-amber-400/30 text-amber-300 text-xs font-black uppercase tracking-wider">Unofficial</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Terima pembayaran QRIS otomatis di website, bot, atau aplikasi toko Anda sendiri. Uang langsung masuk ke rekening GoPay Anda tanpa perantara.
            </p>
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs flex items-center gap-2">
              <svg className="w-4 h-4 text-amber-500 shrink-0 inline mr-1" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"/></svg>
              <span><strong>Catatan Unofficial:</strong> Layanan ini adalah integrasi payment gateway mandiri berbasis akun GoBiz merchant, tidak terafiliasi resmi dengan PT GoTo Gojek Tokopedia Tbk.</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-300 font-medium">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                Auto Check Mutasi 24 Jam
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                Webhook Notifikasi Instan
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                Daftar Rp {rp(prices.activation)} (30 hari pertama) · Langganan Rp {rp(prices.subscription)} / Bln
              </span>
            </div>
          </div>

          {user ? (
            <div className="bg-slate-950/60 backdrop-blur-md border border-white/20 p-4 sm:p-5 rounded-2xl flex flex-col items-center justify-center shrink-0 min-w-[190px] text-center shadow-xl">
              <span className="text-[11px] uppercase tracking-wider text-slate-300 font-bold">Saldo Akun Anda</span>
              <span className="text-xl sm:text-2xl font-black text-amber-300 my-1">
                Rp {displayBalance.toLocaleString("id-ID")}
              </span>
              <button
                onClick={() => router.push("/topup")}
                className="mt-2 w-full py-1.5 px-3 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-bold text-xs rounded-xl shadow-md transition-transform hover:scale-105"
              >
                + Isi Saldo
              </button>
            </div>
          ) : (
            <div className="bg-slate-950/60 backdrop-blur-md border border-white/20 p-4 sm:p-5 rounded-2xl flex flex-col items-center justify-center shrink-0 min-w-[190px] text-center shadow-xl">
              <span className="text-[11px] uppercase tracking-wider text-slate-300 font-bold">Akses Publik &amp; Integrasi</span>
              <span className="text-xs text-slate-400 my-1">Dokumentasi &amp; Tester Terbuka</span>
              <Link
                href="/login"
                className="mt-2 w-full py-2 px-3 bg-primary hover:bg-primary-hover text-white font-bold text-xs rounded-xl shadow-md text-center transition-transform hover:scale-105 block"
              >
                Masuk / Buat Key
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Tabs Navigation (Hanya tampil jika user sudah login) */}
      {user && (
        <div className="flex items-center gap-2 border-b border-hairline pb-2">
        <button
          onClick={() => setActiveTab("keys")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 ${
            activeTab === "keys"
              ? "bg-primary text-white shadow-sm"
              : "text-ink-muted hover:text-ink hover:bg-parchment"
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />
          </svg>
          <span>Daftar API Key ({keys.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("docs")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 ${
            activeTab === "docs"
              ? "bg-primary text-white shadow-sm"
              : "text-ink-muted hover:text-ink hover:bg-parchment"
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
          </svg>
          <span>Dokumentasi Integrasi</span>
        </button>

        <button
          onClick={() => setActiveTab("tester")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 ${
            activeTab === "tester"
              ? "bg-primary text-white shadow-sm"
              : "text-ink-muted hover:text-ink hover:bg-parchment"
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" />
          </svg>
          <span>API Sandbox / Tester</span>
        </button>
      </div>
      )}

      {/* TAB 1: KEYS MANAGEMENT (Hanya untuk pengguna login) */}
      {user && activeTab === "keys" && (
        <div className="space-y-4">
          {!user && (
            <div className="p-8 sm:p-10 rounded-3xl bg-canvas border border-hairline text-center space-y-4 shadow-sm animate-in fade-in">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-50 dark:bg-blue-900/30 text-primary flex items-center justify-center text-3xl shadow-xs">
                <svg className="w-4 h-4 text-amber-500 inline" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z"/></svg>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base sm:text-lg font-black text-ink">Mulai Kelola API Key Gateway GoPay &amp; QRIS</h3>
                <p className="text-xs text-ink-muted max-w-md mx-auto leading-relaxed">
                  Silakan masuk ke akun Ry-ITSolutions Anda untuk membuat API Key baru, menghubungkan GoBiz toko Anda, dan mengaktifkan webhook pembayaran otomatis.
                </p>
              </div>
              <div className="flex justify-center items-center gap-3 pt-2">
                <Link
                  href="/login"
                  className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-black text-xs shadow-md transition-transform hover:scale-105"
                >
                  Masuk / Login
                </Link>
                <Link
                  href="/register"
                  className="px-5 py-2.5 rounded-xl bg-parchment hover:bg-hairline text-ink font-bold text-xs border border-hairline transition-colors"
                >
                  Daftar Akun Baru
                </Link>
              </div>
            </div>
          )}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base sm:text-lg font-black text-ink">API Key Aktif Anda</h2>
              <p className="text-xs text-ink-muted">Setiap key memiliki masa aktif 30 hari dan dapat dihubungkan ke GoBiz Anda.</p>
            </div>
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-transform hover:scale-105 flex items-center gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              <span>Buat API Key Baru</span>
            </button>
          </div>

          {/* In-App Expiration Alert Banner */}
          {keys.some(k => k.status === 'active' && k.daysRemaining <= 3) && (
            <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-ink flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 flex items-center justify-center shrink-0 text-xl font-bold">
                  
                </div>
                <div>
                  <h3 className="font-black text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                    Pemberitahuan: Masa Aktif API Key Segera Berakhir!
                  </h3>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                    Ada API Key aktif yang tersisa &le; 3 hari lagi. Segera perpanjang agar transaksi QRIS otomatis di website Anda tidak terhenti.
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  const expiringKey = keys.find(k => k.status === 'active' && k.daysRemaining <= 3);
                  if (expiringKey) handleRenewKey(expiringKey);
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs shrink-0 shadow-xs transition-transform hover:scale-105"
              >
                Perpanjang Sekarang
              </button>
            </div>
          )}

          {loading ? (
            <div className="p-12 text-center bg-canvas border border-hairline rounded-3xl animate-pulse">
              <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
              <p className="text-xs text-ink-muted font-bold">Memuat daftar API Key...</p>
            </div>
          ) : keys.length === 0 ? (
            <div className="p-8 sm:p-12 text-center bg-canvas border border-dashed border-hairline rounded-3xl space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto shadow-inner">
                <svg className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />
                </svg>
              </div>
              <h3 className="font-black text-sm text-ink">Belum Ada API Key</h3>
              <p className="text-xs text-ink-muted max-w-md mx-auto">
                Anda belum memiliki API Key. Harga pendaftaran Rp {rp(prices.activation)} sudah termasuk 30 hari pertama, lalu langganan Rp {rp(prices.subscription)}/bln. Uang pembayaran QRIS dari pembeli Anda masuk langsung ke rekening GoPay merchant Anda sendiri.
              </p>
              <button
                onClick={() => setShowCreateModal(true)}
                className="mt-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-all"
              >
                + Buat API Key Pertama Sekarang
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {keys.map((k) => {
                const isRevealed = revealedKeys[k.id] || false;
                const displayKey = isRevealed ? k.apiKey : k.apiKey.substring(0, 12) + "•".repeat(24);

                return (
                  <div
                    key={k.id}
                    className="p-5 rounded-3xl bg-canvas border border-hairline shadow-sm hover:border-primary/40 transition-all space-y-4"
                  >
                    {/* Top Row: Label & Status Badges */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/80 pb-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-black text-xs">
                          {k.name.substring(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <h3 className="font-black text-sm text-ink">{k.name}</h3>
                          <span className="text-[10px] text-ink-muted font-mono">ID: {k.id}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {k.status === "active" ? (
                          k.daysRemaining <= 3 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 text-[10px] font-black uppercase flex items-center gap-1 border border-amber-500/40 animate-pulse">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                              Sisa {k.daysRemaining} Hari Lagi (Segera Habis)
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 text-[10px] font-black uppercase flex items-center gap-1 border border-emerald-500/20">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                              Aktif ({k.daysRemaining} Hari Lagi)
                            </span>
                          )
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-red-500/10 text-red-600 text-[10px] font-black uppercase flex items-center gap-1 border border-red-500/20">
                            Kedaluwarsa
                          </span>
                        )}

                        {k.isGopayConnected ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 text-[10px] font-black flex items-center gap-1 border border-blue-500/20">
                            GoBiz: {k.outletName || k.gopayPhone}
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 text-[10px] font-black flex items-center gap-1 border border-amber-500/20">
                            GoBiz Belum Terhubung
                          </span>
                        )}

                        {k.qrisTemplate ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 text-[10px] font-black flex items-center gap-1 border border-emerald-500/20">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            QRIS Terpasang
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-500/10 text-slate-500 text-[10px] font-black flex items-center gap-1 border border-hairline">
                            QRIS Belum Diatur
                          </span>
                        )}
                      </div>
                    </div>

                    {k.status === "active" && !k.isGopayConnected && !k.qrisTemplate && (
                      <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/40 space-y-1">
                        <span className="font-black text-xs text-amber-800 dark:text-amber-200 block">
                          Key aktif, tapi belum bisa menerima pembayaran
                        </span>
                        <p className="text-[11px] text-ink-muted leading-relaxed">
                          Selesaikan dulu salah satu langkah ini: klik <b>Hubungkan GoBiz (OTP)</b> agar sistem bisa membaca mutasi GoPay Anda, atau <b>Upload Foto QRIS</b> statis toko Anda. Setelah itu baru tes di tab Sandbox.
                        </p>
                      </div>
                    )}

                    {/* Middle Row: API Key Copy Box */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-ink-muted">Token API Key (x-api-key):</label>
                      <div className="flex items-center gap-2 bg-parchment p-2 rounded-2xl border border-hairline font-mono text-xs">
                        <span className="flex-1 truncate select-all text-ink font-semibold px-2">
                          {displayKey}
                        </span>

                        <button
                          type="button"
                          onClick={() => setRevealedKeys({ ...revealedKeys, [k.id]: !isRevealed })}
                          className="px-2.5 py-1 rounded-lg bg-canvas text-ink-muted hover:text-ink text-[10px] font-bold border border-hairline transition-colors shrink-0"
                          title={isRevealed ? "Sembunyikan" : "Tampilkan"}
                        >
                          {isRevealed ? "Tutup" : "Lihat"}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyKey(k.apiKey, k.id)}
                          className="px-3 py-1 rounded-lg bg-primary hover:bg-primary-hover text-white text-[10px] font-bold transition-all shadow-xs shrink-0 flex items-center gap-1"
                        >
                          {copiedId === k.id ? (
                            <>
                              <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                              </svg>
                              <span>Tersalin!</span>
                            </>
                          ) : (
                            <>
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" />
                              </svg>
                              <span>Salin</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Bottom Row: Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <div className="flex items-center gap-2">
                        {k.isGopayConnected ? (
                          <button
                            type="button"
                            onClick={() => handleDisconnectGoBiz(k)}
                            className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 font-bold text-xs transition-colors border border-red-500/20"
                          >
                            Putuskan GoBiz
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenOtpModal(k)}
                            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition-colors shadow-xs flex items-center gap-1.5"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" />
                            </svg>
                            <span>Hubungkan GoBiz (OTP)</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleShowLogs(k)}
                          className="px-3 py-1.5 rounded-xl bg-parchment hover:bg-hairline text-ink font-bold text-xs transition-colors border border-hairline"
                          title="Lihat log request terakhir untuk key ini"
                        >
                          Log
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenConfigModal(k)}
                          className="px-3 py-1.5 rounded-xl bg-parchment hover:bg-hairline text-ink font-bold text-xs transition-colors border border-hairline flex items-center gap-1"
                        >
                          <svg className="w-3.5 h-3.5 text-ink-muted" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                          <span>Pengaturan QRIS &amp; Webhook</span>
                        </button>

                        <label
                          className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 dark:text-amber-300 font-bold text-xs transition-colors border border-amber-500/30 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          title="Upload foto QRIS toko untuk mengekstrak string otomatis"
                        >
                          <svg className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
                          </svg>
                          <span>Upload Foto QRIS</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isExtractingQr}
                            onChange={(e) => {
                              handleOpenConfigModal(k);
                              handleExtractQrisFromImage(e, "config");
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRenewKey(k)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors shadow-xs flex items-center gap-1"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
                          </svg>
                          <span>Perpanjang (+30 Hari - Rp {rp(prices.subscription)})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteKey(k)}
                          className="p-1.5 rounded-xl hover:bg-red-50 text-red-500 transition-colors"
                          title="Hapus API Key"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DOCUMENTATION (Tampil langsung untuk pengunjung tanpa login, atau saat tab docs dipilih) */}
      {(!user || activeTab === "docs") && (
        <div className="space-y-6">
          <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-4">
            <h2 className="text-lg font-black text-ink">Panduan Integrasi Payment Gateway GoPay &amp; QRIS (Unofficial)</h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Integrasikan sistem pembayaran GoPay &amp; QRIS Dinamis ke website toko online, bot Telegram, atau aplikasi Android Anda hanya dengan 2 endpoint sederhana.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs">
              <div className="p-4 rounded-2xl bg-blue-50/50 border border-blue-100 space-y-1">
                <span className="font-bold text-blue-900 block">1. Base URL API:</span>
                <code className="text-blue-700 font-mono bg-blue-100/80 px-2 py-0.5 rounded block select-all">
                  https://ry-itsolutionts.web.id
                </code>
              </div>
              <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-100 space-y-1">
                <span className="font-bold text-emerald-900 block">2. Header Autentikasi:</span>
                <code className="text-emerald-700 font-mono bg-emerald-100/80 px-2 py-0.5 rounded block select-all">
                  x-api-key: ry_live_xxxxxxxxxxxxxxxx
                </code>
              </div>
            </div>
          </div>

          {/* Panduan urutan agar API bisa dipakai */}
          <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-4">
            <h2 className="text-base sm:text-lg font-black text-ink">Urutan agar API Anda bisa dipakai</h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Key yang baru dibeli belum otomatis mengeluarkan QRIS. Ikuti tiga langkah ini sekali saja, sesudahnya integrasi Anda jalan terus.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-100 space-y-1.5">
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px] font-black">1</span>
                <span className="font-bold text-slate-900 block">Beli &amp; aktifkan key</span>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  Daftar Rp {rp(prices.activation)} (30 hari pertama), lalu langganan Rp {rp(prices.subscription)}/bulan dipotong dari saldo web.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-100 space-y-1.5">
                <span className="w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center text-[11px] font-black">2</span>
                <span className="font-bold text-slate-900 block">Sambungkan sumber dana Anda</span>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  Klik <b>Hubungkan GoBiz (OTP)</b> dengan nomor GoPay merchant Anda (paling praktis, mutasi terbaca otomatis), atau <b>Upload Foto QRIS</b> statis toko Anda. Tanpa salah satu ini, API menjawab 400.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-100 space-y-1.5">
                <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[11px] font-black">3</span>
                <span className="font-bold text-slate-900 block">Tes, lalu pasang di project</span>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  Coba di tab <b>Sandbox</b> sampai QRIS muncul, lalu salin kode PHP/Node/cURL di bawah ke project Anda. Uang pembeli langsung masuk rekening GoPay Anda.
                </p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-parchment border border-hairline text-[11px] text-ink-muted leading-relaxed">
              <b className="text-ink">Penting soal biaya:</b> biaya daftar dan langganan dipotong dari saldo web Anda, bukan dari uang pembeli. Uang pembeli yang masuk ke QRIS Anda tidak pernah kami potong.
            </div>
          </div>

          {/* Endpoint 1: Create QRIS */}
          <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-black text-xs uppercase">POST</span>
              <code className="font-mono text-xs sm:text-sm font-bold text-ink">/create-qris</code>
              <span className="text-xs text-ink-muted">Cetak QRIS Dinamis Sesuai Nominal</span>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-hairline pb-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-ink-muted mr-2">Pilih Bahasa:</span>
                {(["php", "nodejs", "curl", "python"] as const).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => setDocLang(lang)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                      docLang === lang ? "bg-primary text-white" : "bg-parchment text-ink-muted hover:text-ink"
                    }`}
                  >
                    {lang.toUpperCase()}
                  </button>
                ))}
              </div>

              {keys.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRealKeyInDocs(!showRealKeyInDocs)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-canvas border border-hairline hover:bg-parchment text-ink transition-colors shadow-2xs"
                >
                  <span>{showRealKeyInDocs ? "Sensor API Key" : "Sisipkan API Key Saya"}</span>
                </button>
              )}
            </div>

            {/* Code Samples */}
            <div className="relative rounded-2xl bg-slate-950 p-4 font-mono text-xs text-slate-100 overflow-x-auto shadow-inner">
              <pre>
                {docLang === "php" &&
`<?php
$apiKey = "${docApiKey}";
$url = "https://ry-itsolutionts.web.id/create-qris";

$payload = json_encode([
    "amount" => 50000 // Nominal pembayaran (Rupiah)
]);

$ch = curl_init($url);
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "Content-Type: application/json",
    "x-api-key: " . $apiKey
]);

$response = curl_exec($ch);
curl_close($ch);

$result = json_decode($response, true);
if ($result && $result['success']) {
    $qrisUrl = $result['data']['qris_url'];   // URL halaman bayar
    $qrisCode = $result['data']['qris_code']; // String EMVCo QRIS
    $trxId = $result['data']['trx_id'];       // ID Transaksi
    
    // Redirect pembeli ke halaman QRIS atau tampilkan QR code
    header("Location: " . $qrisUrl);
    exit;
}`}
                {docLang === "nodejs" &&
`const axios = require('axios');

async function createPayment() {
    const apiKey = "${docApiKey}";
    const res = await axios.post("https://ry-itsolutionts.web.id/create-qris", {
        amount: 50000
    }, {
        headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json"
        }
    });

    console.log("QRIS Bayar:", res.data.data.qris_url);
    console.log("TRX ID:", res.data.data.trx_id);
}
createPayment();`}
                {docLang === "curl" &&
`curl -X POST "https://ry-itsolutionts.web.id/create-qris" \
  -H "x-api-key: ${docApiKey}" \
  -H "Content-Type: application/json" \
  -d '{"amount": 50000}'`}
                {docLang === "python" &&
`import requests

api_key = "${docApiKey}"
url = "https://ry-itsolutionts.web.id/create-qris"

res = requests.post(url, json={"amount": 50000}, headers={"x-api-key": api_key})
data = res.json()
print("QRIS Checkout URL:", data["data"]["qris_url"])`}
              </pre>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-100 space-y-1.5">
                <span className="text-xs font-bold text-emerald-900 block">Response sukses (HTTP 200)</span>
                <pre className="font-mono text-[11px] text-ink bg-canvas/60 p-2.5 rounded-xl overflow-x-auto">{`{
  "success": true,
  "data": {
    "qris_id": "qr_1751...",
    "trx_id": "TRX-A8F12B",
    "qris_url": "https://ry-itsolutionts.web.id/qr/qr_1751...",
    "qris_code": "00020101021226...",
    "amount": 50000,
    "expires_at": "2026-12-12T07:35:00.000Z",
    "expires_in": "5 menit"
  }
}`}</pre>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  Buka <code className="font-mono">qris_url</code> di browser atau render <code className="font-mono">qris_code</code> jadi gambar QR. QR berlaku <b>5 menit</b>; kalau lewat, panggil ulang endpoint ini.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-100 space-y-1.5">
                <span className="text-xs font-bold text-amber-900 block">Kalau error, artinya apa</span>
                <ul className="text-[11px] text-slate-700 leading-relaxed space-y-1 list-disc pl-4">
                  <li><b>401</b> — header <code className="font-mono">x-api-key</code> kosong atau key tidak terdaftar.</li>
                  <li><b>401 kedaluwarsa</b> — key habis masa aktif, perpanjang di kartu key.</li>
                  <li><b>400 Akun GoBiz belum terhubung / Template QRIS belum dikonfigurasi</b> — langkah 2 di atas belum dilakukan.</li>
                  <li><b>400 Nominal pembayaran tidak valid</b> — kirim <code className="font-mono">amount</code> angka rupiah tanpa titik, minimal Rp 1.</li>
                </ul>
              </div>
            </div>
          </div>

          {/* Endpoint 2: Check Payment */}
          <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-black text-xs uppercase">POST / GET</span>
              <code className="font-mono text-xs sm:text-sm font-bold text-ink">/check-payment</code>
              <span className="text-xs text-ink-muted">Cek Status Mutasi GoPay</span>
            </div>

            <div className="relative rounded-2xl bg-slate-950 p-4 font-mono text-xs text-slate-100 overflow-x-auto shadow-inner">
              <pre>
{`// Cek Status Pembayaran via PHP
$ch = curl_init("https://ry-itsolutionts.web.id/check-payment?amount=50000&trx_id=" . $trxId);
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, ["x-api-key: ${docApiKey}"]);
$res = json_decode(curl_exec($ch), true);

if ($res['paid'] === true) {
    // Pembayaran lunas! Update database toko Anda
    echo "Pembayaran Berhasil Diterima!";
} else {
    echo "Menunggu pembayaran pembeli...";
}`}
              </pre>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-canvas border border-hairline space-y-1.5">
                <span className="text-xs font-bold text-ink block">Response lunas (HTTP 200)</span>
                <pre className="font-mono text-[11px] text-ink-muted p-2.5 rounded-xl bg-slate-950 text-slate-100 overflow-x-auto">{`{
  "success": true,
  "paid": true,
  "transaction": { "amount": 50000, "trxId": "TRX-A8F12B" }
}`}</pre>
              </div>
              <div className="p-4 rounded-2xl bg-canvas border border-hairline space-y-1.5">
                <span className="text-xs font-bold text-ink block">Response belum dibayar (HTTP 200)</span>
                <pre className="font-mono text-[11px] p-2.5 rounded-xl bg-slate-950 text-slate-100 overflow-x-auto">{`{
  "success": true,
  "paid": false,
  "message": "Pembayaran belum ditemukan atau\n              sudah pernah diklaim"
}`}</pre>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-parchment border border-hairline text-[11px] text-ink-muted leading-relaxed space-y-1">
              <b className="text-ink block">Aturan pakai yang penting:</b>
              <p>Selalu kirim <code className="font-mono">amount</code> <b>dan</b> <code className="font-mono">trx_id</code> yang sama seperti saat membuat QRIS. Nominal yang sama bisa dibayar banyak pembeli, jadi <code className="font-mono">trx_id</code> yang memastikan pembayaran tidak tertukar atau diklaim dua kali.</p>
              <p>Lakukan pengecekan berkala (misal tiap 3–5 detik selama QR masih berlaku) atau andalkan webhook. Jangan menandai order lunas dari notifikasi pihak lain — <code className="font-mono">paid: true</code> dari endpoint inilah yang sudah diverifikasi ke mutasi GoPay Anda.</p>
            </div>
          </div>

          {/* Webhook Specification */}
          <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-purple-600 text-white font-black text-xs uppercase">WEBHOOK</span>
              <h3 className="font-black text-sm text-ink">Notifikasi Otomatis (Webhook)</h3>
            </div>
            <p className="text-xs text-ink-muted leading-relaxed">
              Jika Anda mengisi <b>Webhook URL</b> di pengaturan API Key, server kami akan otomatis mengirimkan HTTP POST begitu uang dari pembeli masuk ke rekening GoPay Anda.
            </p>
            <div className="rounded-2xl bg-slate-950 p-4 font-mono text-xs text-slate-100 overflow-x-auto">
              <pre>
{`// Contoh Payload yang dikirimkan ke Webhook URL Anda:
{
  "event": "payment.success",
  "status": "PAID",
  "trx_id": "TRX-A8F12B",
  "amount": 50000,
  "merchant_name": "Toko Berkah",
  "timestamp": "2026-09-07T14:30:00.000Z"
}`}
              </pre>
            </div>
          </div>

          {/* SECTION: PANDUAN PENGUJIAN POSTMAN & REST CLIENT */}
          <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-orange-600 text-white font-black text-xs uppercase shadow-xs">
                  POSTMAN &amp; REST
                </span>
                <h3 className="font-black text-sm sm:text-base text-ink">
                  Panduan Pengujian di Postman, Thunder Client &amp; cURL
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  const curlText = `curl -X POST "https://ry-itsolutionts.web.id/create-qris" \
  -H "Content-Type: application/json" \
  -H "x-api-key: ${docApiKey}" \
  -d '{"amount": 50000}'`;
                  navigator.clipboard.writeText(curlText);
                  setCopiedPostmanCurl(true);
                  setTimeout(() => setCopiedPostmanCurl(false), 2500);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500/10 hover:bg-orange-500 hover:text-white text-orange-600 dark:text-orange-400 font-bold text-xs border border-orange-500/20 transition-all active:scale-95"
              >
                <span>{copiedPostmanCurl ? "cURL Tersalin!" : "Salin cURL untuk Import Postman"}</span>
              </button>
            </div>

            <p className="text-xs text-ink-muted leading-relaxed">
              Anda dapat menguji transaksi pembayaran langsung di aplikasi <b>Postman</b>, <b>VS Code Thunder Client</b>, atau <b>Hoppscotch</b> tanpa perlu menulis kode terlebih dahulu:
            </p>

            {/* Quick Postman Import Tip */}
            <div className="p-3.5 rounded-2xl bg-orange-500/10 border border-orange-500/20 text-xs text-ink space-y-1">
              <span className="font-bold text-orange-700 dark:text-orange-300 block">Tips Cepat Import Postman:</span>
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Di Postman, klik tombol <b>Import</b> di pojok kiri atas &rarr; pilih tab <b>Raw text</b> &rarr; paste cURL yang Anda salin dari tombol di atas &rarr; klik <b>Continue &amp; Import</b>. Postman akan otomatis mengisi URL, Method, Header, dan Body secara instan!
              </p>
            </div>

            {/* Step 1 in Postman */}
            <div className="space-y-2 border-t border-hairline pt-3">
              <h4 className="font-bold text-xs text-ink flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">1</span>
                <span>Request 1: Cetak QRIS Dinamis (POST /create-qris)</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-parchment border border-hairline">
                  <span className="font-bold block text-ink">Method &amp; URL:</span>
                  <span className="font-mono text-blue-600 dark:text-sky-400 font-bold">POST https://ry-itsolutionts.web.id/create-qris</span>
                </div>
                <div className="p-2.5 rounded-xl bg-parchment border border-hairline">
                  <span className="font-bold block text-ink">Headers:</span>
                  <span className="font-mono text-ink-muted">Content-Type: application/json<br/>x-api-key: {docApiKey.substring(0, 14)}...</span>
                </div>
                <div className="p-2.5 rounded-xl bg-parchment border border-hairline">
                  <span className="font-bold block text-ink">Body (raw JSON):</span>
                  <span className="font-mono text-ink-muted">&#123; &quot;amount&quot;: 50000 &#125;</span>
                </div>
              </div>
            </div>

            {/* Step 2 in Postman */}
            <div className="space-y-2 border-t border-hairline pt-3">
              <h4 className="font-bold text-xs text-ink flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-bold">2</span>
                <span>Request 2: Cek Pembayaran Masuk (GET /check-payment)</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-parchment border border-hairline">
                  <span className="font-bold block text-ink">Method &amp; URL:</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">GET https://ry-itsolutionts.web.id/check-payment?amount=50000&amp;trx_id=TRX-XXXXXX</span>
                </div>
                <div className="p-2.5 rounded-xl bg-parchment border border-hairline">
                  <span className="font-bold block text-ink">Headers:</span>
                  <span className="font-mono text-ink-muted">x-api-key: {docApiKey.substring(0, 14)}...</span>
                </div>
              </div>
            </div>

            {/* Response Diagnostics Helper */}
            <div className="space-y-2 border-t border-hairline pt-3">
              <h4 className="font-bold text-xs text-ink">Arti Status Kode Response:</h4>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-start gap-2">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold font-mono shrink-0">200 OK</span>
                  <span className="text-ink-muted">Berhasil membuat QRIS dinamis toko Anda atau pembayaran sukses terverifikasi.</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold font-mono shrink-0">400 Bad Request</span>
                  <span className="text-ink-muted">Akun GoBiz belum terhubung atau QRIS statis belum diatur pada API Key Anda. Silakan klik tombol <b>Hubungkan GoBiz (OTP)</b> atau <b>Upload Foto QRIS Toko</b> di dashboard.</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-600 dark:text-rose-400 font-bold font-mono shrink-0">401 Unauthorized</span>
                  <span className="text-ink-muted">Header <code>x-api-key</code> salah atau belum disertakan pada request.</span>
                </div>
              </div>
            </div>

            {/* Note for AI & Bot Developers */}
            <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-[11px] text-ink leading-relaxed">
              <b>Catatan untuk AI &amp; Bot Developer:</b> Seluruh endpoint API bersifat <i>stateless</i> dan terbuka untuk integrasi bot/serverless. Tidak membutuhkan sesi cookie browser ataupun reCAPTCHA, cukup sertakan header <code>x-api-key</code> pada setiap panggilan HTTP request.
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: API SANDBOX / TESTER (Hanya untuk pengguna login) */}
      {user && activeTab === "tester" && (
        <div className="p-6 rounded-3xl bg-canvas border border-hairline shadow-sm space-y-4">
          <div>
            <h2 className="text-base sm:text-lg font-black text-ink">API Sandbox &amp; Live Tester</h2>
            <p className="text-xs text-ink-muted">Uji coba pembuatan QRIS Dinamis langsung dari browser Anda.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="space-y-1">
              <label className="text-xs font-bold text-ink">Gunakan API Key:</label>
              <select
                value={testKey}
                onChange={(e) => setTestKey(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-hairline bg-canvas text-xs font-mono font-bold text-ink focus:border-primary outline-none"
              >
                {keys.map((k) => (
                  <option key={k.id} value={k.apiKey}>
                    {k.name} ({k.apiKey.substring(0, 16)}...)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-ink">Nominal Pembayaran (Rp):</label>
              <input
                type="number"
                value={testAmount}
                onChange={(e) => setTestAmount(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-hairline bg-canvas text-xs font-bold text-ink focus:border-primary outline-none"
                placeholder="1000"
              />
            </div>
          </div>

          <button
            onClick={handleRunSandboxTest}
            disabled={testLoading}
            className="w-full py-3 rounded-xl bg-primary hover:bg-primary-hover text-white font-black text-xs transition-all shadow-md flex items-center justify-center gap-2"
          >
            {testLoading ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                <span>Mengirim Request ke Gateway...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" />
                </svg>
                <span>Kirim Test Request (POST /create-qris)</span>
              </>
            )}
          </button>

          {testResult && (
            <div className="space-y-3 pt-2">
              <span className="text-xs font-bold text-ink">Hasil Respon Gateway:</span>
              <div className="rounded-2xl bg-slate-950 p-4 font-mono text-xs text-emerald-400 overflow-x-auto shadow-inner">
                <pre>{JSON.stringify(testResult, null, 2)}</pre>
              </div>

              {testResult?.data?.qris_url && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-900">
                    Halaman QRIS berhasil dibuat!
                  </span>
                  <a
                    href={testResult.data.qris_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 transition-colors shadow-xs"
                  >
                    Buka Halaman QRIS &gt;
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 1: CREATE API KEY (Responsif & Anti-Overlap)           */}
      {/* ============================================================ */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs animate-in fade-in overflow-y-auto">
          <div className="bg-canvas border border-hairline rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-3.5 max-h-[85vh] sm:max-h-[90vh] flex flex-col my-auto overflow-hidden">
            <div className="flex items-center justify-between border-b border-hairline pb-2.5 shrink-0">
              <h3 className="font-black text-sm sm:text-base text-ink">Buat API Key Baru</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-parchment"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            </div>

            <div className="overflow-y-auto pr-1 space-y-3 flex-1">
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-black text-xs block">Pendaftaran + 30 hari pertama: Rp {rp(prices.activation)}</span>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold px-2 py-0.5 rounded-full">30 Hari Penuh</span>
                </div>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  Biaya pendaftaran Rp {rp(prices.activation)} dipotong sekali dari saldo akun Anda dan sudah termasuk 30 hari pertama. Setelah itu langganan bulanan hanya <strong>Rp {rp(prices.subscription)} / bulan</strong>. Pembayaran QRIS dari pembeli Anda masuk <strong>langsung ke rekening GoPay merchant Anda sendiri</strong>, bukan ke rekening kami. Setelah key aktif, hubungkan akun GoBiz Anda lewat OTP agar gateway bisa membuat QRIS atas nama toko Anda.
                </p>
              </div>

              <form id="createKeyForm" onSubmit={handleCreateKey} className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-ink">Label Nama Toko / Aplikasi *</label>
                  <input
                    type="text"
                    required
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="Contoh: Toko Diamond ML / Bot Discord"
                    className="w-full p-2.5 rounded-xl border border-hairline bg-canvas text-ink font-bold focus:border-primary outline-none"
                  />
                </div>

                {/* FITUR GENERATE / EKSTRAK STRING QRIS DARI FOTO (CREATE) */}
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-ink text-xs flex items-center gap-1.5">
                      <svg className="w-4 h-4 text-slate-500 inline" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z"/><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z"/></svg>
                      <span>Generate String dari Foto QRIS (Opsional)</span>
                    </span>
                    <span className="text-[10px] bg-amber-400/20 text-amber-900 dark:text-amber-300 font-black px-2 py-0.5 rounded-full">
                      Auto-Scan
                    </span>
                  </div>
                  <label className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs cursor-pointer shadow-sm transition-all hover:scale-[1.01]">
                    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                    </svg>
                    <span>{isExtractingQr ? "Memindai QR..." : "Upload Foto QRIS Toko"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isExtractingQr}
                      onChange={(e) => handleExtractQrisFromImage(e, "create")}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-ink">String QRIS Statis GoPay Anda (Opsional)</label>
                  <textarea
                    value={createQris}
                    onChange={(e) => setCreateQris(e.target.value)}
                    rows={2}
                    placeholder="00020101021126610014COM.GO-JEK... (Atau upload foto di atas)"
                    className="w-full p-2.5 rounded-xl border border-hairline bg-canvas font-mono text-[11px] text-ink focus:border-primary outline-none"
                  />
                  <span className="text-[10px] text-ink-muted block">
                    String QRIS statis dari aplikasi GoBiz / banner toko Anda. Bisa diisi nanti jika belum ada.
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-ink">Webhook URL (Opsional)</label>
                  <input
                    type="url"
                    value={createWebhook}
                    onChange={(e) => setCreateWebhook(e.target.value)}
                    placeholder="https://tokoanda.com/api/webhook-gopay"
                    className="w-full p-2.5 rounded-xl border border-hairline bg-canvas text-ink focus:border-primary outline-none"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="autoRenewCreate"
                    checked={createAutoRenew}
                    onChange={(e) => setCreateAutoRenew(e.target.checked)}
                    className="rounded text-primary focus:ring-0 cursor-pointer"
                  />
                  <label htmlFor="autoRenewCreate" className="font-bold text-ink select-none cursor-pointer">
                    Auto-Renew (Otomatis perpanjang tiap bulan jika saldo mencukupi)
                  </label>
                </div>
              </form>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl bg-parchment hover:bg-hairline text-ink font-bold text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                form="createKeyForm"
                disabled={creating}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-all flex items-center gap-1.5"
              >
                {creating ? "Memproses..." : `Daftar & Aktifkan Key (Rp ${rp(prices.activation)})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 2: GOBIZ OTP PAIRING (Responsif & Anti-Overlap)        */}
      {/* ============================================================ */}
      {selectedKeyForOtp && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs animate-in fade-in overflow-y-auto">
          <div className="bg-canvas border border-hairline rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-3.5 max-h-[85vh] sm:max-h-[90vh] flex flex-col my-auto overflow-hidden">
            <div className="flex items-center justify-between border-b border-hairline pb-2.5 shrink-0">
              <div>
                <h3 className="font-black text-sm sm:text-base text-ink">Hubungkan Akun GoBiz</h3>
                <span className="text-[10px] text-ink-muted">Key: {selectedKeyForOtp.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedKeyForOtp(null)}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-parchment"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            </div>

            <div className="overflow-y-auto pr-1 space-y-3 flex-1">
              <p className="text-xs text-ink-muted leading-relaxed">
                Login nomor HP GoBiz Anda untuk menghubungkan mutasi transaksi otomatis. Sesi disimpan 100% aman di server Anda sendiri.
              </p>

              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-ink">Nomor HP Terdaftar di GoBiz</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      disabled={otpSent}
                      value={otpPhone}
                      onChange={(e) => setOtpPhone(e.target.value)}
                      placeholder="08123456789"
                      className="flex-1 p-2.5 rounded-xl border border-hairline bg-canvas text-ink font-bold focus:border-primary outline-none"
                    />
                    {!otpSent && (
                      <button
                        type="button"
                        disabled={otpLoading}
                        onClick={handleRequestOtp}
                        className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold transition-all shadow-xs shrink-0"
                      >
                        {otpLoading ? "Mengirim..." : "Kirim OTP"}
                      </button>
                    )}
                  </div>
                </div>

                {otpSent && (
                  <div className="space-y-2 p-3.5 rounded-2xl bg-blue-50/50 border border-blue-200 animate-in fade-in">
                    <label className="font-bold text-blue-950 block">Masukkan 4 Digit Kode OTP (SMS):</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="1234"
                      className="w-full text-center text-xl font-mono tracking-widest font-black p-2.5 rounded-xl border border-blue-300 bg-white text-blue-900 focus:border-primary outline-none"
                    />
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setOtpSent(false)}
                        className="text-[11px] font-bold text-blue-600 hover:underline"
                      >
                        Ubah Nomor HP
                      </button>
                      <button
                        type="button"
                        disabled={otpLoading}
                        onClick={handleVerifyOtp}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-all shadow-sm"
                      >
                        {otpLoading ? "Memverifikasi..." : "Verifikasi & Hubungkan"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 3: KEY SETTINGS (QRIS & WEBHOOK - Responsif)          */}
      {/* ============================================================ */}
      {selectedKeyForConfig && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs animate-in fade-in overflow-y-auto">
          <div className="bg-canvas border border-hairline rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-3.5 max-h-[85vh] sm:max-h-[90vh] flex flex-col my-auto overflow-hidden">
            <div className="flex items-center justify-between border-b border-hairline pb-2.5 shrink-0">
              <h3 className="font-black text-sm sm:text-base text-ink">Pengaturan API Key</h3>
              <button
                type="button"
                onClick={() => setSelectedKeyForConfig(null)}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-parchment"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            </div>

            <div className="overflow-y-auto pr-1 space-y-3 flex-1">
              <form id="configKeyForm" onSubmit={handleSaveConfig} className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-ink">Label Nama</label>
                  <input
                    type="text"
                    required
                    value={configName}
                    onChange={(e) => setConfigName(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-hairline bg-canvas text-ink font-bold focus:border-primary outline-none"
                  />
                </div>

                {/* FITUR GENERATE / EKSTRAK STRING QRIS DARI FOTO */}
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-ink text-xs flex items-center gap-1.5">
                      <svg className="w-4 h-4 text-slate-500 inline" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z"/><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z"/></svg>
                      <span>Generate / Ekstrak String dari Foto QRIS</span>
                    </span>
                    <span className="text-[10px] bg-amber-400/20 text-amber-900 dark:text-amber-300 font-black px-2 py-0.5 rounded-full">
                      Scan Otomatis
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    Tinggal upload foto / screenshot QRIS GoPay toko Anda. Sistem akan otomatis memindai QR code dan mengisi kombinasi kode string teks QRIS di bawah ini!
                  </p>
                  <label className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs cursor-pointer shadow-sm transition-all hover:scale-[1.01]">
                    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                    </svg>
                    <span>{isExtractingQr ? "Sedang Memindai Gambar QRIS..." : "Pilih File Foto QRIS Toko (PNG / JPG / WEBP)"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isExtractingQr}
                      onChange={(e) => handleExtractQrisFromImage(e, "config")}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-ink">Hasil String Template QRIS Statis GoPay</label>
                  <textarea
                    rows={3}
                    value={configQris}
                    onChange={(e) => setConfigQris(e.target.value)}
                    placeholder="00020101021126610014COM.GO-JEK... (Otomatis terisi jika upload foto di atas)"
                    className="w-full p-2.5 rounded-xl border border-hairline bg-canvas font-mono text-[11px] text-ink focus:border-primary outline-none"
                  />
                  <span className="text-[10px] text-ink-muted block">
                    String QRIS statis toko Anda (kombinasi angka & huruf standar EMVCo). Dapat diisi manual atau otomatis via upload foto di atas.
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-ink">Webhook URL Notifikasi</label>
                  <input
                    type="url"
                    value={configWebhook}
                    onChange={(e) => setConfigWebhook(e.target.value)}
                    placeholder="https://tokoanda.com/api/gopay-callback"
                    className="w-full p-2.5 rounded-xl border border-hairline bg-canvas text-ink focus:border-primary outline-none"
                  />
                  <span className="text-[10px] text-ink-muted block">
                    Menerima POST webhook saat ada pembayaran sukses.
                  </span>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="autoRenewConfig"
                    checked={configAutoRenew}
                    onChange={(e) => setConfigAutoRenew(e.target.checked)}
                    className="rounded text-primary focus:ring-0 cursor-pointer"
                  />
                  <label htmlFor="autoRenewConfig" className="font-bold text-ink select-none cursor-pointer">
                    Auto-Renew Langganan (Potong Saldo Rp {rp(prices.subscription)} / bln)
                  </label>
                </div>
              </form>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline shrink-0">
              <button
                type="button"
                onClick={() => setSelectedKeyForConfig(null)}
                className="px-4 py-2 rounded-xl bg-parchment hover:bg-hairline text-ink font-bold text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                form="configKeyForm"
                disabled={configSaving}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-all"
              >
                {configSaving ? "Menyimpan..." : "Simpan Pengaturan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
