import type { NextConfig } from "next";
import path from "path";

const rootDir = path.resolve(process.cwd(), process.cwd().endsWith('frontend-v2') ? '../..' : '.');

const nextConfig: NextConfig = {
  // Explicitly specify workspace root to avoid inference warning and path mismatch
  outputFileTracingRoot: rootDir,

  // Optimasi Khusus Perangkat Low-Resource (Armbian STB / VPS RAM 1GB-2GB)
  typescript: {
    // Lewati type-check saat build di STB (menghemat 88+ menit)
    ignoreBuildErrors: true,
  },
  experimental: {
    // Batasi worker thread menjadi 1 agar hemat RAM & tidak OOM di STB
    cpus: 1,
    workerThreads: false,
  },
  productionBrowserSourceMaps: false,

  async redirects() {
    return [
      { source: '/unblock-imei', destination: '/add-roamer', permanent: false },
    ];
  },
  async rewrites() {
    const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3001';
    return [
      {
        // Monitoring eksternal memakai path akar, bukan /api/healthz.
        // Backend sudah mengirim Cache-Control: no-store, jadi tidak ada cache
        // tambahan di sini.
        source: '/healthz',
        destination: `${backendUrl}/healthz`
      },
      {
        source: '/create-qris',
        destination: `${backendUrl}/create-qris`
      },
      {
        source: '/check-payment',
        destination: `${backendUrl}/check-payment`
      },
      {
        source: '/api/create-qris',
        destination: `${backendUrl}/create-qris`
      },
      {
        source: '/api/check-payment',
        destination: `${backendUrl}/check-payment`
      },
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`
      },
      {
        source: '/uploads/:path*',
        destination: `${backendUrl}/uploads/:path*`
      },
      {
        source: '/public/uploads/:path*',
        destination: `${backendUrl}/public/uploads/:path*`
      }
    ];
  },
  poweredByHeader: false,
  async headers() {
    /*
     * HSTS + CSP untuk halaman HTML. Backend sudah punya keduanya lewat helmet
     * (/api/status), jadi gap-nya memang hanya di frontend.
     *
     * CSP memakai 'unsafe-inline' (bukan nonce/hash) karena Next menyuntikkan
     * bootstrap script inline dan Tailwind/SweetAlert memakai style inline;
     * nonce akan memaksa seluruh halaman jadi dynamic lewat middleware.
     * 'unsafe-eval' sengaja TIDAK dipasang: produksi tidak membutuhkannya.
     * Domain Google Ads/YouTube diizinkan eksplisit supaya banner iklan dan
     * pemutar musik (iframe_api) tidak diblokir dan konsol tetap bersih.
     */
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.googleadservices.com https://*.doubleclick.net https://adservice.google.com https://adservice.google.co.id https://www.googletagservices.com https://fundingchoicesmessages.google.com https://www.youtube.com https://s.ytimg.com https://telegram.org https://accounts.google.com https://*.adtrafficquality.google",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "media-src 'self' blob: https:",
      "connect-src 'self' https:",
      "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://accounts.google.com https://telegram.org https://*.adtrafficquality.google",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "upgrade-insecure-requests",
      "frame-ancestors 'self'",
    ].join('; ')

    return [
      {
        source: '/api/stream',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-transform' },
          { key: 'Connection', value: 'keep-alive' },
          { key: 'X-Accel-Buffering', value: 'no' }
        ]
      },
      {
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }
        ]
      }
    ]
  }
};

export default nextConfig;
