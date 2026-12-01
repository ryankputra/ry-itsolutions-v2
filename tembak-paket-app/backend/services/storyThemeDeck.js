/**
 * Dek tema story: setiap hari tampilan berganti, dan satu tema dipakai sekali saja.
 *
 * Kombinasi = layout (4) x palet aksen (6) x selubung latar (3) = 72 tema.
 * Urutan sengaja dibuat agar dua hari berurutan tidak pernah memakai layout dan
 * palet yang sama, dan tidak ada tema yang berulang sampai 72 hari terpakai.
 *
 * Status harian disimpan di tabel settings:
 *   story_theme_cursor : jumlah hari tema yang sudah terpakai
 *   story_theme_day    : tanggal (WIB) pemakaian terakhir
 */


const LAYOUTS = ['editorial', 'hero', 'band', 'list'];

const PALETTES = [
    { key: 'rose', accent: '#F43F5E', text: '#FDA4AF' },
    { key: 'blue', accent: '#60A5FA', text: '#93C5FD' },
    { key: 'green', accent: '#34D399', text: '#6EE7B7' },
    { key: 'amber', accent: '#F59E0B', text: '#FCD34D' },
    { key: 'violet', accent: '#A78BFA', text: '#C4B5FD' },
    { key: 'cyan', accent: '#22D3EE', text: '#67E8F9' },
];

const VEILS = ['deep', 'soft', 'flat'];

const TOTAL_THEMES = LAYOUTS.length * PALETTES.length * VEILS.length;

/** Susun tema ke-i (0..71) dengan pola yang menyebar merata. */
function buildThemeAt(index) {
    const i = ((Math.trunc(index) % TOTAL_THEMES) + TOTAL_THEMES) % TOTAL_THEMES;
    const layout = LAYOUTS[i % LAYOUTS.length];
    const palette = PALETTES[(i + Math.floor(i / LAYOUTS.length)) % PALETTES.length];
    const veil = VEILS[Math.floor(i / (TOTAL_THEMES / VEILS.length)) % VEILS.length];
    return {
        id: `${layout}-${palette.key}-${veil}`,
        layout,
        palette: palette.key,
        veil,
        accent: palette.accent,
        accentText: palette.text,
        index: i,
    };
}

const DEFAULT_THEME = {
    id: 'editorial-blue-deep',
    layout: 'editorial',
    palette: 'blue',
    veil: 'deep',
    accent: '#60A5FA',
    accentText: '#93C5FD',
    index: 1,
};

function todayWIB() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

/**
 * Tema untuk hari ini. Satu hari satu tema; besok otomatis tema berikutnya.
 * @param {{peek?: boolean}} options peek=true tidak menulis ke database (untuk render uji).
 */
async function getTodayStoryTheme(options = {}) {
    // db dimuat lazily: modul ini juga dipakai skrip render/preview yang tidak butuh database.
    let dbAll, dbRun;
    try {
        ({ dbAll, dbRun } = require('../config/db'));
    } catch (e) {
        return buildThemeAt(0);
    }
    const today = todayWIB();
    let cursor = 0;
    let lastDay = '';

    try {
        const rows = await dbAll("SELECT key, value FROM settings WHERE key IN ('story_theme_cursor','story_theme_day')");
        for (const r of rows || []) {
            if (r.key === 'story_theme_cursor') cursor = parseInt(r.value, 10) || 0;
            if (r.key === 'story_theme_day') lastDay = String(r.value || '');
        }
    } catch (e) {
        console.warn('[storyThemeDeck] Gagal baca tema tersimpan:', e.message);
    }

    const isNewDay = lastDay !== today;
    const nextCursor = isNewDay ? (lastDay ? cursor + 1 : 0) : cursor;
    const theme = buildThemeAt(nextCursor);

    if (isNewDay && !options.peek) {
        try {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('story_theme_cursor', ?)", [String(nextCursor)]);
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('story_theme_day', ?)", [today]);
            console.log(`[storyThemeDeck] Tema hari ini: ${theme.id} (hari ke-${nextCursor + 1}, total ${TOTAL_THEMES} tema)`);
        } catch (e) {
            console.warn('[storyThemeDeck] Gagal simpan tema hari ini:', e.message);
        }
    }

    return theme;
}

module.exports = {
    getTodayStoryTheme,
    buildThemeAt,
    TOTAL_THEMES,
    LAYOUTS,
    PALETTES,
    VEILS,
    DEFAULT_THEME,
};
