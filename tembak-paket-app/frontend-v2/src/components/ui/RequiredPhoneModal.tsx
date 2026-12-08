"use client";
import React, { useState, useEffect, useRef } from "react";
import { useApp } from "@/lib/store";
import { API_URL, safeJson } from "@/lib/api";
import Swal from "@/lib/sweetalert";
import { playPopSound } from "@/lib/soundFx";

/**
 * Kotak "Tautkan Nomor WhatsApp" (wajib setelah login kalau akun belum punya nomor).
 *
 * Alur dua langkah, mengikuti kontrak backend:
 *  1. POST /user/bind-phone/request-otp  { phone }                -> provider kirim OTP ke WhatsApp nomor itu
 *  2. POST /user/bind-phone              { phone, auth_id, otp }  -> nomor tersimpan sebagai verifiedPhone
 *
 * Aturan yang ditampilkan ke pengguna harus sama dengan server:
 *  - kode berlaku 10 menit
 *  - kirim ulang minimal 60 detik
 *  - salah 5 kali -> kode hangus, harus minta kode baru
 * Kode OTP tidak pernah ditampilkan di UI.
 */

const OTP_TTL_TEXT = "10 menit";
const RESEND_SECONDS = 60;

function normalizeWa(raw: string): string {
  let clean = raw.replace(/\D/g, "");
  if (clean.startsWith("62")) return clean;
  if (clean.startsWith("0")) return "62" + clean.substring(1);
  if (clean.startsWith("8")) return "62" + clean;
  return clean;
}

function prettyWa(clean: string): string {
  // 6281234567890 -> +62 812-3456-7890 (hanya untuk tampilan)
  if (!clean.startsWith("62")) return clean;
  const rest = clean.substring(2);
  if (rest.length < 7) return "+62 " + rest;
  const p1 = rest.slice(0, 3);
  const p2 = rest.slice(3, 7);
  const p3 = rest.slice(7);
  return "+62 " + p1 + "-" + p2 + (p3 ? "-" + p3 : "");
}

export default function RequiredPhoneModal() {
  const { user, setUser, loading } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [otp, setOtp] = useState("");
  const [authId, setAuthId] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [locked, setLocked] = useState(false);
  const codeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    // Only check once loading has finished and user is authenticated
    if (!loading && user) {
      const existingPhone = (user.verifiedPhone || user.phone || "").trim();
      // Check if phone number is empty or contains non-phone dummy placeholder
      const hasValidPhone = existingPhone.length >= 9 && !existingPhone.includes("@");
      if (!hasValidPhone) {
        setIsOpen(true);
      } else {
        setIsOpen(false);
      }
    } else {
      setIsOpen(false);
    }
  }, [user, loading]);

  // Hitung mundur kirim ulang (server juga menahan 60 detik)
  useEffect(() => {
    const t = setInterval(() => setCountdown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  // Fokus otomatis ke isian kode setelah kode terkirim
  useEffect(() => {
    if (step === "code") {
      const t = setTimeout(() => codeInputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  }, [step]);

  const cleanPhone = normalizeWa(phoneNumber);
  const phoneValid = /^628\d{7,12}$/.test(cleanPhone);

  const requestOtp = async () => {
    setErrorMsg("");
    setInfoMsg("");

    if (!phoneValid) {
      setErrorMsg("Format nomor WhatsApp tidak valid. Masukkan nomor HP aktif (contoh: 081234567890).");
      return;
    }

    setIsSubmitting(true);
    try {
      playPopSound();
      const res = await fetch(`${API_URL}/user/bind-phone/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ phone: cleanPhone }),
      });
      const data = await safeJson(res);

      if (data && data.status) {
        const newAuthId = data?.data?.auth_id || data?.auth_id || "";
        setAuthId(String(newAuthId || ""));
        setOtp("");
        setLocked(false);
        setStep("code");
        setCountdown(RESEND_SECONDS);
        setInfoMsg(
          newAuthId
            ? `Kode 6 digit sudah dikirim ke WhatsApp ${prettyWa(cleanPhone)}. Kode berlaku ${OTP_TTL_TEXT}. Periksa pesan masuk WhatsApp, bukan email.`
            : `Kode dikirim ke WhatsApp ${prettyWa(cleanPhone)}, tetapi sesi verifikasi belum lengkap. Coba tekan "Kirim Ulang" sebentar lagi.`
        );
      } else {
        // Pesan server ditampilkan apa adanya (400/429/500)
        if (res.status === 429 && data?.retryAfterSeconds) {
          setCountdown(Number(data.retryAfterSeconds) || RESEND_SECONDS);
        }
        setErrorMsg(data?.message || "Gagal mengirim kode verifikasi WhatsApp.");
      }
    } catch (err: any) {
      console.error("[RequiredPhoneModal] request-otp error:", err);
      setErrorMsg("Tidak dapat menghubungi server. Periksa koneksi Anda lalu coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    if (!/^\d{6}$/.test(otp)) {
      setErrorMsg("Kode verifikasi harus 6 digit angka.");
      return;
    }
    if (!authId) {
      setErrorMsg("Sesi verifikasi tidak ditemukan. Tekan \"Kirim Ulang\" untuk meminta kode baru.");
      return;
    }

    setIsSubmitting(true);
    try {
      playPopSound();
      const res = await fetch(`${API_URL}/user/bind-phone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ phone: cleanPhone, auth_id: authId, otp }),
      });
      const data = await safeJson(res);

      if (data && data.status) {
        if (data.user) {
          setUser(data.user);
        } else if (user) {
          setUser({ ...user, verifiedPhone: cleanPhone, phone: cleanPhone });
        }
        setIsOpen(false);
        setStep("phone");
        setOtp("");
        setAuthId("");

        await Swal.fire({
          icon: "success",
          title: "Nomor WhatsApp Terhubung!",
          text: "Nomor Anda berhasil diverifikasi & disimpan. Nota pembelian digital & notifikasi pengerjaan akan dikirimkan otomatis ke WhatsApp Anda.",
          confirmButtonColor: "#10b981",
          confirmButtonText: "Selesai",
        });
        return;
      }

      if (res.status === 429 && data?.locked) {
        // 5x salah: kode hangus, wajib minta kode baru
        setLocked(true);
        setOtp("");
        setErrorMsg(data?.message || "Kode hangus karena terlalu banyak percobaan. Silakan minta kode baru.");
      } else {
        setErrorMsg(data?.message || "Kode verifikasi salah.");
      }
    } catch (err: any) {
      console.error("[RequiredPhoneModal] bind-phone error:", err);
      setErrorMsg("Tidak dapat menghubungi server. Periksa koneksi Anda lalu coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-300">
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-gradient-to-b from-slate-900 to-slate-950 border border-emerald-500/30 rounded-2xl p-6 md:p-8 shadow-2xl shadow-emerald-950/50 text-white relative"
        style={{ animation: "scaleUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)" }}
      >
        {/* Glow ambient background effect */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-emerald-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-teal-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center text-center">
          {/* WhatsApp / Document Icon */}
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-400 p-0.5 shadow-lg shadow-emerald-500/25 mb-4 flex items-center justify-center">
            <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center">
              <svg
                className="w-8 h-8 text-emerald-400"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                <path d="M9 10h.01" />
                <path d="M15 10h.01" />
                <path d="M12 10h.01" />
              </svg>
            </div>
          </div>

          <span className="px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 mb-2">
            Wajib Dilengkapi
          </span>

          <h3 className="text-xl md:text-2xl font-bold tracking-tight text-white mb-2">
            Tautkan Nomor WhatsApp
          </h3>

          <p className="text-sm text-slate-300 leading-relaxed mb-5">
            Halo Kak <span className="text-emerald-400 font-semibold">{user?.name || "Pelanggan"}</span>!
            Agar Anda dapat <span className="text-white font-medium">menerima nota pembelian resmi</span> dan notifikasi status pengerjaan secara otomatis, mohon tautkan nomor WhatsApp aktif Anda.
          </p>

          {/* Indikator langkah */}
          <div className="w-full flex items-center gap-2 mb-5">
            <div className={`flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${step === "phone" ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" : "bg-slate-900/60 border-slate-700 text-slate-400"}`}>
              <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[10px]">1</span>
              Nomor WA
            </div>
            <div className={`flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${step === "code" ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" : "bg-slate-900/60 border-slate-700 text-slate-400"}`}>
              <span className="w-4 h-4 rounded-full bg-slate-700/60 text-slate-300 flex items-center justify-center text-[10px]">2</span>
              Kode WA
            </div>
          </div>

          {step === "phone" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                requestOtp();
              }}
              className="w-full text-left space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Nomor WhatsApp Aktif
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-sm font-semibold text-emerald-400 select-none">
                    +62
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={phoneNumber.startsWith("62") ? phoneNumber.slice(2) : (phoneNumber.startsWith("0") ? phoneNumber.slice(1) : phoneNumber)}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, "");
                      setPhoneNumber(val);
                      setErrorMsg("");
                    }}
                    placeholder="81234567890"
                    required
                    autoFocus
                    className="w-full pl-12 pr-4 py-3 bg-slate-900/90 border border-slate-700 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 rounded-xl text-white placeholder-slate-500 text-base font-medium outline-none transition-all"
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1">
                  <svg className="w-3.5 h-3.5 text-emerald-400 inline shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                  </svg>
                  Kode verifikasi dikirim lewat WhatsApp ke nomor ini.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-start gap-2">
                  <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <circle cx="12" cy="12" r="10" strokeWidth="2" />
                    <path strokeLinecap="round" strokeWidth="2" d="M12 8v4m0 4h.01" />
                  </svg>
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || !phoneNumber}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-semibold rounded-xl shadow-lg shadow-emerald-500/20 transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Mengirim kode...</span>
                  </>
                ) : (
                  <>
                    <span>Kirim Kode ke WhatsApp</span>
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="w-full text-left space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Kode 6 digit dari WhatsApp
                </label>
                <input
                  ref={codeInputRef}
                  type="tel"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, "").slice(0, 6);
                    setOtp(val);
                    setErrorMsg("");
                  }}
                  placeholder="••••••"
                  required
                  disabled={locked}
                  className="w-full px-4 py-3 bg-slate-900/90 border border-slate-700 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 rounded-xl text-white placeholder-slate-500 text-xl font-bold tracking-[0.5em] text-center outline-none transition-all disabled:opacity-50"
                />
                <p className="text-[11px] text-slate-400 mt-1.5">
                  Dikirim ke WhatsApp <span className="text-emerald-400 font-semibold">{prettyWa(cleanPhone)}</span>. Kode berlaku {OTP_TTL_TEXT}. Salah 5 kali, kode hangus dan harus minta kode baru.
                </p>
              </div>

              {infoMsg && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-start gap-2">
                  <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <circle cx="12" cy="12" r="10" strokeWidth="2" />
                    <path strokeLinecap="round" strokeWidth="2" d="M12 16v-4m0-4h.01" />
                  </svg>
                  <span>{infoMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-start gap-2">
                  <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <circle cx="12" cy="12" r="10" strokeWidth="2" />
                    <path strokeLinecap="round" strokeWidth="2" d="M12 8v4m0 4h.01" />
                  </svg>
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || otp.length !== 6 || locked}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-semibold rounded-xl shadow-lg shadow-emerald-500/20 transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Memverifikasi...</span>
                  </>
                ) : (
                  <>
                    <span>Verifikasi &amp; Simpan Nomor</span>
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </>
                )}
              </button>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep("phone");
                    setOtp("");
                    setAuthId("");
                    setErrorMsg("");
                    setInfoMsg("");
                    setLocked(false);
                  }}
                  className="text-[11px] font-semibold text-slate-400 hover:text-slate-200 underline underline-offset-2"
                >
                  Ganti nomor
                </button>
                <button
                  type="button"
                  onClick={requestOtp}
                  disabled={isSubmitting || countdown > 0}
                  className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 disabled:text-slate-500 disabled:no-underline underline underline-offset-2 disabled:cursor-not-allowed"
                >
                  {countdown > 0 ? `Kirim Ulang (${countdown}s)` : "Kirim Ulang Kode"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
