import { NextRequest, NextResponse } from 'next/server';

/**
 * Paksa HTTPS untuk kunjungan halaman yang masuk lewat http://.
 *
 * Cloudflare saat ini meneruskan permintaan plain-HTTP apa adanya ke origin
 * (setelan "Always Use HTTPS" belum aktif), sehingga halaman tetap tampil
 * tanpa enkripsi pada kunjungan pertama. HSTS hanya berlaku setelah pengunjung
 * pernah membuka https, jadi pengalihan di sisi origin diperlukan.
 *
 * Hanya aktif kalau proxy memang mengirim X-Forwarded-Proto: http, jadi akses
 * langsung ke STB di jaringan lokal tidak terpengaruh.
 */
export function middleware(req: NextRequest) {
    const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    if (proto !== 'http') return NextResponse.next();

    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (!host) return NextResponse.next();

    const url = req.nextUrl.clone();
    url.protocol = 'https:';
    url.host = host;
    url.port = '';
    return NextResponse.redirect(url, 301);
}

export const config = {
    matcher: ['/((?!_next/static|_next/image).*)'],
};
