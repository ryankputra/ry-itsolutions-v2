/**
 * Kit desain story gelap (1080x1920) — satu bahasa visual untuk semua tipe story:
 * status jalur, kloter closed, disclaimer, dan rilis menu baru.
 *
 * Gaya: foto latar + selubung gelap, header logo asli, badge pil, judul besar
 * rata kiri, kartu gelap bergaris kiri berwarna, footer web.
 */

const FONT = "'Plus Jakarta Sans', 'Inter', Arial, sans-serif";

const C = {
    text: '#FFFFFF',
    muted: '#94A3B8',
    dim: '#CBD5E1',
    card: '#0B1220',
    rose: '#F43F5E', roseTxt: '#FDA4AF', roseBg: '#2A0A12',
    green: '#34D399', greenTxt: '#6EE7B7', greenBg: '#052E21',
    amber: '#F59E0B', amberTxt: '#FCD34D', amberBg: '#2A1A05',
    blue: '#60A5FA', blueTxt: '#93C5FD', blueBg: '#07182E',
};

const TONES = {
    rose: { accent: C.rose, text: C.roseTxt, bg: C.roseBg, card: C.card },
    green: { accent: C.green, text: C.greenTxt, bg: C.greenBg, card: C.greenBg },
    amber: { accent: C.amber, text: C.amberTxt, bg: C.amberBg, card: C.card },
    blue: { accent: C.blue, text: C.blueTxt, bg: C.blueBg, card: C.card },
    neutral: { accent: '#64748B', text: C.dim, bg: '#111C2E', card: C.card },
};

const MARGIN = 90;
const CARD_W = 900;

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

/** Perkecil ukuran font agar muat dalam lebar tertentu (perkiraan lebar huruf 0.6em). */
function fit(text, base, maxW = 830, factor = 0.6) {
    const len = String(text || '').length || 1;
    const size = Math.floor(maxW / (len * factor));
    return Math.max(30, Math.min(base, size));
}

function veilDefs() {
    return `<linearGradient id="dkVeil" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#0B1220" stop-opacity="0.92"/>
                <stop offset="0.45" stop-color="#0B1220" stop-opacity="0.74"/>
                <stop offset="1" stop-color="#0B1220" stop-opacity="0.96"/>
            </linearGradient>`;
}

function veilRect() {
    return `<rect width="1080" height="1920" fill="url(#dkVeil)"/>`;
}

function header({ dateWIB, logoUri, sub = 'SERVER PUSAT • STATUS JALUR' }) {
    return `<g transform="translate(${MARGIN},176)">
            <rect width="92" height="92" rx="26" fill="#FFFFFF"/>
            <image href="${logoUri}" x="6" y="6" width="80" height="80" preserveAspectRatio="xMidYMid meet"/>
            <text x="116" y="42" font-family="${FONT}" font-size="27" font-weight="800" letter-spacing="3" fill="${C.text}">RY-ITSOLUTIONS</text>
            <text x="116" y="72" font-family="${FONT}" font-size="17" font-weight="700" letter-spacing="2.5" fill="${C.roseTxt}">${esc(sub)}</text>
        </g>
        <text x="${1080 - MARGIN}" y="232" text-anchor="end" font-family="${FONT}" font-size="19" font-weight="600" fill="${C.muted}">${esc(dateWIB)}</text>`;
}

function pill({ y, text, tone = 'neutral', x = MARGIN }) {
    const t = TONES[tone] || TONES.neutral;
    const label = String(text || '').toUpperCase();
    const w = Math.max(300, Math.round(76 + label.length * 12.4));
    return `<g transform="translate(${x},${y})">
            <rect width="${w}" height="52" rx="26" fill="${t.accent}" opacity="0.2" stroke="${t.accent}" stroke-opacity="0.45" stroke-width="1.5"/>
            <circle cx="28" cy="26" r="6" fill="${t.accent}"/>
            <text x="48" y="33" font-family="${FONT}" font-size="19" font-weight="800" letter-spacing="1.5" fill="${t.text}">${esc(label)}</text>
        </g>`;
}

function headline({ y = 596, text, size = 172, color = C.text, anchor = 'start', maxW = 830 }) {
    const s = typeof size === 'number' ? size : size;
    const fitted = fit(text, s, maxW, 0.58);
    const x = anchor === 'middle' ? 540 : MARGIN;
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FONT}" font-size="${fitted}" font-weight="900" letter-spacing="-4" fill="${color}">${esc(text)}</text>`;
}

function rule({ y = 634, color = C.rose, w = 190 }) {
    return `<rect x="${MARGIN + 6}" y="${y}" width="${w}" height="10" rx="5" fill="${color}"/>`;
}

function subtitle({ y = 712, text, size = 30, color = C.roseTxt, maxW = 830 }) {
    return `<text x="${MARGIN}" y="${y}" font-family="${FONT}" font-size="${fit(text, size, maxW, 0.62)}" font-weight="800" letter-spacing="4" fill="${color}">${esc(text)}</text>`;
}

function meta({ y = 758, text }) {
    return `<text x="${MARGIN}" y="${y}" font-family="${FONT}" font-size="21" font-weight="500" fill="${C.muted}">${esc(text)}</text>`;
}

function divider({ y = 806, label = null }) {
    const line = `<line x1="${MARGIN}" y1="${y}" x2="${1080 - MARGIN}" y2="${y}" stroke="${C.rose}" stroke-opacity="0.32" stroke-width="2"/>`;
    if (!label) return line;
    return `${line}<text x="${MARGIN}" y="${y + 56}" font-family="${FONT}" font-size="18" font-weight="800" letter-spacing="4" fill="${C.muted}">${esc(String(label).toUpperCase())}</text>`;
}

function badge({ text, tone = 'rose', xRight = 866, yCenter = 56 }) {
    const t = TONES[tone] || TONES.neutral;
    const label = String(text || '').toUpperCase();
    const w = Math.max(140, Math.round(34 + label.length * 10.2));
    const x = xRight - w;
    return `<rect x="${x}" y="${yCenter - 21}" width="${w}" height="42" rx="21" fill="${t.accent}" opacity="0.18"/>
            <circle cx="${x + 22}" cy="${yCenter}" r="5" fill="${t.accent}"/>
            <text x="${x + 36}" y="${yCenter + 6}" font-family="${FONT}" font-size="16" font-weight="800" letter-spacing="0.8" fill="${t.text}">${label}</text>`;
}

/** Kartu status jalur: nama, keterangan, dan pil status di kanan. */
function statusCard({ y, title, desc, badgeText, tone = 'green', h = 112 }) {
    const t = TONES[tone] || TONES.neutral;
    const isTinted = tone === 'green';
    const baseline = h / 2;
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="26" fill="${t.card}" opacity="${isTinted ? 1 : 0.8}" stroke="${t.accent}" stroke-opacity="${isTinted ? 0.5 : 0.24}" stroke-width="${isTinted ? 2 : 1.5}"/>
            <rect x="0" y="${h / 2 - 41}" width="6" height="82" rx="3" fill="${t.accent}"/>
            <text x="40" y="${baseline - 10}" font-family="${FONT}" font-size="${fit(title, 31, 560, 0.62)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <text x="40" y="${baseline + 24}" font-family="${FONT}" font-size="18" font-weight="500" fill="${isTinted ? '#A7F3D0' : C.dim}">${esc(desc)}</text>
            ${badge({ text: badgeText, tone, xRight: 866, yCenter: h / 2 })}
        </g>`;
}

/** Kartu informasi multi-baris (disclaimer / detail layanan baru). */
function infoCard({ y, h, title, tone = 'blue', lines = [] }) {
    const t = TONES[tone] || TONES.neutral;
    const rows = lines.map((l, i) => {
        const ly = 108 + i * 46;
        const fw = l.bold ? '800' : '500';
        const fs = l.small ? 19 : 21;
        const color = l.color || (l.muted ? '#A7F3D0' : C.dim);
        return `<text x="40" y="${ly}" font-family="${FONT}" font-size="${fs}" font-weight="${fw}" fill="${color}">${esc(l.text)}</text>`;
    }).join('');
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="26" fill="${t.bg}" stroke="${t.accent}" stroke-opacity="0.5" stroke-width="2"/>
            <text x="40" y="58" font-family="${FONT}" font-size="${fit(title, 27, 800, 0.6)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <line x1="40" y1="80" x2="860" y2="80" stroke="${t.accent}" stroke-opacity="0.3" stroke-width="1.5"/>
            ${rows}
        </g>`;
}

/** Pita catatan satu baris di bawah daftar kartu. */
function noteBand({ y, text, tone = 'green', h = 96, sub = null }) {
    const t = TONES[tone] || TONES.neutral;
    const subLine = sub
        ? `<text x="40" y="${h - 28}" font-family="${FONT}" font-size="17" font-weight="500" fill="${C.muted}">${esc(sub)}</text>`
        : '';
    const mainY = sub ? h / 2 - 6 : h / 2 + 8;
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="24" fill="#FFFFFF"/>
            <rect x="0" y="0" width="8" height="${h}" rx="4" fill="${t.accent}"/>
            <text x="40" y="${mainY}" font-family="${FONT}" font-size="${fit(text, 23, 800, 0.58)}" font-weight="800" fill="#0F172A">${esc(text)}</text>
            ${subLine}
        </g>`;
}

function footer({ y, title = 'Pemesanan &amp; Antrean Via Web / WhatsApp', note = 'Web buka 24 jam • WA tutup 22.00 WIB • Pengerjaan sesuai antrean' }) {
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="150" rx="26" fill="${C.card}" opacity="0.8" stroke="#334155" stroke-width="1.5"/>
            <text x="450" y="46" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="700" fill="#E2E8F0">${title}</text>
            <text x="450" y="96" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="800" fill="${C.blue}">ry-itsolutionts.web.id</text>
            <text x="450" y="128" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="500" fill="${C.muted}">${esc(note)}</text>
        </g>`;
}

function musicChip({ y, title, artist }) {
    const label = `${title || '-'} — ${artist || '-'}`;
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="62" rx="31" fill="#0B1220" opacity="0.75" stroke="#334155" stroke-width="1.5"/>
            <circle cx="38" cy="31" r="15" fill="none" stroke="${C.blue}" stroke-width="2"/>
            <path d="M33 40V22l10-3v17" fill="none" stroke="${C.blue}" stroke-width="2" stroke-linecap="round"/>
            <text x="70" y="38" font-family="${FONT}" font-size="${fit(label, 19, 740, 0.55)}" font-weight="600" fill="${C.dim}">${esc(label)}</text>
        </g>`;
}

function svgDoc(bg, inner) {
    return `<svg width="1080" height="1920" xmlns="http://www.w3.org/2000/svg">
        <defs>${bg && bg.defs ? bg.defs : ''}${veilDefs()}</defs>
        ${bg && bg.body ? bg.body : ''}
        ${veilRect()}
        ${inner}
    </svg>`;
}

/**
 * Story buka harian (OPEN TODAY).
 */
function renderOpenStory({ bg, logoUri, dateWIB, timestampWIB, content = {} }) {
    const badgeText = content.badge || 'ONLINE & READY';
    const head = `${content.head1 || 'WE ARE'} ${content.head2 || 'OPEN!'}`.trim();
    const eyebrow = content.eyebrow || 'STORY OPEN';
    const cardTitle = content.cardTitle || 'LAYANAN PRIORITAS HARI INI';
    const line1 = content.line1 || 'Add Roamer • Cek Status CEIR • Klaim Garansi';
    const line2 = content.line2 || 'Telkomsel, Indosat, XL, Tri, SF';
    const cta = content.cta || 'Fast Response via WhatsApp & Web';
    // Konten hari Rabu/Sabtu berisi cut-off, bukan "open" biasa → nada kuning, bukan hijau.
    const isCutoff = /CLOSE|CUT-?OFF|FULL|TUTUP/i.test(`${head} ${badgeText}`);
    const tone = isCutoff ? 'amber' : 'green';
    const toneText = isCutoff ? C.amberTxt : C.greenTxt;

    const inner = `
        ${header({ dateWIB, logoUri, sub: 'SERVER PUSAT • STATUS JALUR' })}
        ${pill({ y: 320, text: badgeText, tone })}
        ${headline({ y: 586, text: head, size: 150, maxW: 860 })}
        ${rule({ y: 626, color: isCutoff ? C.amber : C.green, w: 190 })}
        ${subtitle({ y: 704, text: eyebrow, color: toneText })}
        ${meta({ y: 750, text: `Update pukul ${timestampWIB} WIB • Pengerjaan sesuai antrean` })}
        ${divider({ y: 806, label: 'Layanan Prioritas Hari Ini' })}
        ${infoCard({ y: 950, h: 226, title: cardTitle, tone, lines: [
            { text: line1, muted: true },
            { text: line2, muted: false },
        ] })}
        ${noteBand({ y: 1206, text: cta, tone })}
        ${footer({ y: 1330 })}
    `;
    return svgDoc(bg, inner);
}

/**
 * Story status jalur Rivera (READY / PARTIAL_CLOSE / DONE / CLOSE_LIST_SLOW).
 */
function renderStatusStory({ bg, logoUri, dateWIB, timestampWIB, mode = 'READY', services = [], title, cutoffTime, note }) {
    const list = (services || []).slice(0, 4);
    const rowH = 112, gap = 14, listY = 890;

    const cards = list.map((s, i) => {
        const status = String(s.status || '').toUpperCase();
        let tone = 'neutral', badgeText = 'READY';
        if (status === 'READY') { tone = 'green'; badgeText = 'READY'; }
        else if (status === 'DONE' || status === 'DONE_TONIGHT') { tone = 'green'; badgeText = status === 'DONE_TONIGHT' ? 'DONE MALAM INI' : 'SELESAI'; }
        else if (status === 'NEXT_BATCH') { tone = 'blue'; badgeText = 'KLOTER BESOK'; }
        else if (status === 'FULL_SLOT') { tone = 'rose'; badgeText = 'FULL SLOT'; }
        else { tone = 'rose'; badgeText = 'CLOSED'; }
        return statusCard({
            y: listY + i * (rowH + gap),
            title: s.name || '-',
            desc: s.desc || (tone === 'green' ? 'Jalur Dibuka & Diproses' : 'Ditutup Sementara'),
            badgeText, tone, h: rowH,
        });
    }).join('\n');

    const listEnd = listY + Math.max(list.length, 1) * (rowH + gap);
    const noteY = Math.max(listEnd + 26, 1150);
    const hasNote = Boolean(note);
    const footerY = hasNote ? noteY + 96 + 28 : noteY;

    let badgeTextTop = 'LIVE SERVER UPDATE', badgeTone = 'blue';
    let mainTitle = 'READY', mainSub = 'SLOT & JALUR ON HARI INI', subTone = C.roseTxt;
    let noteText = note || 'Slot terbatas • Pengerjaan sesuai antrean masuk';
    let noteTone = 'green';

    if (mode === 'PARTIAL_CLOSE') {
        badgeTextTop = 'UPDATE STATUS LAYANAN'; badgeTone = 'amber';
        mainTitle = 'UPDATE SLOT'; mainSub = 'SEBAGIAN TUTUP • JALUR LAIN READY'; subTone = C.amberTxt;
        noteText = note || 'Sebagian Jalur Tutup • Jalur Lain Tetap Ready'; noteTone = 'amber';
    } else if (mode === 'DONE') {
        badgeTextTop = 'BATCH COMPLETED • SELESAI'; badgeTone = 'green';
        mainTitle = title || 'DONE 3B SLOW'; mainSub = 'ANTREAN SELESAI DIPROSES'; subTone = C.greenTxt;
        noteText = note || 'Selesai Diproses • Cek Status Resmi di Web'; noteTone = 'green';
    } else if (mode === 'CLOSE_LIST_SLOW') {
        const cutoff = cutoffTime ? `${cutoffTime} WIB` : '15.00 WIB';
        badgeTextTop = 'CUT-OFF KLOTER HARI INI'; badgeTone = 'blue';
        mainTitle = 'CLOSE LIST'; mainSub = `ORDER SEBELUM ${cutoff} SELESAI MALAM INI`; subTone = C.blueTxt;
        noteText = note || 'Antrean Otomatis • Order Lewat Batas Masuk Kloter Besok'; noteTone = 'blue';
    }

    const inner = `
        ${header({ dateWIB, logoUri, sub: mode === 'CLOSE_LIST_SLOW' ? 'KLOTER 3B SLOW • CUT-OFF' : 'SERVER PUSAT • STATUS JALUR' })}
        ${pill({ y: 320, text: badgeTextTop, tone: badgeTone })}
        ${headline({ y: 596, text: mainTitle, size: 172 })}
        ${rule({ y: 634 })}
        ${subtitle({ y: 712, text: mainSub, color: subTone })}
        ${meta({ y: 758, text: `Update Pukul ${timestampWIB} WIB • Pengerjaan sesuai antrean` })}
        ${divider({ y: 806, label: 'Status Jalur Hari Ini' })}
        ${cards}
        ${hasNote ? noteBand({ y: noteY, text: noteText, tone: noteTone }) : ''}
        ${footer({ y: footerY })}
    `;
    return svgDoc(bg, inner);
}

/**
 * Story disclaimer layanan Add Roamer.
 */
function renderDisclaimerStory({ bg, logoUri, dateWIB, track }) {
    const t = track || {};
    const inner = `
        ${header({ dateWIB, logoUri, sub: 'EDUKASI & TRANSPARANSI' })}
        ${pill({ y: 320, text: 'Edukasi & Transparansi Resmi', tone: 'blue' })}
        ${headline({ y: 596, text: 'DISCLAIMER', size: 150 })}
        ${rule({ y: 634, color: C.blue })}
        ${subtitle({ y: 712, text: 'LAYANAN ADD ROAMER', color: C.blueTxt })}
        ${meta({ y: 758, text: 'Wajib dibaca demi keamanan & kenyamanan bersama' })}
        ${divider({ y: 806, label: 'Yang Perlu Kamu Tahu' })}
        ${infoCard({
            y: 890, h: 300, title: 'TIDAK ADA ADD ROAMER PERMANEN', tone: 'rose', lines: [
                { text: 'Waspada oknum yang menjanjikan unblock permanen.', muted: false },
                { text: 'Secara teknis arsitektur operator, Add Roamer berjangka.', muted: false },
                { text: 'Tidak ada bypass yang aktif seumur hidup.', bold: true },
                { text: 'Patuhi aturan resmi agar IMEI kamu tetap aman.', muted: true },
            ],
        })}
        ${infoCard({
            y: 1210, h: 300, title: 'HANYA OPSI 1 BULAN & 3 BULAN', tone: 'green', lines: [
                { text: 'Kami hanya melayani paket resmi 1 bulan & 3 bulan.', muted: false },
                { text: 'Mendukung semua operator: Telkom, Indosat, XL, Tri, SF.', muted: false },
                { text: 'Garansi penuh sesuai masa aktif yang dipilih.', bold: true },
                { text: 'Nota & kartu garansi digital otomatis di web.', muted: true },
            ],
        })}
        ${musicChip({ y: 1546, title: t.title, artist: t.artist })}
        ${footer({ y: 1636, title: 'Konsultasi Resmi &amp; Cek Layanan', note: 'Web buka 24 jam • WA tutup 22.00 WIB' })}
    `;
    return svgDoc(bg, inner);
}

/**
 * Story rilis menu / layanan baru.
 */
function renderNewServiceStory({ bg, logoUri, dateWIB, serviceName, speed = 'fast' }) {
    const speedLabel = String(speed || 'fast').toUpperCase();
    const name = String(serviceName || 'Layanan Baru');
    const inner = `
        ${header({ dateWIB, logoUri, sub: 'RILIS LAYANAN BARU' })}
        ${pill({ y: 320, text: 'New Service Release', tone: 'blue' })}
        ${headline({ y: 570, text: 'MENU BARU', size: 140 })}
        ${rule({ y: 610, color: C.blue })}
        ${subtitle({ y: 700, text: name.toUpperCase(), color: C.blueTxt, size: 44 })}
        ${meta({ y: 750, text: `Resmi dibuka • ${dateWIB}` })}
        ${divider({ y: 806, label: 'Detail Layanan' })}
        ${statusCard({ y: 890, title: name, desc: 'Jalur prioritas resmi & bergaransi sinyal', badgeText: 'BARU', tone: 'blue', h: 112 })}
        ${statusCard({ y: 1016, title: `Server ${speedLabel}`, desc: 'Langsung masuk antrean kloter aktif', badgeText: speedLabel, tone: 'green', h: 112 })}
        ${statusCard({ y: 1142, title: 'All Operator', desc: 'Nota & garansi digital otomatis di web', badgeText: 'TRANSPARAN', tone: 'neutral', h: 112 })}
        ${noteBand({ y: 1290, text: 'Slot Terbatas • Dikerjakan Sesuai Antrean Masuk', tone: 'blue' })}
        ${footer({ y: 1414 })}
    `;
    return svgDoc(bg, inner);
}

module.exports = { renderStatusStory, renderOpenStory, renderDisclaimerStory, renderNewServiceStory, FONT, esc, fit };
