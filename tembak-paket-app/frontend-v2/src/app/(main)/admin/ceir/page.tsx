"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import Swal from "@/lib/sweetalert";
import { ScanBarcode, RotateCw, ShieldCheck, Check, ExternalLink, Search } from "lucide-react";

// Label bawaan per kode layanan CeirGO. Nama ini hanya untuk ditampilkan di panel admin;
// nama yang tampil ke pelanggan tetap diambil dari customNames.
const CODE_LABELS: Record<string, string> = {
  cek_imei: "Cek Status CEIR",
  cek_imei_beacukai: "Cek IMEI Bea Cukai",
  cek_history_imei: "Cek Riwayat IMEI",
  cek_validity: "Cek Masa Aktif",
  cek_digi: "Cek Digi",
  cek_sf: "Cek SF",
  create_barcode: "Barcode (Umum)",
  create_barcode_samsung: "Barcode Samsung",
  create_barcode_redmi: "Barcode Redmi",
  create_barcode_ios26: "Barcode iOS 26",
};

const CODE_ORDER = Object.keys(CODE_LABELS);

const isBarcodeCode = (code: string) => /barcode|create/i.test(code);

const MAINTENANCE_MODES: { id: "auto" | "manual_on" | "manual_off"; label: string; hint: string; accent: string }[] = [
  { id: "auto", label: "Otomatis", hint: "Maintenance aktif sendiri kalau saldo CeirGO di bawah batas modal", accent: "primary" },
  { id: "manual_on", label: "Paksa Tutup (ON)", hint: "Kunci maintenance manual, layanan tidak bisa dipesan", accent: "amber" },
  { id: "manual_off", label: "Paksa Buka (OFF)", hint: "Layanan tetap dibuka meski saldo CeirGO menipis", accent: "emerald" },
];

export default function AdminCeirPage() {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingMode, setSavingMode] = useState(false);

  const [pricing, setPricing] = useState<Record<string, string>>({});
  const [cekCeirCodes, setCekCeirCodes] = useState<string[]>([]);
  const [barcodeCodes, setBarcodeCodes] = useState<string[]>([]);
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [maintenanceMode, setMaintenanceMode] = useState<"auto" | "manual_on" | "manual_off">("auto");

  const allCodes = useMemo(() => {
    const set = new Set<string>([
      ...Object.keys(pricing),
      ...cekCeirCodes,
      ...barcodeCodes,
      ...Object.keys(customNames),
    ]);
    const known = CODE_ORDER.filter((c) => set.has(c));
    const extras = Array.from(set).filter((c) => !CODE_ORDER.includes(c)).sort();
    return [...known, ...extras];
  }, [pricing, cekCeirCodes, barcodeCodes, customNames]);

  const cekCodes = allCodes.filter((c) => !isBarcodeCode(c));
  const barcodeList = allCodes.filter((c) => isBarcodeCode(c));

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/settings/ceir", { credentials: "include" });
      const d = await res.json().catch(() => null);
      const data = d?.data || d;
      if (d?.status && data) {
        const prc: Record<string, string> = {};
        for (const [code, value] of Object.entries(data.pricing || {})) {
          prc[code] = value == null ? "" : String(value);
        }
        setPricing(prc);
        setCekCeirCodes(Array.isArray(data.display?.cekCeir) ? data.display.cekCeir : []);
        setBarcodeCodes(Array.isArray(data.display?.barcode) ? data.display.barcode : []);
        setCustomNames(data.customNames && typeof data.customNames === "object" ? data.customNames : {});
        setMaintenanceMode((data.maintenanceMode as any) || "auto");
      } else {
        Swal.fire({ title: "Gagal Memuat", text: d?.message || "Pengaturan CEIR tidak bisa dibaca." });
      }
    } catch (e) {
      Swal.fire({ title: "Error", text: "Gagal menghubungi server." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const toggleCode = (code: string, checked: boolean) => {
    if (isBarcodeCode(code)) {
      setBarcodeCodes((prev) => (checked ? Array.from(new Set([...prev, code])) : prev.filter((c) => c !== code)));
    } else {
      setCekCeirCodes((prev) => (checked ? Array.from(new Set([...prev, code])) : prev.filter((c) => c !== code)));
    }
  };

  const isShown = (code: string) => (isBarcodeCode(code) ? barcodeCodes : cekCeirCodes).includes(code);

  const buildPayload = (mode: "auto" | "manual_on" | "manual_off") => ({
    pricing,
    display: { cekCeir: cekCeirCodes, barcode: barcodeCodes },
    customNames,
    maintenanceMode: mode,
  });

  const handleSave = async () => {
    // Jangan menimpa pengaturan di server dengan form kosong saat pemuatan gagal.
    if (allCodes.length === 0) {
      Swal.fire({ title: "Data Belum Siap", text: "Muat ulang dulu pengaturan CEIR sebelum menyimpan." });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings/ceir", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(maintenanceMode)),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.status) {
        Swal.fire({
          title: "Tersimpan",
          text: d.message || "Pengaturan layanan CEIR berhasil disimpan.",
          timer: 1600,
          showConfirmButton: false,
        });
        loadData();
      } else {
        const ignored = Array.isArray(d?.ignored) && d.ignored.length ? ` (diabaikan: ${d.ignored.join(", ")})` : "";
        Swal.fire({ title: "Gagal Menyimpan", text: `${d?.message || "Periksa kembali harga yang diisi."}${ignored}` });
      }
    } catch (e) {
      Swal.fire({ title: "Error", text: "Gagal menghubungi server." });
    } finally {
      setSaving(false);
    }
  };

  const handleChangeMode = async (mode: "auto" | "manual_on" | "manual_off") => {
    const previous = maintenanceMode;
    setMaintenanceMode(mode);
    setSavingMode(true);
    try {
      const res = await fetch("/api/admin/settings/ceir", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(mode)),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.status) throw new Error(d?.message || "Gagal mengubah mode maintenance.");
      Swal.fire({
        toast: true,
        position: "top-end",
        icon: "success",
        title: d.message || "Mode maintenance CEIR diubah.",
        showConfirmButton: false,
        timer: 2000,
      });
    } catch (err: any) {
      setMaintenanceMode(previous);
      Swal.fire({ icon: "error", title: "Gagal", text: err.message || "Mode maintenance tidak tersimpan." });
    } finally {
      setSavingMode(false);
    }
  };

  const renderServiceRow = (code: string) => {
    const barcode = isBarcodeCode(code);
    const shown = isShown(code);
    const label = customNames[code] || CODE_LABELS[code] || code;
    return (
      <div
        key={code}
        className={`bg-canvas border p-3 rounded-xl flex flex-col gap-2.5 ${
          shown
            ? barcode
              ? "border-purple-400 ring-1 ring-purple-300/50"
              : "border-primary ring-1 ring-primary/30"
            : "border-hairline opacity-75"
        }`}
      >
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0">
            <p className="font-bold text-ink text-xs truncate">{label}</p>
            <p className={`text-[10px] font-mono ${barcode ? "text-purple-600" : "text-primary"}`}>
              {code}
              {customNames[code] && customNames[code] !== CODE_LABELS[code] && CODE_LABELS[code]
                ? ` (${CODE_LABELS[code]})`
                : ""}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={shown}
              onChange={(e) => toggleCode(code, e.target.checked)}
            />
            <div className="w-8 h-4 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-primary"></div>
          </label>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-bold text-ink-muted">Nama Tampilan Produk</label>
          <input
            type="text"
            value={customNames[code] ?? ""}
            placeholder={CODE_LABELS[code] || code}
            onChange={(e) => setCustomNames({ ...customNames, [code]: e.target.value })}
            className="w-full px-2.5 py-1.5 rounded-lg border border-hairline bg-canvas text-xs font-semibold text-ink outline-none focus:border-primary"
          />
        </div>

        <Input
          label="Harga Jual (Rp)"
          type="text"
          inputMode="numeric"
          placeholder="4300"
          value={pricing[code] ?? ""}
          onChange={(e) => setPricing({ ...pricing, [code]: e.target.value })}
        />
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-2 border-b border-hairline">
        <div>
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            Layanan CEIR
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Harga jual, produk yang tampil, nama tampilan, dan mode maintenance layanan cek IMEI &amp; barcode CEIR.
            Pengaturan Add Roamer ada di menu <a href="/admin/imei" className="text-primary font-semibold hover:underline">Add Roamer</a>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/admin/settings"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-hairline bg-canvas text-xs font-semibold text-ink hover:border-primary/40"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Saldo &amp; Topup CeirGO
          </a>
          <Button size="sm" variant="outline" onClick={loadData} className="gap-1.5 text-xs">
            <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Segarkan
          </Button>
        </div>
      </div>

      <Card glass className="p-5 space-y-3.5">
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-hairline pb-3">
          <div>
            <h3 className="text-sm font-bold text-ink flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" />
              Mode Pemeliharaan CEIR
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">Kontrol operasional layanan CEIR secara otomatis atau manual.</p>
          </div>
          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
              maintenanceMode === "auto"
                ? "bg-primary/10 text-primary border-primary/30"
                : maintenanceMode === "manual_on"
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
            }`}
          >
            {maintenanceMode === "auto" ? "Otomatis" : maintenanceMode === "manual_on" ? "Maintenance ON" : "Normal OFF"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {MAINTENANCE_MODES.map((mode) => {
            const active = maintenanceMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                disabled={savingMode}
                onClick={() => handleChangeMode(mode.id)}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? "border-primary bg-primary/10 text-primary font-bold shadow-xs ring-1 ring-primary"
                    : "border-hairline bg-canvas hover:bg-parchment text-ink"
                } ${savingMode ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                <div className="text-xs font-bold flex items-center justify-between">
                  <span>{mode.label}</span>
                  {active && <Check className="w-3.5 h-3.5" />}
                </div>
                <p className="text-[10px] text-ink-muted mt-1 leading-snug">{mode.hint}</p>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <Card glass className="p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-hairline pb-2.5">
            <h3 className="text-sm font-bold text-ink flex items-center gap-2">
              <Search className="w-4 h-4 text-primary" />
              Cek Database CEIR
            </h3>
            <span className="text-[10px] bg-primary/10 text-primary font-semibold px-2 py-0.5 rounded-full">
              {cekCodes.filter(isShown).length} Aktif
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {cekCodes.map(renderServiceRow)}
          </div>
        </Card>

        <Card glass className="p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-hairline pb-2.5">
            <h3 className="text-sm font-bold text-ink flex items-center gap-2">
              <ScanBarcode className="w-4 h-4 text-purple-600" />
              Generator Barcode Device
            </h3>
            <span className="text-[10px] bg-purple-500/10 text-purple-600 font-semibold px-2 py-0.5 rounded-full">
              {barcodeList.filter(isShown).length} Aktif
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {barcodeList.map(renderServiceRow)}
          </div>
        </Card>
      </div>

      <Button onClick={handleSave} isLoading={saving} className="w-full text-xs font-bold h-10">
        Simpan Pengaturan Layanan CEIR
      </Button>
    </div>
  );
}
