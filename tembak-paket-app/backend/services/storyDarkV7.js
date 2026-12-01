/**
 * Kit desain story gelap (1080x1920) — satu bahasa visual, banyak tema.
 *
 * Setiap render menerima objek `theme` dari services/storyThemeDeck.js:
 *   layout : editorial | hero | band | list     (komposisi)
 *   accent : warna aksen harian (pil, garis, label, link footer)
 *   veil   : deep | soft | flat                 (kegelapan latar)
 *
 * Warna status (READY hijau, CLOSED merah) tetap semantik dan tidak ikut tema.
 */

const DEFAULT_THEME = {
    id: 'editorial-blue-deep',
    layout: 'editorial',
    veil: 'deep',
    accent: '#60A5FA',
    accentText: '#93C5FD',
};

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

const VEIL_STOPS = {
    deep: ['0.92', '0.74', '0.96'],
    soft: ['0.90', '0.58', '0.94'],
    flat: ['0.90', '0.88', '0.92'],
};

function veilDefs(veil = 'deep') {
    const [a, b, c] = VEIL_STOPS[veil] || VEIL_STOPS.deep;
    return `<linearGradient id="dkVeil" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#0B1220" stop-opacity="${a}"/>
                <stop offset="0.45" stop-color="#0B1220" stop-opacity="${b}"/>
                <stop offset="1" stop-color="#0B1220" stop-opacity="${c}"/>
            </linearGradient>`;
}

function svgDoc(bg, inner, theme = DEFAULT_THEME) {
    return `<svg width="1080" height="1920" xmlns="http://www.w3.org/2000/svg">
        <defs>${bg && bg.defs ? bg.defs : ''}${veilDefs(theme.veil)}</defs>
        ${bg && bg.body ? bg.body : ''}
        <rect width="1080" height="1920" fill="url(#dkVeil)"/>
        ${inner}
    </svg>`;
}

function header({ dateWIB, logoUri, sub = 'SERVER PUSAT • STATUS JALUR', theme = DEFAULT_THEME }) {
    return `<g transform="translate(${MARGIN},176)">
            <rect width="92" height="92" rx="26" fill="#FFFFFF"/>
            <image href="${logoUri}" x="6" y="6" width="80" height="80" preserveAspectRatio="xMidYMid meet"/>
            <text x="116" y="42" font-family="${FONT}" font-size="27" font-weight="800" letter-spacing="3" fill="${C.text}">RY-ITSOLUTIONS</text>
            <text x="116" y="72" font-family="${FONT}" font-size="17" font-weight="700" letter-spacing="2.5" fill="${theme.accentText}">${esc(sub)}</text>
        </g>
        <text x="${1080 - MARGIN}" y="232" text-anchor="end" font-family="${FONT}" font-size="19" font-weight="600" fill="${C.muted}">${esc(dateWIB)}</text>`;
}

function pillWidth(label) {
    return Math.max(300, Math.round(76 + String(label).length * 12.4));
}

function pill({ y, text, tone = 'neutral', x = MARGIN, theme = DEFAULT_THEME, useAccent = false }) {
    const t = TONES[tone] || TONES.neutral;
    const accent = useAccent ? theme.accent : t.accent;
    const accentText = useAccent ? theme.accentText : t.text;
    const label = String(text || '').toUpperCase();
    return `<g transform="translate(${x},${y})">
            <rect width="${pillWidth(label)}" height="52" rx="26" fill="${accent}" opacity="0.2" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
            <circle cx="28" cy="26" r="6" fill="${accent}"/>
            <text x="48" y="33" font-family="${FONT}" font-size="19" font-weight="800" letter-spacing="1.5" fill="${accentText}">${esc(label)}</text>
        </g>`;
}

function rule({ y = 634, color = C.rose, w = 190, centered = false }) {
    const x = centered ? Math.round(540 - w / 2) : MARGIN + 6;
    return `<rect x="${x}" y="${y}" width="${w}" height="10" rx="5" fill="${color}"/>`;
}

function subtitle({ y = 712, text, size = 30, color = C.roseTxt, maxW = 830, centered = false }) {
    return `<text x="${centered ? 540 : MARGIN}" y="${y}" text-anchor="${centered ? 'middle' : 'start'}" font-family="${FONT}" font-size="${fit(text, size, maxW, 0.62)}" font-weight="800" letter-spacing="4" fill="${color}">${esc(text)}</text>`;
}

function meta({ y = 758, text, centered = false }) {
    return `<text x="${centered ? 540 : MARGIN}" y="${y}" text-anchor="${centered ? 'middle' : 'start'}" font-family="${FONT}" font-size="21" font-weight="500" fill="${C.muted}">${esc(text)}</text>`;
}

function divider({ y = 806, label = null, color = C.rose }) {
    const line = `<line x1="${MARGIN}" y1="${y}" x2="${1080 - MARGIN}" y2="${y}" stroke="${color}" stroke-opacity="0.32" stroke-width="2"/>`;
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

/**
 * Blok judul bersama semua tipe story. Komposisinya mengikuti theme.layout.
 */
function headBlock({ theme = DEFAULT_THEME, badgeText, badgeTone = 'blue', title, titleSize = 172, subtitle: subText, subtitleColor, meta: metaText, sectionLabel }) {
    const layout = theme.layout || 'editorial';
    const accent = theme.accent;
    const subColor = subtitleColor || theme.accentText;
    const label = sectionLabel || null;

    if (layout === 'band') {
        return `
        ${pill({ y: 330, text: badgeText, tone: badgeTone, theme, useAccent: true })}
        <rect x="0" y="404" width="1080" height="256" fill="${accent}" opacity="0.9"/>
        <text x="540" y="596" text-anchor="middle" font-family="${FONT}" font-size="${fit(title, titleSize > 172 ? 132 : titleSize, 880, 0.7)}" font-weight="900" letter-spacing="-4" fill="#0B1220">${esc(title)}</text>
        <rect x="${Math.round(540 - 95)}" y="628" width="190" height="10" rx="5" fill="#0B1220" opacity="0.55"/>
        ${subtitle({ y: 726, text: subText, color: subColor })}
        ${meta({ y: 770, text: metaText })}
        ${divider({ y: 806, label, color: accent })}`;
    }

    if (layout === 'hero') {
        return `
        ${pill({ y: 320, text: badgeText, tone: badgeTone, x: Math.round(540 - pillWidth(String(badgeText || '').toUpperCase()) / 2), theme, useAccent: true })}
        ${headline({ y: 600, text: title, size: titleSize, anchor: 'middle', maxW: 900 })}
        ${rule({ y: 640, color: accent, centered: true })}
        ${subtitle({ y: 716, text: subText, color: subColor, maxW: 900, centered: true })}
        ${meta({ y: 762, text: metaText, centered: true })}
        ${divider({ y: 806, label, color: accent })}`;
    }

    if (layout === 'list') {
        return `
        ${pill({ y: 320, text: badgeText, tone: badgeTone, theme, useAccent: true })}
        ${headline({ y: 584, text: title, size: Math.round(titleSize * 0.9) })}
        ${rule({ y: 622, color: accent })}
        ${subtitle({ y: 700, text: subText, color: subColor })}
        ${meta({ y: 744, text: metaText })}
        ${divider({ y: 796, label, color: accent })}`;
    }

    return `
        ${pill({ y: 320, text: badgeText, tone: badgeTone, theme, useAccent: true })}
        ${headline({ y: 596, text: title, size: titleSize })}
        ${rule({ y: 634, color: accent })}
        ${subtitle({ y: 712, text: subText, color: subColor })}
        ${meta({ y: 758, text: metaText })}
        ${divider({ y: 806, label, color: accent })}`;
}

function headline({ y = 596, text, size = 172, color = C.text, anchor = 'start', maxW = 880 }) {
    const fitted = fit(text, size, maxW, 0.7);
    const x = anchor === 'middle' ? 540 : MARGIN;
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FONT}" font-size="${fitted}" font-weight="900" letter-spacing="-4" fill="${color}">${esc(text)}</text>`;
}

function indexPlate({ h, index, theme }) {
    return `<rect x="0" y="0" width="66" height="${h}" rx="26" fill="${theme.accent}" opacity="0.16"/>
            <text x="33" y="${h / 2 + 11}" text-anchor="middle" font-family="${FONT}" font-size="28" font-weight="900" fill="${theme.accentText}">${String(index).padStart(2, '0')}</text>`;
}

/** Kartu status jalur: nama, keterangan, dan pil status di kanan. */
function statusCard({ y, title, desc, badgeText, tone = 'green', h = 112, index = 1, theme = DEFAULT_THEME }) {
    const t = TONES[tone] || TONES.neutral;
    const layout = theme.layout || 'editorial';
    const isTinted = tone === 'green';
    const baseline = h / 2;

    if (layout === 'list') {
        return `<g transform="translate(${MARGIN},${y})">
            <line x1="0" y1="${h}" x2="${CARD_W}" y2="${h}" stroke="#334155" stroke-width="1.5"/>
            <text x="0" y="${baseline + 10}" font-family="${FONT}" font-size="30" font-weight="900" fill="${t.accent}">${String(index).padStart(2, '0')}</text>
            <text x="76" y="${baseline - 6}" font-family="${FONT}" font-size="${fit(title, 30, 500, 0.62)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <text x="76" y="${baseline + 26}" font-family="${FONT}" font-size="18" font-weight="500" fill="${C.dim}">${esc(desc)}</text>
            ${badge({ text: badgeText, tone, xRight: 866, yCenter: baseline })}
        </g>`;
    }

    if (layout === 'band') {
        return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="26" fill="${t.card}" opacity="0.86" stroke="${theme.accent}" stroke-opacity="0.32" stroke-width="1.5"/>
            ${indexPlate({ h, index, theme })}
            <text x="100" y="${baseline - 6}" font-family="${FONT}" font-size="${fit(title, 30, 480, 0.62)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <text x="100" y="${baseline + 26}" font-family="${FONT}" font-size="18" font-weight="500" fill="${isTinted ? '#A7F3D0' : C.dim}">${esc(desc)}</text>
            ${badge({ text: badgeText, tone, xRight: 866, yCenter: baseline })}
        </g>`;
    }

    if (layout === 'hero') {
        return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="34" fill="${t.card}" opacity="${isTinted ? 1 : 0.82}" stroke="${t.accent}" stroke-opacity="${isTinted ? 0.55 : 0.3}" stroke-width="2.5"/>
            <text x="46" y="${baseline - 8}" font-family="${FONT}" font-size="${fit(title, 33, 560, 0.62)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <text x="46" y="${baseline + 26}" font-family="${FONT}" font-size="18" font-weight="500" fill="${isTinted ? '#A7F3D0' : C.dim}">${esc(desc)}</text>
            ${badge({ text: badgeText, tone, xRight: 862, yCenter: baseline })}
        </g>`;
    }

    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="26" fill="${t.card}" opacity="${isTinted ? 1 : 0.8}" stroke="${t.accent}" stroke-opacity="${isTinted ? 0.5 : 0.24}" stroke-width="${isTinted ? 2 : 1.5}"/>
            <rect x="0" y="${h / 2 - 41}" width="6" height="82" rx="3" fill="${t.accent}"/>
            <text x="40" y="${baseline - 10}" font-family="${FONT}" font-size="${fit(title, 31, 560, 0.62)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <text x="40" y="${baseline + 24}" font-family="${FONT}" font-size="18" font-weight="500" fill="${isTinted ? '#A7F3D0' : C.dim}">${esc(desc)}</text>
            ${badge({ text: badgeText, tone, xRight: 866, yCenter: baseline })}
        </g>`;
}

/** Kartu informasi multi-baris (disclaimer / detail layanan baru). */
function infoCard({ y, h, title, tone = 'blue', lines = [], theme = DEFAULT_THEME, index = 1 }) {
    const t = TONES[tone] || TONES.neutral;
    const layout = theme.layout || 'editorial';
    const titleX = layout === 'band' ? 100 : 40;
    const rows = lines.map((l, i) => {
        const ly = 108 + i * 46;
        const fw = l.bold ? '800' : '500';
        const fs = l.small ? 19 : 21;
        const color = l.color || (l.muted ? '#A7F3D0' : C.dim);
        return `<text x="${titleX}" y="${ly}" font-family="${FONT}" font-size="${fs}" font-weight="${fw}" fill="${color}">${esc(l.text)}</text>`;
    }).join('');

    if (layout === 'list') {
        return `<g transform="translate(${MARGIN},${y})">
            <line x1="0" y1="0" x2="${CARD_W}" y2="0" stroke="${t.accent}" stroke-opacity="0.4" stroke-width="2"/>
            <line x1="0" y1="${h}" x2="${CARD_W}" y2="${h}" stroke="#334155" stroke-width="1.5"/>
            <text x="40" y="58" font-family="${FONT}" font-size="${fit(title, 27, 800, 0.6)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            ${rows}
        </g>`;
    }

    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="${h}" rx="26" fill="${t.bg}" stroke="${t.accent}" stroke-opacity="0.5" stroke-width="2"/>
            ${layout === 'band' ? indexPlate({ h, index, theme }) : ''}
            <text x="${titleX}" y="58" font-family="${FONT}" font-size="${fit(title, 27, layout === 'band' ? 740 : 800, 0.6)}" font-weight="800" fill="${C.text}">${esc(title)}</text>
            <line x1="${titleX}" y1="80" x2="860" y2="80" stroke="${t.accent}" stroke-opacity="0.3" stroke-width="1.5"/>
            ${rows}
        </g>`;
}

/** Pita catatan satu baris di bawah daftar kartu. */
function noteBand({ y, text, tone = 'green', h = 96, sub = null, theme = DEFAULT_THEME }) {
    const t = TONES[tone] || TONES.neutral;
    const accent = theme.accent;
    if ((theme.layout || 'editorial') === 'list') {
        const subLine = sub
            ? `<text x="30" y="${h - 22}" font-family="${FONT}" font-size="17" font-weight="500" fill="${C.muted}">${esc(sub)}</text>`
            : '';
        return `<g transform="translate(${MARGIN},${y})">
            <rect x="0" y="0" width="8" height="${h - 20}" rx="4" fill="${accent}"/>
            <text x="30" y="${sub ? h / 2 - 8 : h / 2 + 6}" font-family="${FONT}" font-size="${fit(text, 23, 830, 0.58)}" font-weight="800" fill="${C.text}">${esc(text)}</text>
            ${subLine}
        </g>`;
    }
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

function footer({ y, title = 'Pemesanan &amp; Antrean Via Web / WhatsApp', note = 'Web buka 24 jam • WA tutup 22.00 WIB • Pengerjaan sesuai antrean', theme = DEFAULT_THEME }) {
    const layout = theme.layout || 'editorial';
    const urlColor = theme.accent;
    if (layout === 'list') {
        return `<g transform="translate(${MARGIN},${y})">
            <line x1="0" y1="0" x2="${CARD_W}" y2="0" stroke="${theme.accent}" stroke-opacity="0.4" stroke-width="2"/>
            <text x="450" y="52" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="700" fill="#E2E8F0">${title}</text>
            <text x="450" y="104" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="800" fill="${urlColor}">ry-itsolutionts.web.id</text>
            <text x="450" y="136" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="500" fill="${C.muted}">${esc(note)}</text>
        </g>`;
    }
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="150" rx="26" fill="${C.card}" opacity="0.8" stroke="${theme.accent}" stroke-opacity="${layout === 'band' ? 0.4 : 0.2}" stroke-width="1.5"/>
            <text x="450" y="46" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="700" fill="#E2E8F0">${title}</text>
            <text x="450" y="96" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="800" fill="${urlColor}">ry-itsolutionts.web.id</text>
            <text x="450" y="128" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="500" fill="${C.muted}">${esc(note)}</text>
        </g>`;
}

function musicChip({ y, title, artist, theme = DEFAULT_THEME }) {
    const label = `${title || '-'} — ${artist || '-'}`;
    const accent = theme.accent;
    return `<g transform="translate(${MARGIN},${y})">
            <rect width="${CARD_W}" height="62" rx="31" fill="#0B1220" opacity="0.75" stroke="${accent}" stroke-opacity="0.3" stroke-width="1.5"/>
            <circle cx="38" cy="31" r="15" fill="none" stroke="${accent}" stroke-width="2"/>
            <path d="M33 40V22l10-3v17" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round"/>
            <text x="70" y="38" font-family="${FONT}" font-size="${fit(label, 19, 740, 0.55)}" font-weight="600" fill="${C.dim}">${esc(label)}</text>
        </g>`;
}

/**
 * Story buka harian (OPEN TODAY).
 */
function renderOpenStory({ bg, logoUri, dateWIB, timestampWIB, content = {}, theme = DEFAULT_THEME }) {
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

    const inner = `
        ${header({ dateWIB, logoUri, sub: 'SERVER PUSAT • STATUS JALUR', theme })}
        ${headBlock({ theme, badgeText, badgeTone: tone, title: head, titleSize: 150, subtitle: eyebrow, subtitleColor: isCutoff ? C.amberTxt : C.greenTxt, meta: `Update pukul ${timestampWIB} WIB • Pengerjaan sesuai antrean`, sectionLabel: 'Layanan Prioritas Hari Ini' })}
        ${infoCard({ y: 950, h: 226, title: cardTitle, tone, theme, lines: [
            { text: line1, muted: true },
            { text: line2, muted: false },
        ] })}
        ${noteBand({ y: 1206, text: cta, tone, theme })}
        ${footer({ y: 1330, theme })}
    `;
    return svgDoc(bg, inner, theme);
}

/**
 * Story status jalur Rivera (READY / PARTIAL_CLOSE / DONE / CLOSE_LIST_SLOW).
 */
function renderStatusStory({ bg, logoUri, dateWIB, timestampWIB, mode = 'READY', services = [], title, cutoffTime, note, theme = DEFAULT_THEME }) {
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
            badgeText, tone, h: rowH, index: i + 1, theme,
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
        ${header({ dateWIB, logoUri, sub: 'SERVER PUSAT • STATUS JALUR', theme })}
        ${headBlock({ theme, badgeText: badgeTextTop, badgeTone, title: mainTitle, titleSize: 172, subtitle: mainSub, subtitleColor: subTone, meta: `Update Pukul ${timestampWIB} WIB • Pengerjaan sesuai antrean`, sectionLabel: 'Status Jalur Hari Ini' })}
        ${cards}
        ${hasNote ? noteBand({ y: noteY, text: noteText, tone: noteTone, theme }) : ''}
        ${footer({ y: footerY, theme })}
    `;
    return svgDoc(bg, inner, theme);
}

/**
 * Story disclaimer layanan Add Roamer.
 */
function renderDisclaimerStory({ bg, logoUri, dateWIB, track, theme = DEFAULT_THEME }) {
    const t = track || {};
    const inner = `
        ${header({ dateWIB, logoUri, sub: 'SERVER PUSAT • EDUKASI', theme })}
        ${headBlock({ theme, badgeText: 'Edukasi & Transparansi Resmi', badgeTone: 'blue', title: 'DISCLAIMER', titleSize: 150, subtitle: 'LAYANAN ADD ROAMER', meta: 'Wajib dibaca demi keamanan & kenyamanan bersama', sectionLabel: 'Yang Perlu Kamu Tahu' })}
        ${infoCard({
            y: 890, h: 300, index: 1, title: 'TIDAK ADA ADD ROAMER PERMANEN', tone: 'rose', theme, lines: [
                { text: 'Waspada oknum yang menjanjikan unblock permanen.' },
                { text: 'Secara teknis arsitektur operator, Add Roamer berjangka.' },
                { text: 'Tidak ada bypass yang aktif seumur hidup.', bold: true },
                { text: 'Patuhi aturan resmi agar IMEI kamu tetap aman.', muted: true },
            ],
        })}
        ${infoCard({
            y: 1210, h: 300, index: 2, title: 'HANYA OPSI 1 BULAN & 3 BULAN', tone: 'green', theme, lines: [
                { text: 'Kami hanya melayani paket resmi 1 bulan & 3 bulan.' },
                { text: 'Mendukung semua operator: Telkom, Indosat, XL, Tri, SF.' },
                { text: 'Garansi penuh sesuai masa aktif yang dipilih.', bold: true },
                { text: 'Nota & kartu garansi digital otomatis di web.', muted: true },
            ],
        })}
        ${musicChip({ y: 1546, title: t.title, artist: t.artist, theme })}
        ${footer({ y: 1636, title: 'Konsultasi Resmi &amp; Cek Layanan', note: 'Web buka 24 jam • WA tutup 22.00 WIB', theme })}
    `;
    return svgDoc(bg, inner, theme);
}

/**
 * Story rilis menu / layanan baru.
 */
function renderNewServiceStory({ bg, logoUri, dateWIB, serviceName, speed = 'fast', theme = DEFAULT_THEME }) {
    const speedLabel = String(speed || 'fast').toUpperCase();
    const name = String(serviceName || 'Layanan Baru');
    const inner = `
        ${header({ dateWIB, logoUri, sub: 'SERVER PUSAT • RILIS LAYANAN', theme })}
        ${headBlock({ theme, badgeText: 'New Service Release', badgeTone: 'blue', title: 'MENU BARU', titleSize: 140, subtitle: name.toUpperCase(), meta: `Resmi dibuka • ${dateWIB}`, sectionLabel: 'Detail Layanan' })}
        ${statusCard({ y: 890, h: 112, index: 1, title: name, desc: 'Jalur prioritas resmi & bergaransi sinyal', badgeText: 'BARU', tone: 'blue', theme })}
        ${statusCard({ y: 1016, h: 112, index: 2, title: `Server ${speedLabel}`, desc: 'Langsung masuk antrean kloter aktif', badgeText: speedLabel, tone: 'green', theme })}
        ${statusCard({ y: 1142, h: 112, index: 3, title: 'All Operator', desc: 'Nota & garansi digital otomatis di web', badgeText: 'TRANSPARAN', tone: 'neutral', theme })}
        ${noteBand({ y: 1290, text: 'Slot Terbatas • Dikerjakan Sesuai Antrean Masuk', tone: 'blue', theme })}
        ${footer({ y: 1414, theme })}
    `;
    return svgDoc(bg, inner, theme);
}

module.exports = {
    renderStatusStory, renderOpenStory, renderDisclaimerStory, renderNewServiceStory,
    DEFAULT_THEME, FONT, esc, fit, TONES,
};
