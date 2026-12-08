"use client";

import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

/**
 * Pemberitahuan versi baru.
 *
 * Dibuat seringkas mungkin supaya tidak menutupi konten:
 * - teks satu baris, tanpa emoji dan tanpa kalimat kedua
 * - di HP menempel di atas navigasi bawah (bukan mengambang di tengah konten)
 * - di desktop kecil di kiri bawah, tidak bertabrakan dengan banner notifikasi push
 * - z-40, jadi selalu di bawah modal/dialog
 * - tombol tutup diingat per versi, jadi tidak muncul lagi untuk build yang sama
 */
export function UpdateNotifier() {
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let stopped = false;

    async function checkVersion() {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok || stopped) return;
        const data = await res.json();
        const incoming = data.timestamp || data.version;
        if (!incoming) return;

        const stored = localStorage.getItem("app_build_version");
        if (!stored) {
          localStorage.setItem("app_build_version", String(incoming));
          return;
        }
        if (stored === String(incoming)) return;
        if (localStorage.getItem("app_build_dismissed") === String(incoming)) return;

        if (!stopped) setServerVersion(String(incoming));
      } catch (e) {}
    }

    // beri waktu halaman selesai dimuat dulu, lalu cek berkala (5 menit)
    const first = setTimeout(checkVersion, 4000);
    const interval = setInterval(checkVersion, 5 * 60 * 1000);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(interval);
    };
  }, []);

  if (!serverVersion || dismissed) return null;

  const dismiss = () => {
    try {
      localStorage.setItem("app_build_dismissed", serverVersion);
    } catch (e) {}
    setDismissed(true);
  };

  const reload = () => {
    try {
      localStorage.setItem("app_build_version", serverVersion);
      localStorage.removeItem("app_build_dismissed");
    } catch (e) {}
    window.location.reload();
  };

  return (
    <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-40 lg:inset-x-auto lg:bottom-6 lg:left-6">
      <div className="mx-auto flex max-w-3xl items-center gap-2 border-t border-blue-400/30 bg-blue-600/95 px-3 py-2 text-white backdrop-blur-xl sm:gap-3 sm:px-4 lg:mx-0 lg:w-auto lg:max-w-none lg:rounded-xl lg:border lg:shadow-lg lg:shadow-blue-900/25">
        <span className="min-w-0 flex-1 truncate text-[12px] font-semibold leading-tight sm:text-sm">
          Versi baru tersedia.
        </span>
        <button
          type="button"
          onClick={reload}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1 text-[11px] font-bold text-blue-700 transition hover:bg-blue-50 active:scale-95 cursor-pointer sm:text-xs"
        >
          <RefreshCw className="h-3 w-3" />
          <span>Muat ulang</span>
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 rounded-md p-1 text-blue-100 transition hover:bg-white/15 hover:text-white cursor-pointer"
          title="Tutup"
          aria-label="Tutup pemberitahuan versi baru"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
