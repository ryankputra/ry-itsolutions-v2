"use client";
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Swal from "@/lib/sweetalert";
import { safeJson } from "@/lib/api";
import { playCoinClaimSound, playPopSound } from "@/lib/soundFx";

// Hadiah ulasan dari backend: voucher diskon Rp5.000 (min transaksi Rp150.000, 30 hari).
// Nama field diterima dalam dua gaya (camelCase / snake_case) supaya tidak pecah kalau backend berubah.
type ReviewVoucher = { code: string; value: number; minOrder: number; expiresAt: string | null };

function normalizeVoucher(data: any): ReviewVoucher | null {
  const raw = data?.voucher ?? data?.coupon ?? data?.data?.voucher ?? null;
  if (!raw || typeof raw !== "object") return null;
  const value = Number(raw.discountValue ?? raw.discount_value ?? raw.value ?? 0);
  const minOrder = Number(raw.minOrderAmount ?? raw.min_order_amount ?? raw.minOrder ?? 0);
  if (!value || value <= 0) return null;
  return {
    code: String(raw.code ?? ""),
    value,
    minOrder,
    expiresAt: raw.expiresAt ?? raw.expires_at ?? raw.end_date ?? null,
  };
}

const rupiah = (n: number) => `Rp${Number(n || 0).toLocaleString("id-ID")}`;

interface WriteReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  productId?: string;
  orderId?: string;
  variation?: string;
  onReviewSubmitted?: (newReview?: any) => void;
}

export function WriteReviewModal({
  isOpen,
  onClose,
  productId = "unblock-imei",
  orderId = "manual",
  variation = "GARANSI 3 BULAN (MASA AKTIF SINYAL)",
  onReviewSubmitted,
}: WriteReviewModalProps) {
  const [rating, setRating] = useState(5);
  const [selectedVariation, setSelectedVariation] = useState(variation);
  const [comment, setComment] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [sentVoucher, setSentVoucher] = useState<ReviewVoucher | null>(null);
  const [sent, setSent] = useState(false);
  const router = useRouter();

  if (!isOpen) return null;

  const handleRatingClick = (star: number) => {
    setRating(star);
    try { playPopSound(); } catch {}
  };

  const handleImageAdd = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setImages((prev) => [...prev, event.target!.result as string].slice(0, 3));
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) {
      Swal.fire({ title: "Tulis Ulasan", text: "Mohon tuliskan ulasan pengalaman Anda.", icon: "warning" });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          orderId,
          productId,
          rating,
          comment: comment.trim(),
          variation: selectedVariation,
          images,
        }),
      });

      if (res.status === 401) {
        Swal.fire({
          title: "Silakan Login",
          text: "Silakan masuk ke akun Anda terlebih dahulu untuk memberikan ulasan.",
          icon: "info",
          showCancelButton: true,
          confirmButtonText: "Login",
          cancelButtonText: "Batal",
          confirmButtonColor: "#0066cc",
        }).then((r) => {
          if (r.isConfirmed) window.location.href = "/login";
        });
        return;
      }

      const data = await safeJson(res);

      if (res.ok && data?.status) {
        try { playCoinClaimSound(); } catch {}
        setSentVoucher(normalizeVoucher(data));
        setSent(true);
        setComment("");
        setImages([]);
        if (onReviewSubmitted) onReviewSubmitted(data.review);
      } else {
        Swal.fire({
          title: "Gagal Mengirim Ulasan",
          text: data?.message || "Terjadi kesalahan saat menyimpan ulasan.",
          icon: "error",
        });
      }
    } catch (err) {
      Swal.fire({ title: "Kesalahan Jaringan", text: "Gagal terhubung ke server ulasan.", icon: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-md bg-canvas rounded-3xl border border-hairline shadow-2xl overflow-hidden flex flex-col">
        {sent ? (
          <div className="p-6 space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
              </svg>
            </div>
            <div className="space-y-1">
              <h3 className="font-extrabold text-base text-ink">Ulasan terkirim</h3>
              <p className="text-xs text-ink-muted">Terima kasih! Bonus +10 RyPoints sudah masuk ke dompet Anda.</p>
            </div>

            {sentVoucher ? (
              <div className="rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 p-4 text-left space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black tracking-wide text-primary uppercase">Voucher hadiah ulasan</span>
                  <span className="text-base font-black text-ink">{rupiah(sentVoucher.value)}</span>
                </div>
                <p className="text-[11px] text-ink leading-snug">
                  Voucher {rupiah(sentVoucher.value)} untuk order berikutnya
                  {sentVoucher.minOrder > 0 ? ` (min. transaksi ${rupiah(sentVoucher.minOrder)})` : ""}, berlaku 30 hari.
                </p>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-primary/20">
                  {sentVoucher.code ? (
                    <span className="font-mono text-[11px] font-bold text-ink bg-canvas border border-hairline rounded-md px-2 py-0.5">{sentVoucher.code}</span>
                  ) : <span />}
                  <span className="text-[10px] text-ink-muted">Hanya untuk Add Roamer</span>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-ink-muted leading-snug">
                Voucher ulasan belum bisa diterbitkan untuk paket ini. Hubungi admin kalau Anda merasa ini keliru.
              </p>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => { onClose(); setSent(false); setSentVoucher(null); router.push("/vouchers"); }}
                className="w-full h-11 rounded-2xl bg-primary text-white font-black text-xs shadow-md transition-transform btn-press"
              >
                Lihat Voucher
              </button>
              <button
                type="button"
                onClick={() => { onClose(); setSent(false); setSentVoucher(null); }}
                className="w-full h-9 rounded-2xl border border-hairline text-ink-muted font-bold text-[11px]"
              >
                Tutup
              </button>
            </div>
          </div>
        ) : (
        <>
        {/* Header */}
        <div className="p-4 bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600 text-amber-950 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-slate-950 text-amber-400 flex items-center justify-center font-black">
              <svg className="w-4 h-4 text-amber-400 fill-amber-400" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-slate-950">Berikan Ulasan Produk</h3>
              <p className="text-[10px] text-amber-950/80 font-medium">Dapatkan Bonus +10 RyPoints</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-950/10 hover:bg-slate-950/20 text-slate-950 flex items-center justify-center text-xs font-bold transition-colors"
          >
            <svg aria-label="Tutup" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Star Selection */}
          <div className="text-center space-y-1.5">
            <p className="text-xs font-bold text-ink">Bagaimana pengalaman transaksi Anda?</p>
            <div className="flex justify-center gap-2 text-2xl">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => handleRatingClick(star)}
                  className="transition-transform hover:scale-125 focus:outline-none"
                >
                  <span className={star <= rating ? "text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]" : "text-slate-300"}>
                    <svg aria-hidden="true" className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 0 0 .95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 0 0-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 0 0-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 0 0-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 0 0 .951-.69l1.07-3.292Z" /></svg>
                  </span>
                </button>
              ))}
            </div>
            <p className="text-[11px] font-bold text-amber-600">
              {rating === 5 ? "Sangat Puas" : rating === 4 ? "Puas" : rating === 3 ? "Cukup" : "Kurang Puas"}
            </p>
          </div>

          {/* Variation Selection */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-ink">Pilihan Layanan / Paket</label>
            <div className="w-full h-10 px-3 flex items-center rounded-xl border border-hairline bg-parchment text-xs text-ink font-medium select-all">
              {selectedVariation}
            </div>
          </div>

          {/* Comment input */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-ink">Tulis Ulasan Anda</label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Bagaimana kecepatan proses sinyal / layanan kami? Ceritakan pengalaman Anda untuk membantu pembeli lain..."
              className="w-full h-24 p-3 rounded-2xl border border-hairline bg-canvas text-xs focus:border-primary focus:ring-1 focus:ring-primary outline-none resize-none leading-relaxed"
              required
            />
          </div>

          {/* Photo attachment */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-ink flex items-center justify-between">
              <span>Tambahkan Foto / Bukti Sinyal (Opsional)</span>
              <span className="text-[10px] text-ink-muted">{images.length}/3 Foto</span>
            </label>
            <div className="flex gap-2">
              {images.map((img, idx) => (
                <div key={idx} className="relative w-16 h-16 rounded-xl border border-hairline overflow-hidden group">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img} alt="Preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages(images.filter((_, i) => i !== idx))}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center"
                  >
                    <svg aria-label="Hapus foto" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" /></svg>
                  </button>
                </div>
              ))}
              {images.length < 3 && (
                <label className="w-16 h-16 rounded-xl border-2 border-dashed border-hairline hover:border-primary/50 bg-parchment/40 flex flex-col items-center justify-center cursor-pointer text-ink-muted hover:text-primary transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                  </svg>
                  <span className="text-[9px] font-bold mt-0.5">+ Foto</span>
                  <input type="file" accept="image/*" onChange={handleImageAdd} className="hidden" />
                </label>
              )}
            </div>
          </div>

          {/* Submit button */}
          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-amber-950 font-black text-xs shadow-md transition-transform flex items-center justify-center gap-2"
          >
            {submitting ? "Mengirim Ulasan..." : "Kirim Ulasan & Klaim +10 RyPoints"}
          </button>
        </form>
        </>
        )}
      </div>
    </div>
  );
}

export default WriteReviewModal;
