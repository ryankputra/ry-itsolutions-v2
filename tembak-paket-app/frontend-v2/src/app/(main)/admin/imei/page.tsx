"use client";

import React, { useState, useEffect, useRef } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import Swal from "@/lib/sweetalert";
import { safeJson } from "@/lib/api";
import {
  Smartphone,
  RotateCw,
  Zap,
  Clock,
  Gauge,
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  Server,
  ShieldCheck,
  Megaphone,
  Tag,
} from "lucide-react";

const SPEED_TIERS = [
  { id: "fast", label: "Fast", desc: "Prioritas Kilat" },
  { id: "semi", label: "Semi Fast", desc: "Estimasi Sedang" },
  { id: "slow", label: "Slow", desc: "Paling Hemat" },
];

// Urutan siklus status: aktif -> maintenance -> hidden -> aktif
const SPEED_STATUS_CYCLE = ["active", "maintenance", "hidden"] as const;
const SPEED_STATUS_META: Record<string, { label: string; className: string }> = {
  active: { label: "Aktif", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800" },
  maintenance: { label: "Maintenance", className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-800" },
  hidden: { label: "Hidden", className: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700" },
};

export default function AdminImeiPage() {
  const [loading, setLoading] = useState(false);

  // Global IMEI Service Status
  const [imeiServiceOpen, setImeiServiceOpen] = useState(true);
  const [imeiServiceNote, setImeiServiceNote] = useState("");

  // Speed Pricing
  const [pricing, setPricing] = useState<any>({});
  const debounceRef = useRef<any>(null);

  // IMEI Packages
  const [imeiPackages, setImeiPackages] = useState<any[]>([]);
  // Harga modal per paket (aturan backend: untung < Rp20.000 → voucher ulasan tidak terbit)
  const [modalDraft, setModalDraft] = useState<Record<string, string>>({});
  const [savingModalId, setSavingModalId] = useState<string | null>(null);

  const saveModalPrice = async (pkg: any) => {
    const current = modalDraft[pkg.id] !== undefined
      ? modalDraft[pkg.id]
      : String(pkg.modal_price ?? pkg.modalPrice ?? "");
    const clean = current.replace(/[^0-9]/g, "");
    setSavingModalId(pkg.id);
    try {
      const res = await fetch(`/api/admin/imei-packages/${pkg.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modalPrice: clean === "" ? null : Number(clean) }),
      });
      const d = await safeJson(res);
      if (res.ok && d?.status) {
        setModalDraft((prev) => {
          const next = { ...prev };
          delete next[pkg.id];
          return next;
        });
        loadData();
      } else {
        Swal.fire({ title: "Gagal Menyimpan", text: d?.message || "Harga modal tidak tersimpan.", icon: "error" });
      }
    } catch (e) {
      Swal.fire({ title: "Error", text: "Gagal menghubungi server.", icon: "error" });
    } finally {
      setSavingModalId(null);
    }
  };
  const [newImeiPkg, setNewImeiPkg] = useState<{
    duration: string;
    allowed_speeds: string[];
    speed_prices: { fast: string; semi: string; slow: string };
    wholesale_enabled: boolean;
    wholesale_min_qty: number;
    wholesale_prices: { fast: string; semi: string; slow: string };
    wholesale_promo_note: string;
    open_hour: string;
    close_hour: string;
  }>({
    duration: "",
    allowed_speeds: ["fast", "semi", "slow"],
    speed_prices: { fast: "", semi: "", slow: "" },
    open_hour: "",
    close_hour: "",
    wholesale_enabled: false,
    wholesale_min_qty: 2,
    wholesale_prices: { fast: "", semi: "", slow: "" },
    wholesale_promo_note: "",
  });
  const [editingPkg, setEditingPkg] = useState<any | null>(null);
  const [savingImeiPkg, setSavingImeiPkg] = useState(false);
  const [sendWaBroadcast, setSendWaBroadcast] = useState(false);

  // Server Pusat CEIR & Barcode
  const [ceirgoServices, setCeirgoServices] = useState<any[]>([]);
  const [ceirgoPricing, setCeirgoPricing] = useState<any>({});
  const [ceirgoDisplayCodes, setCeirgoDisplayCodes] = useState<Set<string>>(new Set());
  const [ceirgoCustomNames, setCeirgoCustomNames] = useState<Record<string, string>>({});

  // Mode Pemeliharaan CEIR
  const [ceirMaintenance, setCeirMaintenance] = useState<{
    isMaintenance: boolean;
    mode: 'auto' | 'manual_on' | 'manual_off';
    ceirgoBalance: number;
    minRequiredBalance: number;
    reason: string;
  } | null>(null);
  const [updatingCeirMode, setUpdatingCeirMode] = useState(false);

  const handleUpdateCeirMode = async (mode: 'auto' | 'manual_on' | 'manual_off') => {
    setUpdatingCeirMode(true);
    try {
      const res = await fetch("/api/admin/ceir-maintenance-mode", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (data.status && (data.data || data.mode)) {
        const nextData = data.data || data;
        setCeirMaintenance(nextData);
        Swal.fire({
          toast: true,
          position: "top-end",
          icon: "success",
          title: data.message || `Mode maintenance CEIR diubah ke '${mode}'`,
          showConfirmButton: false,
          timer: 2500,
        });
      } else {
        throw new Error(data.message || "Gagal mengubah mode maintenance CEIR.");
      }
    } catch (err: any) {
      Swal.fire({
        icon: "error",
        title: "Gagal Mengubah Mode",
        text: err.message || "Terjadi kesalahan saat memperbarui mode maintenance.",
      });
    } finally {
      setUpdatingCeirMode(false);
    }
  };

  const autoSavePricing = (p: any, instant = false) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const doSave = async () => {
      try {
        await fetch("/api/admin/manual-services-pricing", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(p),
        });
      } catch (e) {
        // ignore
      }
    };
    if (instant) {
      doSave();
      return;
    }
    debounceRef.current = setTimeout(doSave, 1000);
  };

  // Siklus status opsi kecepatan: aktif -> maintenance -> hidden
  const cycleSpeedStatus = (speedId: string) => {
    const key = `imei_speed_${speedId}_status`;
    const current = SPEED_STATUS_CYCLE.indexOf((pricing[key] as typeof SPEED_STATUS_CYCLE[number]) || "hidden");
    const next = SPEED_STATUS_CYCLE[(current + 1) % SPEED_STATUS_CYCLE.length];
    const updated = { ...pricing, [key]: next };
    if (next !== "maintenance") updated[`imei_speed_${speedId}_maintenance_until`] = "";
    setPricing(updated);
    autoSavePricing(updated, true);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [pricingRes, statusRes, imeiRes, ceirSvcRes, dispRes, ceirPriceRes, ceirMaintRes] = await Promise.all([
        fetch("/api/manual-services-pricing", { credentials: "include" }).catch(() => null),
        fetch("/api/admin/imei-service-status", { credentials: "include" }).catch(() => null),
        (async () => {
          try {
            const adminRes = await fetch("/api/admin/imei-packages", { credentials: "include" });
            if (adminRes.ok) return adminRes;
          } catch (e) {}
          return fetch("/api/imei-packages?all=true", { credentials: "include" }).catch(() => null);
        })(),
        fetch("/api/admin/ceirgo-services", { credentials: "include" }).catch(() => null),
        fetch("/api/admin/ceirgo-display-settings", { credentials: "include" }).catch(() => null),
        fetch("/api/admin/ceirgo-pricing", { credentials: "include" }).catch(() => null),
        fetch("/api/admin/ceir-maintenance-mode", { credentials: "include" }).catch(() => null),
      ]);

      if (pricingRes?.ok) {
        const d = await pricingRes.json();
        const prc = d?.data || d?.pricing;
        if (prc) setPricing(prc);
      }

      if (statusRes?.ok) {
        const d = await statusRes.json();
        if (d?.status) {
          setImeiServiceOpen(d.isOpen ?? true);
          setImeiServiceNote(d.note || "");
        }
      }

      if (imeiRes?.ok) {
        const d = await imeiRes.json();
        const pkgs = d?.data || d?.packages;
        if (d?.status && Array.isArray(pkgs)) setImeiPackages(pkgs);
      }

      if (ceirSvcRes?.ok) {
        const d = await ceirSvcRes.json();
        const svcs = d?.data || d?.services;
        if (d?.status && Array.isArray(svcs)) setCeirgoServices(svcs);
        if (d?.customNames && typeof d.customNames === "object") setCeirgoCustomNames(d.customNames);
      }

      if (dispRes?.ok) {
        const d = await dispRes.json();
        if (d?.status && d.data) {
          const codes = new Set<string>([...(d.data.cekCeir || []), ...(d.data.barcode || [])]);
          setCeirgoDisplayCodes(codes);
        }
      }

      if (ceirPriceRes?.ok) {
        const d = await ceirPriceRes.json();
        const prc = d?.data || d?.pricing || {};
        setCeirgoPricing(prc);
      }

      if (ceirMaintRes?.ok) {
        const d = await ceirMaintRes.json();
        const mData = d?.data || (d?.status && d?.mode ? d : null);
        if (mData) setCeirMaintenance(mData);
      }
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateImeiPkg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newImeiPkg.duration.trim()) {
      return Swal.fire({ title: "Perhatian", text: "Isi durasi paket." });
    }
    const activeSpeeds = newImeiPkg.allowed_speeds || [];
    if (activeSpeeds.length === 0) {
      return Swal.fire({ title: "Perhatian", text: "Pilih minimal 1 kecepatan pengerjaan." });
    }

    const spPrices: Record<string, number> = {};
    for (const sp of activeSpeeds) {
      const rawPrice = newImeiPkg.speed_prices?.[sp as "fast" | "semi" | "slow"];
      const num = parseInt(rawPrice || "");
      if (!num || num <= 0) {
        return Swal.fire({ title: "Perhatian", text: `Isi harga valid untuk opsi ${sp.toUpperCase()}` });
      }
      spPrices[sp] = num;
    }

    if (newImeiPkg.wholesale_enabled) {
      (spPrices as any).wholesale_enabled = true;
      (spPrices as any).wholesale_min_qty = Number(newImeiPkg.wholesale_min_qty) || 2;
      const wsObj: Record<string, number> = {};
      for (const sp of activeSpeeds) {
        const p = parseInt(newImeiPkg.wholesale_prices?.[sp as "fast" | "semi" | "slow"] || "");
        if (p > 0) wsObj[sp] = p;
      }
      (spPrices as any).wholesale_prices = wsObj;
      (spPrices as any).wholesale_promo_note = newImeiPkg.wholesale_promo_note || "";
    }

    const minPrice = Math.min(...Object.values(spPrices).filter(v => typeof v === 'number' && v > 0) as number[]);

    setSavingImeiPkg(true);
    try {
      const res = await fetch("/api/admin/imei-packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          duration: newImeiPkg.duration.trim(),
          price: minPrice,
          isVisible: 1,
          allowed_speeds: activeSpeeds,
          speed_prices: spPrices,
          open_hour: newImeiPkg.open_hour === "" ? null : Number(newImeiPkg.open_hour),
          close_hour: newImeiPkg.close_hour === "" ? null : Number(newImeiPkg.close_hour),
          wholesale_enabled: newImeiPkg.wholesale_enabled,
          wholesale_min_qty: Number(newImeiPkg.wholesale_min_qty) || 2,
          wholesale_prices: (spPrices as any).wholesale_prices || {},
          wholesale_promo_note: newImeiPkg.wholesale_promo_note || "",
        }),
      });
      const d = await res.json();
      if (d.status) {
        Swal.fire({ title: "Berhasil", text: "Paket IMEI berhasil ditambahkan.", timer: 1500, showConfirmButton: false });
        setNewImeiPkg({
          duration: "",
          allowed_speeds: ["fast", "semi", "slow"],
          speed_prices: { fast: "", semi: "", slow: "" },
          open_hour: "",
          close_hour: "",
          wholesale_enabled: false,
          wholesale_min_qty: 2,
          wholesale_prices: { fast: "", semi: "", slow: "" },
          wholesale_promo_note: "",
        });
        loadData();
      } else {
        Swal.fire({ title: "Gagal", text: d.message || "Gagal menambahkan paket." });
      }
    } catch (e) {
      Swal.fire({ title: "Error", text: "Terjadi kesalahan jaringan." });
    } finally {
      setSavingImeiPkg(false);
    }
  };

  const handleToggleImeiPkg = async (pkg: any) => {
    const isVisible = pkg.isVisible === 1 || pkg.isVisible === true || pkg.isVisible === undefined;
    try {
      const res = await fetch(`/api/admin/imei-packages/${pkg.id}/toggle`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isVisible: isVisible ? 0 : 1 }),
      });
      const d = await res.json();
      if (d.status) {
        loadData();
      } else {
        Swal.fire({ title: "Gagal", text: d.message || "Gagal mengubah status paket." });
      }
    } catch (e) {
      Swal.fire({ title: "Error", text: "Gagal menghubungi server." });
    }
  };

  const handleDeleteImeiPkg = async (pkg: any) => {
    const confirm = await Swal.fire({
      title: "Hapus Paket IMEI?",
      text: `Hapus durasi ${pkg.duration} secara permanen?`,
      showCancelButton: true,
      confirmButtonText: "Ya, Hapus",
      cancelButtonText: "Batal",
      confirmButtonColor: "#ef4444",
    });
    if (!confirm.isConfirmed) return;

    try {
      const delRes = await fetch(`/api/admin/imei-packages/${pkg.id}`, { method: "DELETE", credentials: "include" });
      const delData = await delRes.json();
      if (delData.status) {
        Swal.fire({ title: "Dihapus", text: "Paket berhasil dihapus.", timer: 1200, showConfirmButton: false });
        loadData();
      } else {
        Swal.fire({ title: "Gagal", text: delData.message || "Gagal menghapus paket." });
      }
    } catch (e) {
      Swal.fire({ title: "Error", text: "Gagal menghubungi server." });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2 border-b border-hairline">
        <div>
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-primary" />
            Layanan Add Roamer & CEIR
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Kontrol status buka/tutup layanan, tarif 3 kecepatan proses, durasi paket, dan integrasi server pusat CEIR.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={loadData} className="gap-1.5 text-xs">
          <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Segarkan Data
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kolom Kiri: Status Global, Kecepatan, & Daftar Paket */}
        <div className="lg:col-span-6 space-y-6">
          {/* Status Layanan Global */}
          <Card glass className="p-5 space-y-3.5">
            <div className="flex justify-between items-start flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold text-ink">Status Operasional Layanan IMEI</h3>
                <p className="text-xs text-ink-muted mt-0.5">Buka atau tutup akses order IMEI secara global untuk seluruh pelanggan.</p>
              </div>

              <button
                type="button"
                onClick={async () => {
                  const newStatus = !imeiServiceOpen;
                  setImeiServiceOpen(newStatus);
                  await fetch("/api/admin/imei-service-status", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ isOpen: newStatus, note: imeiServiceNote }),
                  });
                  Swal.fire({ title: "Tersimpan", text: `Status layanan: ${newStatus ? "BUKA" : "TUTUP"}`, timer: 1500, showConfirmButton: false });
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs ${
                  imeiServiceOpen ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
                }`}
              >
                {imeiServiceOpen ? "Status: Buka (Aktif)" : "Status: Tutup (Nonaktif)"}
              </button>
            </div>

            <div className="flex gap-2 items-end pt-1">
              <Input
                label="Pemberitahuan Khusus Saat Tutup (Opsional)"
                placeholder="Contoh: Server sedang maintenance rutin..."
                value={imeiServiceNote}
                onChange={(e) => setImeiServiceNote(e.target.value)}
              />
              <Button
                className="h-10 shrink-0 text-xs"
                onClick={async () => {
                  await fetch("/api/admin/imei-service-status", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ isOpen: imeiServiceOpen, note: imeiServiceNote }),
                  });
                  Swal.fire({ title: "Berhasil", text: "Catatan status IMEI berhasil disimpan.", timer: 1500, showConfirmButton: false });
                }}
              >
                Simpan
              </Button>
            </div>
          </Card>

          {/* Kecepatan Pengerjaan */}
          <Card glass className="p-5 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                <Gauge className="w-4 h-4 text-primary" />
                Tarif Kecepatan Pengerjaan IMEI
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">Atur biaya tambahan dan estimasi waktu untuk tier Fast, Semi, dan Slow.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              {/* Fast Option */}
              <div className="bg-canvas border border-hairline p-3 rounded-xl space-y-2 shadow-xs">
                <div className="flex justify-between items-center pb-1 border-b border-hairline">
                  <span className="font-bold text-xs text-ink flex items-center gap-1">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    Fast
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleSpeedStatus("fast")}
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-full transition-all ${
                      SPEED_STATUS_META[pricing.imei_speed_fast_status || "hidden"]?.className || SPEED_STATUS_META.hidden.className
                    }`}
                  >
                    {SPEED_STATUS_META[pricing.imei_speed_fast_status || "hidden"]?.label || "Hidden"}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Input
                    label="Biaya Tambahan (Rp)"
                    type="number"
                    placeholder="50000"
                    value={pricing.imei_speed_fast || ""}
                    onChange={(e) => {
                      const updated = { ...pricing, imei_speed_fast: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  <Input
                    label="Estimasi Range Waktu"
                    placeholder="1-3 Jam"
                    value={pricing.imei_speed_fast_range || ""}
                    onChange={(e) => {
                      const updated = { ...pricing, imei_speed_fast_range: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  {pricing.imei_speed_fast_status === "maintenance" && (
                    <Input
                      label="Estimasi Kembali (opsional, kosongkan = belum tentu)"
                      type="datetime-local"
                      value={(pricing.imei_speed_fast_maintenance_until || "").slice(0, 16)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const updated = { ...pricing, imei_speed_fast_maintenance_until: raw ? new Date(raw).toISOString() : "" };
                        setPricing(updated);
                        autoSavePricing(updated);
                    }}
                  />
                  )}
                </div>
              </div>

              {/* Semi Option */}
              <div className="bg-canvas border border-hairline p-3 rounded-xl space-y-2 shadow-xs">
                <div className="flex justify-between items-center pb-1 border-b border-hairline">
                  <span className="font-bold text-xs text-ink flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-blue-500" />
                    Semi Fast
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleSpeedStatus("semi")}
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-full transition-all ${
                      SPEED_STATUS_META[pricing.imei_speed_semi_status || "hidden"]?.className || SPEED_STATUS_META.hidden.className
                    }`}
                  >
                    {SPEED_STATUS_META[pricing.imei_speed_semi_status || "hidden"]?.label || "Hidden"}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Input
                    label="Biaya Tambahan (Rp)"
                    type="number"
                    placeholder="25000"
                    value={pricing.imei_speed_semi || ""}
                    onChange={(e) => {
                      const updated = { ...pricing, imei_speed_semi: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  <Input
                    label="Estimasi Range Waktu"
                    placeholder="6-12 Jam"
                    value={pricing.imei_speed_semi_range || ""}
                    onChange={(e) => {
                      const updated = { ...pricing, imei_speed_semi_range: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  {pricing.imei_speed_semi_status === "maintenance" && (
                    <Input
                      label="Estimasi Kembali (opsional, kosongkan = belum tentu)"
                      type="datetime-local"
                      value={(pricing.imei_speed_semi_maintenance_until || "").slice(0, 16)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const updated = { ...pricing, imei_speed_semi_maintenance_until: raw ? new Date(raw).toISOString() : "" };
                        setPricing(updated);
                        autoSavePricing(updated);
                    }}
                  />
                  )}
                </div>
              </div>

              {/* Slow Option */}
              <div className="bg-canvas border border-hairline p-3 rounded-xl space-y-2 shadow-xs">
                <div className="flex justify-between items-center pb-1 border-b border-hairline">
                  <span className="font-bold text-xs text-ink flex items-center gap-1">
                    <Gauge className="w-3.5 h-3.5 text-slate-500" />
                    Slow
                  </span>
                  <button
                    type="button"
                    onClick={() => cycleSpeedStatus("slow")}
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-full transition-all ${
                      SPEED_STATUS_META[pricing.imei_speed_slow_status || "hidden"]?.className || SPEED_STATUS_META.hidden.className
                    }`}
                  >
                    {SPEED_STATUS_META[pricing.imei_speed_slow_status || "hidden"]?.label || "Hidden"}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Input
                    label="Biaya Tambahan (Rp)"
                    type="number"
                    placeholder="0"
                    value={pricing.imei_speed_slow || ""}
                    onChange={(e) => {
                      const updated = { ...pricing, imei_speed_slow: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  <Input
                    label="Estimasi Range Waktu"
                    placeholder="24-48 Jam"
                    value={pricing.imei_speed_slow_range || ""}
                    onChange={(e) => {
                      const updated = { ...pricing, imei_speed_slow_range: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  {pricing.imei_speed_slow_status === "maintenance" && (
                    <Input
                      label="Estimasi Kembali (opsional, kosongkan = belum tentu)"
                      type="datetime-local"
                      value={(pricing.imei_speed_slow_maintenance_until || "").slice(0, 16)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const updated = { ...pricing, imei_speed_slow_maintenance_until: raw ? new Date(raw).toISOString() : "" };
                        setPricing(updated);
                        autoSavePricing(updated);
                    }}
                  />
                  )}
                </div>
              </div>
            </div>

            <div className="mt-3.5 pt-3 border-t border-hairline flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-ink">Order Langsung Processing</p>
                <p className="text-[11px] text-ink-muted mt-0.5">Order Add Roamer baru lompat langsung ke processing (lewati in_queue). Matikan untuk tetap konfirmasi manual.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const updated = { ...pricing, imei_auto_processing: pricing.imei_auto_processing === "true" ? "false" : "true" };
                  setPricing(updated);
                  autoSavePricing(updated, true);
                }}
                className={`relative w-10 h-5.5 shrink-0 rounded-full transition-all ${pricing.imei_auto_processing === "true" ? "bg-emerald-500" : "bg-gray-300"}`}
                style={{ height: "22px" }}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-all ${pricing.imei_auto_processing === "true" ? "translate-x-5" : ""}`}
                  style={{ width: "17px", height: "17px" }}
                />
              </button>
            </div>
          </Card>

          {/* Otomasi Sinkronisasi Real-Time Rivera */}
          <Card glass className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <div>
                <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                  <Zap className="w-4 h-4 text-emerald-500" />
                  Otomasi Sinkronisasi Real-Time Rivera
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  Buka/tutup otomatis paket Fast & 1B via info grup WhatsApp Rivera.
                </p>
              </div>
              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                pricing.rivera_auto_sync_status !== "false"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800"
                  : "bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300 border border-gray-200 dark:border-slate-700"
              }`}>
                {pricing.rivera_auto_sync_status !== "false" ? "Real-Time Aktif" : "Mode Jam Statis"}
              </span>
            </div>

            {/* Toggle Utama Realtime Sync */}
            <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-canvas border border-hairline">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-ink block">
                  Aktifkan Sinkronisasi Real-Time
                </span>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  Jika aktif, paket 3B Fast & 1B buka/tutup dinamis mengikuti chat grup Rivera. Jika nonaktif, mengikuti jam default statis di web.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const current = pricing.rivera_auto_sync_status !== "false";
                  const updated = {
                    ...pricing,
                    rivera_auto_sync_status: current ? "false" : "true"
                  };
                  setPricing(updated);
                  autoSavePricing(updated, true);
                }}
                className={`relative w-11 h-6 shrink-0 rounded-full transition-all ${
                  pricing.rivera_auto_sync_status !== "false" ? "bg-emerald-500" : "bg-gray-300"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                    pricing.rivera_auto_sync_status !== "false" ? "translate-x-5" : ""
                  }`}
                />
              </button>
            </div>

            {/* Parameter Otomasi: Batas Malam & Cut-off Slow */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="bg-canvas border border-hairline p-3 rounded-xl space-y-1.5 shadow-xs">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-500" />
                  <span className="text-xs font-bold text-ink">Batas Pengaman Malam</span>
                </div>
                <p className="text-[10px] text-ink-muted leading-tight">
                  Tutup otomatis paket Fast jika Rivera lupa info close (Default: 22.00 WIB).
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    type="number"
                    min="18"
                    max="24"
                    placeholder="22"
                    value={pricing.rivera_night_cutoff_hour || "22"}
                    onChange={(e) => {
                      const updated = { ...pricing, rivera_night_cutoff_hour: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  <span className="text-xs font-bold text-ink-muted shrink-0">WIB</span>
                </div>
              </div>

              <div className="bg-canvas border border-hairline p-3 rounded-xl space-y-1.5 shadow-xs">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-500" />
                  <span className="text-xs font-bold text-ink">Cut-off Close List 3B Slow</span>
                </div>
                <p className="text-[10px] text-ink-muted leading-tight">
                  Jadwal auto-story & cut-off antrean kloter hari ini (Default: 15:00 WIB).
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    type="text"
                    placeholder="15:00"
                    value={pricing.rivera_slow_cutoff_time || "15:00"}
                    onChange={(e) => {
                      const updated = { ...pricing, rivera_slow_cutoff_time: e.target.value };
                      setPricing(updated);
                      autoSavePricing(updated);
                    }}
                  />
                  <span className="text-xs font-bold text-ink-muted shrink-0">WIB</span>
                </div>
              </div>
            </div>

            {/* Status Live Server Rivera Saat Ini */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-hairline space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-ink flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Status Live Rivera Saat Ini di Database:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const updated = {
                      ...pricing,
                      rivera_fast_realtime_status: "auto",
                      rivera_1b_realtime_status: "auto"
                    };
                    setPricing(updated);
                    autoSavePricing(updated, true);
                    Swal.fire({ title: "Direset", text: "Status real-time kembali ke mode Auto.", timer: 1200, showConfirmButton: false });
                  }}
                  className="text-[10px] font-bold text-primary hover:underline"
                >
                  Reset ke Auto
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center justify-between p-2 rounded-lg bg-canvas border border-hairline">
                  <span className="text-ink-muted font-medium">3B SF Fast:</span>
                  <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                    pricing.rivera_fast_realtime_status === "open"
                      ? "bg-emerald-500/10 text-emerald-600"
                      : pricing.rivera_fast_realtime_status === "closed"
                      ? "bg-rose-500/10 text-rose-600"
                      : "bg-blue-500/10 text-blue-600"
                  }`}>
                    {(pricing.rivera_fast_realtime_status || "auto").toUpperCase()}
                  </span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-lg bg-canvas border border-hairline">
                  <span className="text-ink-muted font-medium">1B Digipos:</span>
                  <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                    pricing.rivera_1b_realtime_status === "open"
                      ? "bg-emerald-500/10 text-emerald-600"
                      : pricing.rivera_1b_realtime_status === "closed"
                      ? "bg-rose-500/10 text-rose-600"
                      : "bg-blue-500/10 text-blue-600"
                  }`}>
                    {(pricing.rivera_1b_realtime_status || "auto").toUpperCase()}
                  </span>
                </div>
              </div>
            </div>
          </Card>

          {/* Daftar Paket Durasi IMEI */}
          <Card glass className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <div>
                <h3 className="text-sm font-bold text-ink">Daftar Paket Durasi IMEI</h3>
                <p className="text-xs text-ink-muted mt-0.5">Kelola pilihan masa aktif garansi sinyal dan harga.</p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary">
                {imeiPackages.length} Paket
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {imeiPackages.length === 0 ? (
                <div className="col-span-2 text-center py-8 border border-dashed rounded-xl text-ink-muted text-xs">
                  Belum ada paket durasi. Tambahkan paket di formulir bawah.
                </div>
              ) : (
                imeiPackages.map((pkg) => {
                  let speeds: string[] = ["fast", "semi", "slow"];
                  if (pkg.allowed_speeds) {
                    try {
                      const parsed = typeof pkg.allowed_speeds === "string" ? JSON.parse(pkg.allowed_speeds) : pkg.allowed_speeds;
                      if (Array.isArray(parsed) && parsed.length > 0) speeds = parsed;
                    } catch (e) {}
                  }
                  const isVisible = pkg.isVisible === 1 || pkg.isVisible === true || pkg.isVisible === undefined;

                  let spPrices: any = {};
                  if (pkg.speed_prices) {
                    try {
                      spPrices = typeof pkg.speed_prices === "string" ? JSON.parse(pkg.speed_prices) : pkg.speed_prices;
                    } catch (e) {}
                  }

                  return (
                    <div
                      key={pkg.id}
                      className="p-3.5 border border-hairline rounded-xl flex flex-col justify-between bg-canvas shadow-xs hover:border-primary/40 transition-all space-y-2.5"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="font-bold text-xs text-ink">{pkg.duration}</p>
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {speeds.map((s) => {
                              const val = spPrices[s];
                              return (
                                <span
                                  key={s}
                                  className="px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-bold border border-primary/20 flex items-center gap-1"
                                >
                                  <span>{s.toUpperCase()}:</span>
                                  <span>
                                    {val ? `Rp ${Number(val).toLocaleString("id-ID")}` : `Rp ${Number(pkg.price).toLocaleString("id-ID")}`}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                          {spPrices?.wholesale_enabled && (
                            <div className="mt-1.5 flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md border border-emerald-300/60 dark:border-emerald-800/40 w-fit">
                              <Tag className="w-3 h-3" />
                              <span>Harga Reseller &ge;{spPrices.wholesale_min_qty || 2} IMEI:
                                {spPrices.wholesale_prices?.fast ? ` Fast Rp ${Number(spPrices.wholesale_prices.fast).toLocaleString("id-ID")}` : ""}
                                {spPrices.wholesale_prices?.slow ? ` Slow Rp ${Number(spPrices.wholesale_prices.slow).toLocaleString("id-ID")}` : ""}
                              </span>
                            </div>
                          )}

                          {(() => {
                            const sellPrices = Object.entries(spPrices || {})
                              .filter(([k, v]) => !k.startsWith("wholesale_") && typeof v !== "boolean" && Number(v) > 0)
                              .map(([, v]) => Number(v));
                            const sellPrice = sellPrices.length ? Math.min(...sellPrices) : Number(pkg.price || 0);
                            const draftVal = modalDraft[pkg.id] !== undefined ? modalDraft[pkg.id] : String(pkg.modal_price ?? pkg.modalPrice ?? "");
                            const modalNum = Number(draftVal.replace(/[^0-9]/g, ""));
                            const profit = draftVal === "" ? null : sellPrice - modalNum;
                            const lowMargin = profit !== null && profit < 20000;
                            return (
                              <div className="mt-2 pt-2 border-t border-hairline space-y-1">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-bold text-ink-muted">Harga modal</span>
                                    <span className="text-[10px] text-ink-muted">Rp</span>
                                    <input
                                      inputMode="numeric"
                                      value={draftVal}
                                      onChange={(e) => setModalDraft((prev) => ({ ...prev, [pkg.id]: e.target.value.replace(/[^0-9]/g, "") }))}
                                      onKeyDown={(e) => { if (e.key === "Enter") saveModalPrice(pkg); }}
                                      placeholder="belum diisi"
                                      className="w-20 px-2 py-1 rounded-lg border border-hairline bg-canvas text-[11px] font-bold text-ink outline-none focus:border-primary"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => saveModalPrice(pkg)}
                                      disabled={savingModalId === pkg.id || (pkg.modal_price ?? pkg.modalPrice ?? "") === (draftVal === "" ? "" : Number(draftVal))}
                                      className="px-2 py-1 rounded-lg bg-primary/10 text-primary text-[10px] font-bold border border-primary/30 disabled:opacity-40"
                                    >
                                      {savingModalId === pkg.id ? "Menyimpan…" : "Simpan"}
                                    </button>
                                  </div>
                                  <span className={`text-[10px] font-bold ${profit === null ? "text-ink-muted" : lowMargin ? "text-amber-600" : "text-emerald-600"}`}>
                                    {profit === null ? "Untung: —" : `Untung Rp ${profit.toLocaleString("id-ID")}`}
                                  </span>
                                </div>
                                <p className="text-[9px] leading-snug text-ink-muted">
                                  Kalau untung di bawah Rp20.000, voucher ulasan Rp5.000 tidak diterbitkan.
                                </p>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleToggleImeiPkg(pkg)}
                            className={`px-2 py-0.5 text-[10px] font-bold rounded-full transition-all ${
                              isVisible
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {isVisible ? "Aktif" : "Hidden"}
                          </button>
                          {pkg.is_open_now === false ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/10 text-amber-600 border border-amber-300">
                              Tutup
                            </span>
                          ) : pkg.open_hour !== null && pkg.open_hour !== undefined && pkg.open_hour !== pkg.close_hour ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-primary/10 text-primary border border-primary/30">
                              {String(pkg.open_hour).padStart(2, "0")}–{String(pkg.close_hour).padStart(2, "0")} WIB
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              let spObj: any = { fast: "", semi: "", slow: "" };
                              if (pkg.speed_prices) {
                                try {
                                  const parsed = typeof pkg.speed_prices === "string" ? JSON.parse(pkg.speed_prices) : pkg.speed_prices;
                                  if (parsed && typeof parsed === "object") {
                                    spObj = {
                                      fast: parsed.fast !== undefined ? String(parsed.fast) : "",
                                      semi: parsed.semi !== undefined ? String(parsed.semi) : "",
                                      slow: parsed.slow !== undefined ? String(parsed.slow) : "",
                                    };
                                  }
                                } catch (e) {}
                              }
                              if (!spObj.fast && !spObj.semi && !spObj.slow && pkg.price) {
                                speeds.forEach((s: string) => {
                                  spObj[s] = String(pkg.price);
                                });
                              }
                              let wsEnabled = false;
                              let wsMinQty = 2;
                              let wsPrices: any = { fast: "", semi: "", slow: "" };
                              let wsNote = "";
                              if (pkg.speed_prices) {
                                try {
                                  const parsed = typeof pkg.speed_prices === "string" ? JSON.parse(pkg.speed_prices) : pkg.speed_prices;
                                  if (parsed && typeof parsed === "object") {
                                    wsEnabled = Boolean(parsed.wholesale_enabled);
                                    wsMinQty = Number(parsed.wholesale_min_qty) || 2;
                                    if (parsed.wholesale_prices && typeof parsed.wholesale_prices === "object") {
                                      wsPrices = {
                                        fast: parsed.wholesale_prices.fast !== undefined ? String(parsed.wholesale_prices.fast) : "",
                                        semi: parsed.wholesale_prices.semi !== undefined ? String(parsed.wholesale_prices.semi) : "",
                                        slow: parsed.wholesale_prices.slow !== undefined ? String(parsed.wholesale_prices.slow) : "",
                                      };
                                    }
                                    wsNote = String(parsed.wholesale_promo_note || "");
                                  }
                                } catch (e) {}
                              }
                              setEditingPkg({
                                ...pkg,
                                allowed_speeds: speeds,
                                speed_prices: spObj,
                                open_hour: pkg.open_hour === null || pkg.open_hour === undefined ? "" : String(pkg.open_hour),
                                close_hour: pkg.close_hour === null || pkg.close_hour === undefined ? "" : String(pkg.close_hour),
                                wholesale_enabled: wsEnabled,
                                wholesale_min_qty: wsMinQty,
                                wholesale_prices: wsPrices,
                                wholesale_promo_note: wsNote,
                              });
                              setSendWaBroadcast(false);
                            }}
                            className="p-1 text-primary hover:bg-primary/10 rounded-lg"
                            title="Edit paket"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteImeiPkg(pkg)}
                            className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg"
                            title="Hapus paket"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Form Tambah Paket Baru */}
            <form onSubmit={handleCreateImeiPkg} className="p-4 rounded-xl bg-parchment/40 border border-hairline space-y-3 pt-3">
              <h4 className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-primary" />
                Tambah Paket Durasi Baru
              </h4>

              <Input
                label="Durasi Paket (Contoh: 1 Bulan, 3 Bulan, 1 Tahun, Permanen)"
                placeholder="Contoh: 3 Bulan (Masa Aktif Sinyal)"
                value={newImeiPkg.duration}
                onChange={(e) => setNewImeiPkg({ ...newImeiPkg, duration: e.target.value })}
                required
              />

              <div className="p-3 rounded-xl border border-hairline bg-canvas space-y-2">
                <label className="text-[11px] font-bold text-ink/80 block">Jam Tersedia Produk (WIB)</label>
                <p className="text-[10px] text-ink-muted leading-snug">
                  Produk hanya bisa dibeli pada rentang jam ini. Kosongkan keduanya untuk buka 24 jam.
                </p>
                <div className="flex items-center gap-2">
                  <select
                    value={newImeiPkg.open_hour}
                    onChange={(e) => setNewImeiPkg({ ...newImeiPkg, open_hour: e.target.value })}
                    className="flex-1 px-2.5 py-2 rounded-lg border border-hairline bg-canvas text-xs font-bold text-ink outline-none focus:border-primary"
                  >
                    <option value="">Buka 24 jam</option>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                    ))}
                  </select>
                  <span className="text-xs text-ink-muted font-bold">sampai</span>
                  <select
                    value={newImeiPkg.close_hour}
                    onChange={(e) => setNewImeiPkg({ ...newImeiPkg, close_hour: e.target.value })}
                    className="flex-1 px-2.5 py-2 rounded-lg border border-hairline bg-canvas text-xs font-bold text-ink outline-none focus:border-primary"
                  >
                    <option value="">Buka 24 jam</option>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  { id: "fast", label: "Fast", desc: "Prioritas Kilat" },
                  { id: "semi", label: "Semi Fast", desc: "Estimasi Sedang" },
                  { id: "slow", label: "Slow", desc: "Paling Hemat" },
                ].map((speed) => {
                  const isSelected = (newImeiPkg.allowed_speeds || []).includes(speed.id);
                  return (
                    <div
                      key={speed.id}
                      className={`p-3 rounded-xl border transition-all ${
                        isSelected ? "border-primary/50 bg-primary/5 ring-1 ring-primary/30" : "border-hairline bg-canvas opacity-70"
                      }`}
                    >
                      <label className="flex items-center gap-2 cursor-pointer select-none mb-1.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            const current = newImeiPkg.allowed_speeds || [];
                            if (!e.target.checked) {
                              if (current.length === 1) {
                                return Swal.fire({ title: "Info", text: "Minimal harus memilih 1 kecepatan pengerjaan." });
                              }
                              setNewImeiPkg({ ...newImeiPkg, allowed_speeds: current.filter((s) => s !== speed.id) });
                            } else {
                              setNewImeiPkg({ ...newImeiPkg, allowed_speeds: [...current, speed.id] });
                            }
                          }}
                          className="w-4 h-4 rounded text-primary"
                        />
                        <span className="font-bold text-xs text-ink">{speed.label}</span>
                      </label>

                      <Input
                        label={`Harga ${speed.label} (Rp)`}
                        type="number"
                        disabled={!isSelected}
                        placeholder={isSelected ? "150000" : "Non-aktif"}
                        value={newImeiPkg.speed_prices?.[speed.id as "fast" | "semi" | "slow"] || ""}
                        onChange={(e) => {
                          setNewImeiPkg({
                            ...newImeiPkg,
                            speed_prices: {
                              ...newImeiPkg.speed_prices,
                              [speed.id]: e.target.value,
                            },
                          });
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Pengaturan Harga Grosir / Multi-IMEI */}
              <div className="p-3.5 rounded-xl border border-hairline bg-parchment/40 space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-emerald-600" />
                    <div>
                      <span className="font-bold text-xs text-ink block">Harga Reseller Multi-IMEI</span>
                      <span className="text-[10px] text-ink-muted">Diskon untuk pesanan minimal 2 IMEI (multi-perangkat)</span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={newImeiPkg.wholesale_enabled}
                    onChange={(e) => setNewImeiPkg({ ...newImeiPkg, wholesale_enabled: e.target.checked })}
                    className="w-4 h-4 rounded text-primary focus:ring-0 cursor-pointer"
                  />
                </label>

                {newImeiPkg.wholesale_enabled && (
                  <div className="space-y-3 pt-2 border-t border-hairline/60">
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs font-semibold text-ink">Minimal Pembelian:</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="2"
                          value={newImeiPkg.wholesale_min_qty}
                          onChange={(e) => setNewImeiPkg({ ...newImeiPkg, wholesale_min_qty: parseInt(e.target.value) || 2 })}
                          className="w-20 px-2 py-1 rounded-lg border border-hairline bg-canvas text-xs font-bold text-center outline-none focus:border-primary"
                        />
                        <span className="text-xs text-ink-muted font-bold">IMEI</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-ink">Harga Reseller Satuan (Rp/IMEI):</p>
                      <div className="grid grid-cols-3 gap-2">
                        {SPEED_TIERS.map((s) => (
                          <div key={s.id} className="space-y-1">
                            <label className="text-[10px] font-bold text-ink-muted">{s.label}</label>
                            <input
                              type="number"
                              placeholder="Cth: 160000"
                              value={newImeiPkg.wholesale_prices?.[s.id as "fast" | "semi" | "slow"] || ""}
                              onChange={(e) =>
                                setNewImeiPkg({
                                  ...newImeiPkg,
                                  wholesale_prices: {
                                    ...newImeiPkg.wholesale_prices,
                                    [s.id]: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-hairline bg-canvas text-xs font-bold outline-none focus:border-primary"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <input
                        type="text"
                        placeholder="Catatan promo (cth: Hemat Rp 50.000 untuk 2 IMEI Fast)"
                        value={newImeiPkg.wholesale_promo_note}
                        onChange={(e) => setNewImeiPkg({ ...newImeiPkg, wholesale_promo_note: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                )}
              </div>

              <Button type="submit" isLoading={savingImeiPkg} className="w-full text-xs font-bold h-10 gap-1.5">
                <Plus className="w-4 h-4" />
                Simpan Paket Baru
              </Button>
            </form>
          </Card>
        </div>

        {/* Kolom Kanan: Layanan CEIR & Server Pusat (CEIR, Bea Cukai, Barcode) */}
        <div className="lg:col-span-6 space-y-6">
          <Card glass className="p-5 space-y-4">
            <div className="flex justify-between items-start flex-wrap gap-2 border-b border-hairline pb-3">
              <div>
                <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                  <Server className="w-4 h-4 text-primary" />
                  Layanan CEIR & Server Pusat
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">Atur harga jual dan visibilitas cek database CEIR, Bea Cukai, & Barcode.</p>
              </div>
            </div>

            {/* Panel Kontrol Mode Pemeliharaan CEIR */}
            <div className="p-4 rounded-2xl border border-hairline bg-canvas/60 space-y-3.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-ink">Mode Pemeliharaan CEIR</h4>
                    <p className="text-[11px] text-ink-muted">Kontrol operasional otomatis & manual layanan CEIR</p>
                  </div>
                </div>

                {/* Status Live Indicator Badge */}
                <div className="flex items-center gap-2">
                  {ceirMaintenance?.isMaintenance ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                      </span>
                      Maintenance Aktif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Layanan Normal
                    </span>
                  )}
                </div>
              </div>

              {/* Info Badges: Saldo Ceirgo Admin vs Minimal Modal Produk */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl border border-hairline bg-canvas flex flex-col gap-0.5">
                  <span className="text-[10px] text-ink-muted font-medium">Saldo Ceirgo Admin (Live)</span>
                  <span className="text-xs font-mono font-bold text-ink">
                    Rp {Number(ceirMaintenance?.ceirgoBalance ?? 0).toLocaleString("id-ID")}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl border border-hairline bg-canvas flex flex-col gap-0.5">
                  <span className="text-[10px] text-ink-muted font-medium">Batas Modal Minimum</span>
                  <span className="text-xs font-mono font-bold text-primary">
                    Rp {Number(ceirMaintenance?.minRequiredBalance ?? 0).toLocaleString("id-ID")}
                  </span>
                </div>
              </div>

              {ceirMaintenance?.reason && (
                <p className="text-[11px] text-ink-muted bg-parchment/60 p-2.5 rounded-xl border border-hairline leading-relaxed">
                  <span className="font-semibold text-ink">Keterangan:</span> {ceirMaintenance.reason}
                </p>
              )}

              {/* 3 Opsi Mode: Otomatis, Paksa Maintenance (ON), Layanan Normal (OFF) */}
              <div className="space-y-1.5 pt-0.5">
                <span className="text-[11px] font-semibold text-ink">Pilihan Mode Pemeliharaan:</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {/* Opsi 1: Otomatis */}
                  <button
                    type="button"
                    disabled={updatingCeirMode}
                    onClick={() => handleUpdateCeirMode("auto")}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      (ceirMaintenance?.mode || "auto") === "auto"
                        ? "border-primary bg-primary/10 text-primary font-bold shadow-xs ring-1 ring-primary"
                        : "border-hairline bg-canvas hover:bg-parchment text-ink"
                    } ${updatingCeirMode ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between">
                      <span>Otomatis</span>
                      {(ceirMaintenance?.mode || "auto") === "auto" && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <p className="text-[10px] text-ink-muted mt-1 leading-snug">
                      Auto aktif jika saldo &lt; modal min
                    </p>
                  </button>

                  {/* Opsi 2: Paksa Maintenance (ON) */}
                  <button
                    type="button"
                    disabled={updatingCeirMode}
                    onClick={() => handleUpdateCeirMode("manual_on")}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      ceirMaintenance?.mode === "manual_on"
                        ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-bold shadow-xs ring-1 ring-amber-500"
                        : "border-hairline bg-canvas hover:bg-parchment text-ink"
                    } ${updatingCeirMode ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between">
                      <span>Paksa (ON)</span>
                      {ceirMaintenance?.mode === "manual_on" && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <p className="text-[10px] text-ink-muted mt-1 leading-snug">
                      Kunci maintenance manual
                    </p>
                  </button>

                  {/* Opsi 3: Layanan Normal (OFF) */}
                  <button
                    type="button"
                    disabled={updatingCeirMode}
                    onClick={() => handleUpdateCeirMode("manual_off")}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      ceirMaintenance?.mode === "manual_off"
                        ? "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold shadow-xs ring-1 ring-emerald-500"
                        : "border-hairline bg-canvas hover:bg-parchment text-ink"
                    } ${updatingCeirMode ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between">
                      <span>Normal (OFF)</span>
                      {ceirMaintenance?.mode === "manual_off" && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <p className="text-[10px] text-ink-muted mt-1 leading-snug">
                      Buka layanan terlepas saldo
                    </p>
                  </button>
                </div>
              </div>
            </div>

            {/* Category 1: Cek Database Server */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink">Cek Database & Layanan CEIR</span>
                <span className="text-[10px] bg-primary/10 text-primary font-semibold px-2 py-0.5 rounded-full">
                  {ceirgoServices.filter((s) => !/barcode|create/i.test(`${s.code} ${s.name}`) && ceirgoDisplayCodes.has(s.code)).length} Aktif
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ceirgoServices
                  .filter((s) => !/barcode|create/i.test(`${s.code} ${s.name}`))
                  .map((svc) => (
                    <div
                      key={svc.code}
                      className={`bg-canvas border p-3 rounded-xl flex flex-col gap-2.5 ${
                        ceirgoDisplayCodes.has(svc.code) ? "border-primary ring-1 ring-primary/30" : "border-hairline opacity-75"
                      }`}
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="font-bold text-ink text-xs">{ceirgoCustomNames[svc.code] || svc.customName || svc.name}</p>
                          <p className="text-[10px] text-primary font-mono">{svc.code} {svc.name !== (ceirgoCustomNames[svc.code] || svc.name) ? `(${svc.name})` : ""}</p>
                          <p className="text-[11px] text-ink-muted mt-0.5">Modal: Rp {Number(svc.modalPrice || 0).toLocaleString("id-ID")}</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={ceirgoDisplayCodes.has(svc.code)}
                            onChange={(e) => {
                              const newSet = new Set(ceirgoDisplayCodes);
                              if (e.target.checked) newSet.add(svc.code);
                              else newSet.delete(svc.code);
                              setCeirgoDisplayCodes(newSet);
                            }}
                          />
                          <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary"></div>
                        </label>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-ink-muted">Nama Tampilan Produk</label>
                        <input
                          type="text"
                          value={ceirgoCustomNames[svc.code] ?? (svc.customName || svc.name)}
                          onChange={(e) => setCeirgoCustomNames({ ...ceirgoCustomNames, [svc.code]: e.target.value })}
                          placeholder={svc.name}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas text-xs font-semibold text-ink outline-none focus:border-primary"
                        />
                      </div>
                      <Input
                        label="Harga Jual (Rp)"
                        type="number"
                        value={ceirgoPricing[svc.code] ?? svc.modalPrice}
                        onChange={(e) => setCeirgoPricing({ ...ceirgoPricing, [svc.code]: parseInt(e.target.value) || 0 })}
                      />
                    </div>
                  ))}
              </div>
            </div>

            {/* Category 2: Generator Barcode Device */}
            <div className="space-y-3 pt-3 border-t border-hairline">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink">Generator Barcode Device</span>
                <span className="text-[10px] bg-purple-500/10 text-purple-600 font-semibold px-2 py-0.5 rounded-full">
                  {ceirgoServices.filter((s) => /barcode|create/i.test(`${s.code} ${s.name}`) && ceirgoDisplayCodes.has(s.code)).length} Aktif
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ceirgoServices
                  .filter((s) => /barcode|create/i.test(`${s.code} ${s.name}`))
                  .map((svc) => (
                    <div
                      key={svc.code}
                      className={`bg-canvas border p-3 rounded-xl flex flex-col gap-2.5 ${
                        ceirgoDisplayCodes.has(svc.code) ? "border-primary ring-1 ring-primary/30" : "border-hairline opacity-75"
                      }`}
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="font-bold text-ink text-xs">{ceirgoCustomNames[svc.code] || svc.customName || svc.name}</p>
                          <p className="text-[10px] text-purple-600 font-mono">{svc.code} {svc.name !== (ceirgoCustomNames[svc.code] || svc.name) ? `(${svc.name})` : ""}</p>
                          <p className="text-[11px] text-ink-muted mt-0.5">Modal: Rp {Number(svc.modalPrice || 0).toLocaleString("id-ID")}</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={ceirgoDisplayCodes.has(svc.code)}
                            onChange={(e) => {
                              const newSet = new Set(ceirgoDisplayCodes);
                              if (e.target.checked) newSet.add(svc.code);
                              else newSet.delete(svc.code);
                              setCeirgoDisplayCodes(newSet);
                            }}
                          />
                          <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary"></div>
                        </label>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-ink-muted">Nama Tampilan Produk</label>
                        <input
                          type="text"
                          value={ceirgoCustomNames[svc.code] ?? (svc.customName || svc.name)}
                          onChange={(e) => setCeirgoCustomNames({ ...ceirgoCustomNames, [svc.code]: e.target.value })}
                          placeholder={svc.name}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas text-xs font-semibold text-ink outline-none focus:border-primary"
                        />
                      </div>
                      <Input
                        label="Harga Jual (Rp)"
                        type="number"
                        value={ceirgoPricing[svc.code] ?? svc.modalPrice}
                        onChange={(e) => setCeirgoPricing({ ...ceirgoPricing, [svc.code]: parseInt(e.target.value) || 0 })}
                      />
                    </div>
                  ))}
              </div>
            </div>

            <Button
              onClick={async () => {
                try {
                  const allActive = Array.from(ceirgoDisplayCodes);
                  const cekCeir = allActive.filter((c) => !/barcode|create/i.test(c));
                  const barcode = allActive.filter((c) => /barcode|create/i.test(c));

                  await fetch("/api/admin/ceirgo-display-settings", {
                    method: "PUT",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ cekCeir, barcode }),
                  });
                  await fetch("/api/admin/ceirgo-pricing", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(ceirgoPricing),
                  });
                  const res = await fetch("/api/admin/ceirgo-custom-names", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(ceirgoCustomNames),
                  });
                  if (res.ok) {
                    Swal.fire({ title: "Sukses", text: "Nama produk, harga, dan tampilan layanan pusat berhasil disimpan.", timer: 1500, showConfirmButton: false });
                    loadData();
                  }
                } catch (e) {
                  Swal.fire({ title: "Error", text: "Gagal menyimpan pengaturan layanan." });
                }
              }}
              className="w-full text-xs font-bold h-10"
            >
              Simpan Pengaturan Layanan Pusat
            </Button>
          </Card>
        </div>
      </div>

      {/* Modal Edit Paket IMEI */}
      {editingPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-canvas border border-hairline w-full max-w-lg rounded-2xl shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h3 className="font-bold text-sm text-ink">Edit Durasi & Harga Paket IMEI</h3>
              <button
                type="button"
                onClick={() => setEditingPkg(null)}
                className="text-ink-muted hover:text-ink p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <Input
                label="Durasi Paket"
                value={editingPkg.duration}
                onChange={(e) => setEditingPkg({ ...editingPkg, duration: e.target.value })}
                required
              />

              <div className="space-y-2">
                <label className="font-bold text-ink block">Harga per Kecepatan:</label>
                <div className="space-y-2">
                  {[
                    { id: "fast", label: "Fast" },
                    { id: "semi", label: "Semi Fast" },
                    { id: "slow", label: "Slow" },
                  ].map((s) => {
                    const curSpeeds: string[] = editingPkg.allowed_speeds || [];
                    const isSel = curSpeeds.includes(s.id);
                    return (
                      <div key={s.id} className="flex items-center justify-between p-2.5 rounded-xl border border-hairline bg-parchment/30">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={(e) => {
                              if (!e.target.checked) {
                                if (curSpeeds.length === 1) return Swal.fire({ title: "Info", text: "Minimal harus 1 kecepatan aktif." });
                                setEditingPkg({ ...editingPkg, allowed_speeds: curSpeeds.filter((x) => x !== s.id) });
                              } else {
                                setEditingPkg({ ...editingPkg, allowed_speeds: [...curSpeeds, s.id] });
                              }
                            }}
                            className="w-4 h-4 rounded text-primary"
                          />
                          <span className="font-bold text-xs text-ink">{s.label}</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-ink-muted font-bold">Rp</span>
                          <input
                            type="number"
                            disabled={!isSel}
                            placeholder={isSel ? "Harga" : "Nonaktif"}
                            value={editingPkg.speed_prices?.[s.id] || ""}
                            onChange={(e) => {
                              setEditingPkg({
                                ...editingPkg,
                                speed_prices: {
                                  ...editingPkg.speed_prices,
                                  [s.id]: e.target.value,
                                },
                              });
                            }}
                            className={`w-32 px-2.5 py-1.5 rounded-lg border text-xs font-bold text-right outline-none ${
                              isSel ? "border-hairline bg-canvas text-ink focus:border-primary" : "border-hairline/40 bg-parchment/40 text-ink-muted cursor-not-allowed"
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Pengaturan Harga Grosir / Multi-IMEI di Edit Modal */}
              <div className="p-3.5 rounded-xl border border-hairline bg-parchment/40 space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-emerald-600" />
                    <div>
                      <span className="font-bold text-xs text-ink block">Harga Reseller Multi-IMEI</span>
                      <span className="text-[10px] text-ink-muted">Diskon untuk pesanan minimal 2 IMEI (multi-perangkat)</span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(editingPkg.wholesale_enabled)}
                    onChange={(e) => setEditingPkg({ ...editingPkg, wholesale_enabled: e.target.checked })}
                    className="w-4 h-4 rounded text-primary focus:ring-0 cursor-pointer"
                  />
                </label>

                {editingPkg.wholesale_enabled && (
                  <div className="space-y-3 pt-2 border-t border-hairline/60">
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-xs font-semibold text-ink">Minimal Pembelian:</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="2"
                          value={editingPkg.wholesale_min_qty || 2}
                          onChange={(e) => setEditingPkg({ ...editingPkg, wholesale_min_qty: parseInt(e.target.value) || 2 })}
                          className="w-20 px-2 py-1 rounded-lg border border-hairline bg-canvas text-xs font-bold text-center outline-none focus:border-primary"
                        />
                        <span className="text-xs text-ink-muted font-bold">IMEI</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-ink">Harga Reseller Satuan (Rp/IMEI):</p>
                      <div className="grid grid-cols-3 gap-2">
                        {SPEED_TIERS.map((s) => (
                          <div key={s.id} className="space-y-1">
                            <label className="text-[10px] font-bold text-ink-muted">{s.label}</label>
                            <input
                              type="number"
                              placeholder="Cth: 160000"
                              value={editingPkg.wholesale_prices?.[s.id] || ""}
                              onChange={(e) =>
                                setEditingPkg({
                                  ...editingPkg,
                                  wholesale_prices: {
                                    ...editingPkg.wholesale_prices,
                                    [s.id]: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-hairline bg-canvas text-xs font-bold outline-none focus:border-primary"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <input
                        type="text"
                        placeholder="Catatan promo (cth: Hemat Rp 50.000 untuk 2 IMEI Fast)"
                        value={editingPkg.wholesale_promo_note || ""}
                        onChange={(e) => setEditingPkg({ ...editingPkg, wholesale_promo_note: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas text-xs text-ink outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl border border-hairline bg-canvas space-y-2">
                <label className="text-[11px] font-bold text-ink/80 block">Jam Tersedia Produk (WIB)</label>
                <p className="text-[10px] text-ink-muted leading-snug">
                  Produk hanya bisa dibeli pada rentang jam ini. Kosongkan keduanya untuk buka 24 jam.
                </p>
                <div className="flex items-center gap-2">
                  <select
                    value={editingPkg.open_hour ?? ""}
                    onChange={(e) => setEditingPkg({ ...editingPkg, open_hour: e.target.value })}
                    className="flex-1 px-2.5 py-2 rounded-lg border border-hairline bg-canvas text-xs font-bold text-ink outline-none focus:border-primary"
                  >
                    <option value="">Buka 24 jam</option>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                    ))}
                  </select>
                  <span className="text-xs text-ink-muted font-bold">sampai</span>
                  <select
                    value={editingPkg.close_hour ?? ""}
                    onChange={(e) => setEditingPkg({ ...editingPkg, close_hour: e.target.value })}
                    className="flex-1 px-2.5 py-2 rounded-lg border border-hairline bg-canvas text-xs font-bold text-ink outline-none focus:border-primary"
                  >
                    <option value="">Buka 24 jam</option>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                    ))}
                  </select>
                </div>
                {editingPkg.open_hour !== "" && editingPkg.close_hour !== "" && editingPkg.open_hour !== editingPkg.close_hour && (
                  <p className="text-[10px] text-amber-600 font-medium">
                    {Number(editingPkg.open_hour) > Number(editingPkg.close_hour)
                      ? "Rentang ini melewati tengah malam (mis. 22:00–06:00)."
                      : `Tersedia ${String(editingPkg.open_hour).padStart(2, "0")}:00 – ${String(editingPkg.close_hour).padStart(2, "0")}:00 WIB.`}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="editPkgVisible"
                  checked={editingPkg.isVisible === 1 || editingPkg.isVisible === true}
                  onChange={(e) => setEditingPkg({ ...editingPkg, isVisible: e.target.checked ? 1 : 0 })}
                  className="rounded text-primary focus:ring-0 cursor-pointer"
                />
                <label htmlFor="editPkgVisible" className="font-bold text-ink select-none cursor-pointer">
                  Tampilkan paket ini ke pembeli (Aktif)
                </label>
              </div>

              <div className="flex items-start gap-2 pt-1">
                <input
                  type="checkbox"
                  id="editPkgSendWa"
                  checked={sendWaBroadcast}
                  onChange={(e) => setSendWaBroadcast(e.target.checked)}
                  className="rounded text-primary focus:ring-0 cursor-pointer mt-0.5"
                />
                <label htmlFor="editPkgSendWa" className="text-xs font-medium text-ink-muted select-none cursor-pointer leading-snug">
                  Kirim notifikasi WhatsApp harga baru ke semua pelanggan
                  <span className="block text-[10px] text-ink-muted/70 font-normal">Broadcast banner harga + rincian tarif. Centang hanya jika harga benar-benar berubah untuk hindari spam.</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
                <Button type="button" variant="ghost" onClick={() => setEditingPkg(null)} className="text-xs">
                  Batal
                </Button>
                <Button
                  type="button"
                  isLoading={savingImeiPkg}
                  onClick={async () => {
                    if (!editingPkg.duration?.trim()) {
                      return Swal.fire({ title: "Perhatian", text: "Isi durasi paket." });
                    }
                    const curSpeeds: string[] = editingPkg.allowed_speeds || [];
                    if (curSpeeds.length === 0) {
                      return Swal.fire({ title: "Perhatian", text: "Pilih minimal 1 kecepatan proses." });
                    }

                    const spPrices: Record<string, number> = {};
                    for (const sp of curSpeeds) {
                      const rawPrice = editingPkg.speed_prices?.[sp];
                      const num = parseInt(rawPrice || "");
                      if (!num || num <= 0) {
                        return Swal.fire({ title: "Perhatian", text: `Isi harga valid untuk opsi ${sp.toUpperCase()}` });
                      }
                      spPrices[sp] = num;
                    }

                    if (editingPkg.wholesale_enabled) {
                      (spPrices as any).wholesale_enabled = true;
                      (spPrices as any).wholesale_min_qty = Number(editingPkg.wholesale_min_qty) || 2;
                      const wsObj: Record<string, number> = {};
                      for (const sp of curSpeeds) {
                        const p = parseInt(editingPkg.wholesale_prices?.[sp] || "");
                        if (p > 0) wsObj[sp] = p;
                      }
                      (spPrices as any).wholesale_prices = wsObj;
                      (spPrices as any).wholesale_promo_note = editingPkg.wholesale_promo_note || "";
                    }

                    const minPrice = Math.min(...Object.values(spPrices).filter(v => typeof v === 'number' && v > 0) as number[]);

                    setSavingImeiPkg(true);
                    try {
                      const res = await fetch(`/api/admin/imei-packages/${editingPkg.id}`, {
                        method: "PUT",
                        credentials: "include",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          duration: editingPkg.duration.trim(),
                          price: minPrice,
                          isVisible: editingPkg.isVisible,
                          allowed_speeds: curSpeeds,
                          speed_prices: spPrices,
                          open_hour: editingPkg.open_hour === "" || editingPkg.open_hour === undefined || editingPkg.open_hour === null ? null : Number(editingPkg.open_hour),
                          close_hour: editingPkg.close_hour === "" || editingPkg.close_hour === undefined || editingPkg.close_hour === null ? null : Number(editingPkg.close_hour),
                          wholesale_enabled: Boolean(editingPkg.wholesale_enabled),
                          wholesale_min_qty: Number(editingPkg.wholesale_min_qty) || 2,
                          wholesale_prices: (spPrices as any).wholesale_prices || {},
                          wholesale_promo_note: editingPkg.wholesale_promo_note || "",
                          send_wa: sendWaBroadcast,
                        }),
                      });
                      const d = await res.json();
                      if (d.status) {
                        Swal.fire({ title: "Berhasil", text: "Paket berhasil diperbarui.", timer: 1500, showConfirmButton: false });
                        setEditingPkg(null);
                        loadData();
                      } else {
                        Swal.fire({ title: "Gagal", text: d.message || "Gagal memperbarui paket." });
                      }
                    } catch (e) {
                      Swal.fire({ title: "Error", text: "Gagal menghubungi server." });
                    } finally {
                      setSavingImeiPkg(false);
                    }
                  }}
                  className="text-xs font-bold"
                >
                  Simpan Perubahan
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
