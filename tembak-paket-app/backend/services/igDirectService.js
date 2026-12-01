const axios = require('axios');
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFile } = require('child_process');
const util = require('util');
const execFileAsync = util.promisify(execFile);
const os = require('os');

const ipv4Agent = new https.Agent({ family: 4 });
const SESSION_FILE = path.join(__dirname, '..', 'sessions', 'ig_session.json');
const AUDIO_DIR = path.resolve(__dirname, '..', '..', 'frontend-v2', 'public', 'audio', 'tiktok');

const FFMPEG_BIN = process.env.FFMPEG_PATH || (fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : 'ffmpeg');
const LOGO_PATH = path.join(__dirname, '..', 'assets', 'add_roamer_logo.png');
let cachedLogoDataUri = null;
function getAddRoamerLogoUri() {
    if (cachedLogoDataUri) return cachedLogoDataUri;
    try {
        if (fs.existsSync(LOGO_PATH)) {
            const buf = fs.readFileSync(LOGO_PATH);
            cachedLogoDataUri = 'data:image/png;base64,' + buf.toString('base64');
            return cachedLogoDataUri;
        }
    } catch (e) {
        console.warn('[IGDirect] Gagal membaca add_roamer_logo.png:', e.message);
    }
    return '';
}

// Katalog lagu khusus viral TikTok & TikTok Remix untuk Story Video & Feed IG (dengan offset reff/drop bass terverifikasi)
const TRENDING_TRACKS = [
    { title: 'DJ Alay Gaya Kaya Artis (Viral TikTok Remix)', artist: 'DJ Desa', filename: 'djalay.mp3', reffSec: 40 },
    { title: 'Stecu Stecu (Jedag Jedug TikTok Remix)', artist: 'Faris Adam', filename: 'stecustecu.mp3', reffSec: 15 },
    { title: 'Tabrak Tabrak Masuk (Remix TikTok Full Bass)', artist: 'Richard Jersey', filename: 'tabraktabrak.mp3', reffSec: 25 },
    { title: 'Malam Pagi (Remix Jedag Jedug TikTok)', artist: 'Saixse ft. MK', filename: 'malampagi.mp3', reffSec: 30 },
    { title: 'Cikini Ke Gondangdia (DJ Koplo Remix TikTok)', artist: 'Duo Anggrek Remix', filename: 'cikini.mp3', reffSec: 28 },
    { title: 'Karna Su Sayang (DJ Remix TikTok Viral)', artist: 'Near feat. Dian Sorowea', filename: 'karnasusayang.mp3', reffSec: 32 },
    { title: 'Sial (DJ Speed Up Jedag Jedug TikTok)', artist: 'Mahalini Remix', filename: 'sial.mp3', reffSec: 68 },
    { title: 'Garam & Madu (DJ Remix TikTok Bass)', artist: 'Tenxi & Asmara', filename: 'garammadu.mp3', reffSec: 0 },
    { title: 'Cupid (Speed Up Twin Ver TikTok Remix)', artist: 'FIFTY FIFTY', filename: 'cupid.mp3', reffSec: 42 },
    { title: 'Sigar (DJ Jedag Jedug Koplo TikTok)', artist: 'Denny Caknan Remix', filename: 'sigar.mp3', reffSec: 0 },
    { title: 'Cundamani (DJ Slow Bass Remix TikTok)', artist: 'Denny Caknan Remix', filename: 'cundamani.mp3', reffSec: 0 },
    { title: 'Wirang (DJ Remix Full Bass TikTok)', artist: 'Denny Caknan Remix', filename: 'wirang.mp3', reffSec: 0 },
    { title: 'APT. (DJ TikTok Viral Remix)', artist: 'ROSÉ & Bruno Mars', filename: 'apt.mp3', reffSec: 0 },
    { title: 'Die With A Smile (DJ Slow TikTok Remix)', artist: 'Lady Gaga & Bruno Mars', filename: 'diewithasmile.mp3', reffSec: 0 },
    { title: 'Komang (DJ Santuy Remix TikTok)', artist: 'Raim Laode', filename: 'komang.mp3', reffSec: 55 },
    { title: 'Lantas (DJ Remix TikTok Viral)', artist: 'Juicy Luicy', filename: 'lantas.mp3', reffSec: 0 },
    { title: 'Bohongi Hati (DJ Remix Full Bass)', artist: 'Mahalini Remix', filename: 'bohongihati.mp3', reffSec: 40 },
    { title: 'Gala Bunga Matahari (DJ TikTok Remix)', artist: 'Sal Priadi Remix', filename: 'galabungamatahari.mp3', reffSec: 55 },
    { title: 'Jiwa Yang Bersedih (DJ Slow Bass)', artist: 'Ghea Indrawari Remix', filename: 'jiwayangbersedih.mp3', reffSec: 0 },
    { title: 'Mati-matian (DJ Remix Jedag Jedug)', artist: 'Mahalini Remix', filename: 'matimatian.mp3', reffSec: 0 },
    { title: 'Penjaga Hati (DJ Viral TikTok Remix)', artist: 'Nadhif Basalamah', filename: 'penjagahati.mp3', reffSec: 0 },
    { title: 'Satu Bulan (DJ Remix Koplo Bass)', artist: 'Bernadya Remix', filename: 'satubulan.mp3', reffSec: 0 },
    { title: 'Semua Aku Dirayakan (DJ Remix)', artist: 'Nadin Amizah Remix', filename: 'semuaakudirayakan.mp3', reffSec: 0 },
    { title: 'Tak Segampang Itu (DJ Remix TikTok)', artist: 'Anggi Marito Remix', filename: 'taksegampangitu.mp3', reffSec: 0 },
    { title: 'Tampar (DJ Full Bass Remix TikTok)', artist: 'Juicy Luicy Remix', filename: 'tampar.mp3', reffSec: 0 },
    { title: 'Untungnya Hidup Tetap Berjalan (DJ Remix)', artist: 'Bernadya Remix', filename: 'untungnya.mp3', reffSec: 0 }
];

const { getRandomDJTrack, getUniqueDJTracks, getActiveDJTracks } = require('./tiktokDJService');
const { renderV6, ORDER_CONTENT } = require('./storyVisualV6');

function getRandomTrack() {
    try {
        const djTrack = getRandomDJTrack();
        if (djTrack) return djTrack;
    } catch {}
    return TRENDING_TRACKS[Math.floor(Math.random() * TRENDING_TRACKS.length)];
}

/**
 * Story v5 - konten & guard frasa terlarang.
 * Sumber: STORY-ORDER-MAPPING-v5.md / SPEC-v5.md (workspace tim).
 */
const STORY_HOURS_NOTICE = 'Web buka 24 jam • WA tutup 22.00 WIB';
const STORY_READY_LIST = 'READY: 3B SF FAST • 1B FAST • 3B SLOW';
// Pemetaan urutan harian v5 (Sabtu-Minggu = pengulangan langkah 1-2).
const STORY_V5_DAY_ORDER = [
    { day: 'senin', step: 1, story: 'open' },
    { day: 'selasa', step: 2, story: 'ready' },
    { day: 'rabu', step: 3, story: 'close_list_slow' },
    { day: 'kamis', step: 4, story: 'partial_close' },
    { day: 'jumat', step: 5, story: 'close_toko' },
    { day: 'sabtu', step: 1, story: 'open' },
    { day: 'minggu', step: 2, story: 'ready' }
];
const STORY_FORBIDDEN_PATTERNS = [
    /proses\s+cepat\s+under\s+15\s+menit/i,
    /proses\s+kilat\s+under\s+15\s+mnt/i,
    /under\s+15\s+menit/i,
    /under\s+15\s+mnt/i,
    /jangan\s+claim/i,
    /whatsapp[^\n]{0,60}buka\s+24\s+jam/i,
    /wa\s+buka\s+24\s+jam/i,
    /web\s*&\s*wa\s*24\s+jam/i,
    /web\s*&\s*whatsapp\s+buka\s+24\s+jam/i
];

function sanitizeStoryText(text) {
    return String(text == null ? '' : text)
        .replace(/proses\s+cepat\s+under\s+15\s+menit/gi, 'Prioritas Server Aktif')
        .replace(/proses\s+kilat\s+under\s+15\s+mnt/gi, 'Prioritas Server Aktif')
        .replace(/under\s+15\s+menit/gi, 'Prioritas Server Aktif')
        .replace(/under\s+15\s+mnt/gi, 'Prioritas Server Aktif')
        .replace(/jangan\s+claim/gi, '')
        .replace(/web\s*&\s*whatsapp\s+buka\s+24\s+jam/gi, STORY_HOURS_NOTICE)
        .replace(/web\s*&\s*wa\s*24\s+jam/gi, STORY_HOURS_NOTICE)
        .replace(/whatsapp[^\n]*?buka\s+24\s+jam/gi, STORY_HOURS_NOTICE)
        .replace(/wa\s+buka\s+24\s+jam/gi, STORY_HOURS_NOTICE);
}

function assertNoForbiddenPhrases(text, label = 'story') {
    const raw = String(text == null ? '' : text);
    const found = STORY_FORBIDDEN_PATTERNS.filter(re => re.test(raw));
    if (found.length) {
        throw new Error(`[Story v5] Frasa terlarang pada ${label}: ${found.map(r => r.source).join(', ')}`);
    }
    return raw;
}

// Nama kanonik backend -> label yang disetujui user di mockup v5.
function getDisplayServiceName(name) {
    const clean = String(name || '');
    if (/^1B\s+DIGIPOS/i.test(clean) || /^1B\s+INBOUND/i.test(clean)) return '1B FAST';
    if (/^1B\s+FAST/i.test(clean)) return '1B FAST';
    return clean;
}

/**
 * Story Background Photo Rotation Module
 * - 23 foto curated: 7 foto hari (Senin = iPhone, CC BY 2.0 Pingz Man) + 16 Commons.
 * - Mode 'daily': foto hari sesuai WIB (date-based seed fallback).
 * - Mode 'single_use': pakai tiap foto sekali, lalu ulang siklus.
 * - Mode tersimpan di data/story_bg_mode.json; state di data/story_bg_consumed.json.
 * - Fallback gradient saat manifest/foto tidak tersedia.
 */
const STORY_BG_DIR = path.resolve(__dirname, '..', 'assets', 'story-backgrounds');
const STORY_BG_MANIFEST = path.join(STORY_BG_DIR, 'manifest.json');
const STORY_BG_CONSUMED_FILE = path.resolve(__dirname, '..', 'data', 'story_bg_consumed.json');
const STORY_BG_MODE_FILE = path.resolve(__dirname, '..', 'data', 'story_bg_mode.json');

function getWIBDateString() {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

function getWIBDayKey() {
    // id-ID weekday long -> minggu, senin, selasa, rabu, kamis, jumat, sabtu
    return new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long" }).toLowerCase();
}

function getWIBDayIndex() {
    // Returns short weekday in WIB (Sun..Sat), dipakai getSoftDailyTheme()
    return new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta", weekday: "short" });
}

function getStoryBackgroundMode() {
    try {
        if (fs.existsSync(STORY_BG_MODE_FILE)) {
            const raw = JSON.parse(fs.readFileSync(STORY_BG_MODE_FILE, 'utf-8'));
            const mode = String(raw?.mode || 'daily').toLowerCase();
            return mode === 'single_use' ? 'single_use' : 'daily';
        }
    } catch (e) {
        console.warn('[StoryBG] Gagal baca mode:', e.message);
    }
    return 'daily';
}

function setStoryBackgroundMode(mode) {
    const normalized = String(mode).toLowerCase() === 'single_use' ? 'single_use' : 'daily';
    try {
        const dir = path.dirname(STORY_BG_MODE_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(STORY_BG_MODE_FILE, JSON.stringify({ mode: normalized }, null, 2));
    } catch (e) {
        console.warn('[StoryBG] Gagal simpan mode:', e.message);
    }
    return normalized;
}

function loadManifest() {
    try {
        if (fs.existsSync(STORY_BG_MANIFEST)) {
            const raw = JSON.parse(fs.readFileSync(STORY_BG_MANIFEST, 'utf-8'));
            return Array.isArray(raw.items) ? raw.items : [];
        }
    } catch (e) {
        console.warn('[StoryBG] Gagal baca manifest:', e.message);
    }
    return [];
}

function loadConsumedState() {
    try {
        if (fs.existsSync(STORY_BG_CONSUMED_FILE)) {
            const raw = JSON.parse(fs.readFileSync(STORY_BG_CONSUMED_FILE, 'utf-8'));
            if (raw && typeof raw === 'object') return raw;
        }
    } catch (e) {}
    return {};
}

function saveConsumedState(state) {
    try {
        const dir = path.dirname(STORY_BG_CONSUMED_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(STORY_BG_CONSUMED_FILE, JSON.stringify(state, null, 2));
    } catch (e) {
        console.warn('[StoryBG] Gagal simpan consumed state:', e.message);
    }
}

function isConsumedAnywhere(consumed, id) {
    return Object.values(consumed).some(v => (v && typeof v === 'object') ? Boolean(v[id]) : Boolean(consumed[id]));
}

function getGradientBackgroundMarkup(theme) {
    return {
        defs: `
            <linearGradient id="storySoftBg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="${theme.bgGradient.from}"/>
                <stop offset="50%" stop-color="${theme.bgGradient.mid}"/>
                <stop offset="100%" stop-color="${theme.bgGradient.to}"/>
            </linearGradient>
            <filter id="storySoftGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="90"/>
            </filter>`,
        body: `
            <rect width="100%" height="100%" fill="url(#storySoftBg)"/>
            <circle cx="540" cy="380" r="380" fill="${theme.ambientLight1}" filter="url(#storySoftGlow)"/>
            <circle cx="540" cy="1200" r="420" fill="${theme.ambientLight2}" filter="url(#storySoftGlow)"/>`
    };
}

function getPhotoDataUri(photoFile) {
    const photoPath = path.join(STORY_BG_DIR, photoFile);
    try {
        if (fs.existsSync(photoPath)) {
            const buf = fs.readFileSync(photoPath);
            return 'data:image/jpeg;base64,' + buf.toString('base64');
        }
    } catch (e) {
        console.warn('[StoryBG] Gagal baca foto:', photoFile, e.message);
    }
    return null;
}

function getPhotoBackgroundMarkup(photoUri, { veil = true } = {}) {
    return {
        defs: `
            <linearGradient id="storyScrim" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="rgba(15,23,42,0.38)"/>
                <stop offset="50%" stop-color="rgba(15,23,42,0.16)"/>
                <stop offset="100%" stop-color="rgba(15,23,42,0.48)"/>
            </linearGradient>
            <linearGradient id="storyHeadlineVeil" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="rgba(255,255,255,0)"/>
                <stop offset="18%" stop-color="rgba(255,255,255,0.9)"/>
                <stop offset="82%" stop-color="rgba(255,255,255,0.9)"/>
                <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
            </linearGradient>`,
        body: `
            <image href="${photoUri}" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/>
            <rect width="100%" height="100%" fill="url(#storyScrim)"/>
            <!-- Veil putih menjaga kontras headline di atas foto gelap -->
            ${veil ? `<rect x="40" y="320" width="1000" height="330" fill="url(#storyHeadlineVeil)"/>` : ''}`
    };
}

/**
 * Background markup siap disisipkan ke dalam <svg> generator story.
 * Returns { defs, body, photoUsed, dayKey, mode }
 */
async function getStoryBackgroundMarkup(theme, options = {}) {
    const { mode: modeOverride = null, dayKey: dayOverride = null, date: dateOverride = null } = options;
    const mode = modeOverride || getStoryBackgroundMode();
    const items = loadManifest();
    const consumed = loadConsumedState();
    const today = dateOverride || getWIBDateString();
    const dayKey = dayOverride || getWIBDayKey();

    const fallback = () => ({ ...getGradientBackgroundMarkup(theme), photoUsed: null, dayKey, mode });

    if (items.length === 0) return fallback();

    let selectedItem = null;

    if (mode === 'single_use') {
        for (const item of items) {
            if (!isConsumedAnywhere(consumed, item.id)) {
                selectedItem = item;
                break;
            }
        }
        if (!selectedItem) {
            Object.keys(consumed).forEach(k => delete consumed[k]);
            saveConsumedState(consumed);
            selectedItem = items[0];
        }
        if (!consumed[today] || typeof consumed[today] !== 'object') consumed[today] = {};
        consumed[today][selectedItem.id] = true;
        saveConsumedState(consumed);
    } else {
        // Foto hari (Senin -> iPhone) lebih dulu; fallback date-seed deterministik.
        selectedItem = items.find(item => item.dayKey === dayKey) || null;
        if (!selectedItem) {
            const dateSeed = today.split('-').join('');
            const seedNum = parseInt(dateSeed.slice(-6), 10) || 1;
            selectedItem = items[seedNum % items.length];
        }
    }

    const photoUri = getPhotoDataUri(selectedItem.file);
    if (!photoUri) return fallback();

    return { ...getPhotoBackgroundMarkup(photoUri, { veil: options.veil !== false }), photoUsed: selectedItem.file, dayKey, mode };
}

/**
 * Backward-compatible wrapper: SVG latar lengkap (photo + scrim atau gradient).
 */
async function getStoryBackgroundSvg(theme, options = {}) {
    const bg = await getStoryBackgroundMarkup(theme, options);
    return {
        svg: `<svg width="1080" height="1920" xmlns="http://www.w3.org/2000/svg"><defs>${bg.defs}</defs>${bg.body}</svg>`,
        photoUsed: bg.photoUsed,
        dayKey: bg.dayKey,
        mode: bg.mode
    };
}

function getUniqueTracks(count) {
    try {
        const djTracks = getUniqueDJTracks(count);
        if (djTracks && djTracks.length > 0) return djTracks;
    } catch {}
    const shuffled = [...TRENDING_TRACKS].sort(() => 0.5 - Math.random());
    const result = [];
    for (let i = 0; i < count; i++) {
        result.push(shuffled[i % shuffled.length]);
    }
    return result;
}

/**
 * Mengambil atau merefresh kredensial sesi Instagram aktif
 */
function getSessionCredentials() {
    let sessionId = process.env.IG_SESSIONID;
    let dsUserId = process.env.IG_DS_USER_ID || '3501066702';

    if (fs.existsSync(SESSION_FILE)) {
        try {
            const raw = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
            if (raw.sessionId) sessionId = raw.sessionId;
            if (raw.dsUserId) dsUserId = raw.dsUserId;
        } catch (e) {}
    }

    if (!sessionId) {
        // Default dari cookie akun @unlocksinyalsolo yang diberikan
        sessionId = '3501066702%3Aetn7kTIhtVppCc%3A5%3AAYnosL0hbAOlqUQbO2w3cS4DDjmfMZIOVt_BZCwnDg';
    }

    // Pastikan sessionid di URL-encode jika belum
    const cleanSession = sessionId.trim().replace(/^sessionid=/, '');
    const decoded = decodeURIComponent(cleanSession);
    const encoded = encodeURIComponent(decoded);

    const userMatch = decoded.match(/^(\d+):/);
    if (userMatch) dsUserId = userMatch[1];

    return { sessionId: encoded, dsUserId };
}

/**
 * Simpan dan perbarui sesi Instagram dari input admin
 */
async function saveSessionFromCookie(sessionId, customUsername) {
    if (!sessionId) throw new Error('Session ID kosong.');

    const clean = sessionId.trim().replace(/^sessionid=/, '');
    const decoded = decodeURIComponent(clean);
    const encoded = encodeURIComponent(decoded);
    const userMatch = decoded.match(/^(\d+):/);
    const dsUserId = userMatch ? userMatch[1] : '3501066702';

    const sessionData = {
        sessionId: encoded,
        dsUserId,
        username: (customUsername || 'unlocksinyalsolo').replace('@', '').trim(),
        savedAt: new Date().toISOString()
    };

    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
    fs.writeFileSync(SESSION_FILE, JSON.stringify(sessionData, null, 2));

    console.log(`[IGDirect] ✅ Berhasil menyimpan sesi baru untuk ID: ${dsUserId}`);
    return {
        success: true,
        username: sessionData.username,
        pk: dsUserId
    };
}

let lastAlertTime = 0;
function triggerIgSessionExpiredAlert(reason = 'login_required') {
    const now = Date.now();
    if (now - lastAlertTime < 30 * 60 * 1000) {
        return;
    }
    lastAlertTime = now;

    console.warn(`[IGDirect] ⚠️ Sesi Instagram terdeteksi kedaluwarsa (${reason}). Memicu notifikasi ke WhatsApp Admin...`);
    try {
        const { notifyAdminIgSessionExpired } = require('./waBot');
        if (typeof notifyAdminIgSessionExpired === 'function') {
            notifyAdminIgSessionExpired(reason);
        }
    } catch (e) {
        console.warn('[IGDirect] Gagal memicu notifyAdminIgSessionExpired:', e.message);
    }
}

function checkAndNotifyIfSessionExpired(err) {
    if (!err) return;
    const msg = (err?.response?.data?.message || err?.message || '').toLowerCase();
    const status = err?.response?.status;
    const dataStr = typeof err?.response?.data === 'string' ? err.response.data.toLowerCase() : '';

    const isExpired =
        msg.includes('login_required') ||
        msg.includes('checkpoint_required') ||
        msg.includes('feedback_required') ||
        status === 401 ||
        status === 403 ||
        dataStr.includes('login_required') ||
        dataStr.includes('/accounts/login') ||
        err?.code === 'ERR_TOO_MANY_REDIRECTS';

    if (isExpired) {
        const detail = err?.response?.data?.message || (status ? `HTTP ${status}` : (err.message || 'login_required'));
        triggerIgSessionExpiredAlert(detail);
    }
}

/**
 * Dapatkan CSRF Token segar dari instagram.com
 */
async function fetchCsrfToken(sessionId, dsUserId) {
    try {
        const res = await axios.get('https://www.instagram.com/', {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}`
            },
            httpsAgent: ipv4Agent,
            maxRedirects: 3,
            validateStatus: () => true
        });

        const cookies = res.headers['set-cookie'] || [];
        const isSessionDeleted = cookies.some(c => c.includes('sessionid=deleted') || c.includes('sessionid=""'));
        if (isSessionDeleted) {
            console.warn('[IGDirect] ⚠️ Cookie sessionid Instagram kedaluwarsa / dihapus oleh Instagram!');
            triggerIgSessionExpiredAlert('sessionid=deleted (Cookie kedaluwarsa)');
        }

        let csrf = '';
        for (const c of cookies) {
            if (c.includes('csrftoken=')) {
                csrf = c.split('csrftoken=')[1].split(';')[0];
                break;
            }
        }
        return csrf || 'SKgFS6EFz6dpdUJJTBrQBGf5tHIUGVDG';
    } catch (e) {
        console.warn('[IGDirect] fetchCsrfToken warning, using fallback token:', e.message);
        return 'SKgFS6EFz6dpdUJJTBrQBGf5tHIUGVDG';
    }
}

function escapeXml(str) {
    if (!str) return '';
    return str.toString()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

const SOFT_BLUE_THEMES = [
    {
        dayIndex: 0,
        dayName: 'Minggu',
        themeName: 'Clean Azure',
        badgeText: 'OFFICIAL SERVICE • MINGGU',
        bgGradient: { from: '#f8fafc', mid: '#f0f7ff', to: '#e0f2fe' },
        ambientLight1: 'rgba(2, 132, 199, 0.08)',
        ambientLight2: 'rgba(56, 189, 248, 0.06)',
        primaryColor: '#0284c7',
        secondaryColor: '#0369a1',
        accentBadgeBg: '#e0f2fe',
        accentBadgeBorder: '#bae6fd',
        accentBadgeText: '#0369a1',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    },
    {
        dayIndex: 1,
        dayName: 'Senin',
        themeName: 'Royal Cobalt',
        badgeText: 'OFFICIAL SERVICE • SENIN',
        bgGradient: { from: '#ffffff', mid: '#f4f8fe', to: '#e8f1fc' },
        ambientLight1: 'rgba(37, 99, 235, 0.08)',
        ambientLight2: 'rgba(96, 165, 250, 0.06)',
        primaryColor: '#2563eb',
        secondaryColor: '#1d4ed8',
        accentBadgeBg: '#eff6ff',
        accentBadgeBorder: '#bfdbfe',
        accentBadgeText: '#1d4ed8',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    },
    {
        dayIndex: 2,
        dayName: 'Selasa',
        themeName: 'Sapphire Fintech',
        badgeText: 'OFFICIAL SERVICE • SELASA',
        bgGradient: { from: '#f8fafc', mid: '#eff6ff', to: '#dbeafe' },
        ambientLight1: 'rgba(29, 78, 216, 0.08)',
        ambientLight2: 'rgba(59, 130, 246, 0.06)',
        primaryColor: '#1d4ed8',
        secondaryColor: '#2563eb',
        accentBadgeBg: '#e0f2fe',
        accentBadgeBorder: '#93c5fd',
        accentBadgeText: '#1e40af',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    },
    {
        dayIndex: 3,
        dayName: 'Rabu',
        themeName: 'Ice Ocean',
        badgeText: 'OFFICIAL SERVICE • RABU',
        bgGradient: { from: '#ffffff', mid: '#f0fdfa', to: '#e0f2fe' },
        ambientLight1: 'rgba(14, 165, 233, 0.08)',
        ambientLight2: 'rgba(6, 182, 212, 0.06)',
        primaryColor: '#0284c7',
        secondaryColor: '#0891b2',
        accentBadgeBg: '#e0f2fe',
        accentBadgeBorder: '#bae6fd',
        accentBadgeText: '#0369a1',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    },
    {
        dayIndex: 4,
        dayName: 'Kamis',
        themeName: 'Navy Minimalist',
        badgeText: 'OFFICIAL SERVICE • KAMIS',
        bgGradient: { from: '#f8fafc', mid: '#f1f5f9', to: '#e2e8f0' },
        ambientLight1: 'rgba(30, 58, 138, 0.08)',
        ambientLight2: 'rgba(59, 130, 246, 0.06)',
        primaryColor: '#1e3a8a',
        secondaryColor: '#2563eb',
        accentBadgeBg: '#eff6ff',
        accentBadgeBorder: '#cbd5e1',
        accentBadgeText: '#1e3a8a',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    },
    {
        dayIndex: 5,
        dayName: 'Jumat',
        themeName: 'Pearl Cerulean',
        badgeText: 'OFFICIAL SERVICE • JUMAT',
        bgGradient: { from: '#ffffff', mid: '#f0f9ff', to: '#e0f2fe' },
        ambientLight1: 'rgba(2, 132, 199, 0.09)',
        ambientLight2: 'rgba(37, 99, 235, 0.06)',
        primaryColor: '#0284c7',
        secondaryColor: '#1d4ed8',
        accentBadgeBg: '#e0f2fe',
        accentBadgeBorder: '#bae6fd',
        accentBadgeText: '#0369a1',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    },
    {
        dayIndex: 6,
        dayName: 'Sabtu',
        themeName: 'Electric Ice',
        badgeText: 'OFFICIAL SERVICE • SABTU',
        bgGradient: { from: '#ffffff', mid: '#f4f8fe', to: '#dbeafe' },
        ambientLight1: 'rgba(37, 99, 235, 0.09)',
        ambientLight2: 'rgba(14, 165, 233, 0.07)',
        primaryColor: '#2563eb',
        secondaryColor: '#0284c7',
        accentBadgeBg: '#eff6ff',
        accentBadgeBorder: '#bfdbfe',
        accentBadgeText: '#1d4ed8',
        cardBg: '#ffffff',
        cardBorder: '#cbd5e1'
    }
];

function getSoftDailyTheme(dayIndex = new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta", weekday: "short" })) {
    // Map weekday short name to index (Sun=0...Sat=6) in WIB
    const wibWeekdayMap = { 'Sun': 0, 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6 };
    const idx = wibWeekdayMap[dayIndex] ?? new Date().getDay();
    return SOFT_BLUE_THEMES[idx % 7];
}

/**
 * Format gambar Story (1080x1920) dengan Soft White & Blue Theme, Vektor Presisi, & Visual Music Sticker
 */
async function prepareImageForStory(imageBuffer, trackInfo = null, options = {}) {
    const targetW = 1080;
    const targetH = 1920;
    const track = trackInfo || getRandomTrack();
    const safeTitle = escapeXml(track.title);
    const safeArtist = escapeXml(track.artist);
    const theme = getSoftDailyTheme();

    const meta = await sharp(imageBuffer).metadata();

    // 1. Jika gambar sudah berukuran 1080x1920 (Banner Penuh SVG Open / Disclaimer / Rivera) atau eksplisit full screen:
    if ((meta.width === targetW && meta.height === targetH) || options.isFullScreen) {
        if (options.hasMusicSticker) {
            // Sudah memiliki music sticker langsung di kanvas
            return await sharp(imageBuffer).jpeg({ quality: 95 }).toBuffer();
        }

        // Overlay music sticker saja di safe zone y=150 tanpa mengubah ukuran atau memperkecil gambar dasar
        const musicBarSvg = `
        <svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <filter id="musicShadow" x="-10%" y="-10%" width="120%" height="120%">
                    <feDropShadow dx="0" dy="6" stdDeviation="12" flood-color="#0f172a" flood-opacity="0.08"/>
                </filter>
            </defs>
            <g transform="translate(150, 150)" filter="url(#musicShadow)">
                <rect width="780" height="66" rx="33" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="1.8" />
                <circle cx="38" cy="33" r="19" fill="#eff6ff" stroke="${theme.primaryColor}" stroke-width="1.5"/>
                <path d="M35 40V27l8-2v11" fill="none" stroke="${theme.primaryColor}" stroke-width="2" stroke-linecap="round"/>
                <circle cx="33" cy="39" r="2.8" fill="${theme.primaryColor}"/>
                <circle cx="41" cy="37" r="2.8" fill="${theme.primaryColor}"/>
                <text x="74" y="30" font-family="Arial, -apple-system, sans-serif" font-size="19" font-weight="bold" fill="#0f172a">${safeTitle.slice(0, 32)}</text>
                <text x="74" y="50" font-family="Arial, -apple-system, sans-serif" font-size="15" fill="#64748b">${safeArtist.slice(0, 36)}</text>
                <g transform="translate(680, 18)">
                    <rect x="0" y="10" width="4" height="18" rx="2" fill="${theme.primaryColor}" />
                    <rect x="8" y="4" width="4" height="24" rx="2" fill="${theme.secondaryColor}" />
                    <rect x="16" y="14" width="4" height="14" rx="2" fill="${theme.primaryColor}" />
                    <rect x="24" y="2" width="4" height="26" rx="2" fill="${theme.secondaryColor}" />
                    <rect x="32" y="8" width="4" height="20" rx="2" fill="${theme.primaryColor}" />
                    <rect x="40" y="16" width="4" height="12" rx="2" fill="${theme.secondaryColor}" />
                </g>
            </g>
        </svg>
        `;
        return await sharp(imageBuffer)
            .composite([{ input: Buffer.from(musicBarSvg), top: 0, left: 0 }])
            .jpeg({ quality: 95 })
            .toBuffer();
    }

    // 2. Mode Screenshot Testimoni Pelanggan:
    // Gunakan kanvas Soft White & Blue 100% Full Canvas Edge-to-Edge (Bukan Dark Blur / AI Slop!)
    const bg = await getStoryBackgroundMarkup(theme);
    const bgSvg = `<svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg"><defs>${bg.defs}</defs>${bg.body}</svg>`;

    // Pastikan ukuran screenshot muat LEBIH FULL (lebar 1020px, sisa margin 30px samping) & safe zone (y: 145 s/d 1680)
    const maxContentW = 1020;
    const maxContentH = 1450;

    const resizedScreenshot = await sharp(imageBuffer)
        .resize(maxContentW, maxContentH, { fit: 'inside' })
        .toBuffer();

    const resizedMeta = await sharp(resizedScreenshot).metadata();

    // Mask rounded corners 20px agar presisi, rapi dan modern
    const roundedCornersSvg = Buffer.from(`
        <svg width="${resizedMeta.width}" height="${resizedMeta.height}">
            <rect x="0" y="0" width="${resizedMeta.width}" height="${resizedMeta.height}" rx="20" fill="#ffffff"/>
        </svg>
    `);

    const framedScreenshot = await sharp(resizedScreenshot)
        .composite([{ input: roundedCornersSvg, blend: 'dest-in' }])
        .png()
        .toBuffer();

    const cardX = Math.round((targetW - resizedMeta.width) / 2);
    const cardY = Math.round(225 + (maxContentH - resizedMeta.height) / 2);

    const overlaySvg = `
    <svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
            <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#0f172a" flood-opacity="0.08"/>
            </filter>
        </defs>

        <!-- Music Player Bar (Safe Zone y=145, height=66) -->
        <g transform="translate(140, 145)" filter="url(#cardShadow)">
            <rect width="800" height="66" rx="33" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="1.8" />
            <circle cx="40" cy="33" r="20" fill="#eff6ff" stroke="${theme.primaryColor}" stroke-width="1.5"/>
            <path d="M37 40V27l8-2v11" fill="none" stroke="${theme.primaryColor}" stroke-width="2" stroke-linecap="round"/>
            <circle cx="35" cy="39" r="2.8" fill="${theme.primaryColor}"/>
            <circle cx="43" cy="37" r="2.8" fill="${theme.primaryColor}"/>
            <text x="74" y="30" font-family="Arial, -apple-system, sans-serif" font-size="19" font-weight="bold" fill="#0f172a">${safeTitle.slice(0, 32)}</text>
            <text x="74" y="50" font-family="Arial, -apple-system, sans-serif" font-size="15" fill="#64748b">${safeArtist.slice(0, 36)}</text>
            <g transform="translate(700, 18)">
                <rect x="0" y="10" width="4" height="18" rx="2" fill="${theme.primaryColor}" />
                <rect x="8" y="4" width="4" height="24" rx="2" fill="${theme.secondaryColor}" />
                <rect x="16" y="14" width="4" height="14" rx="2" fill="${theme.primaryColor}" />
                <rect x="24" y="2" width="4" height="26" rx="2" fill="${theme.secondaryColor}" />
                <rect x="32" y="8" width="4" height="20" rx="2" fill="${theme.primaryColor}" />
                <rect x="40" y="16" width="4" height="12" rx="2" fill="${theme.secondaryColor}" />
            </g>
        </g>

        <!-- Bingkai Luar & Bayangan Halus Screenshot -->
        <rect x="${cardX - 3}" y="${cardY - 3}" width="${resizedMeta.width + 6}" height="${resizedMeta.height + 6}" rx="23" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.8" filter="url(#cardShadow)"/>
    </svg>
    `;

    return await sharp(Buffer.from(bgSvg))
        .composite([
            { input: Buffer.from(overlaySvg), top: 0, left: 0 },
            { input: framedScreenshot, top: cardY, left: cardX }
        ])
        .jpeg({ quality: 95 })
        .toBuffer();
}

/**
 * Format gambar Feed (1080x1350)
 */
async function prepareImageForFeed(imageBuffer, trackInfo = null) {
    const track = trackInfo || getRandomTrack();
    const safeTitle = escapeXml(track.title);
    const safeArtist = escapeXml(track.artist);
    const targetW = 1080;
    const targetH = 1350;

    const formattedBase = await sharp(imageBuffer)
        .resize(targetW, targetH, { fit: 'contain', background: '#090d16' })
        .toBuffer();

    const musicStickerSvg = `
        <svg width="${targetW}" height="${targetH}">
            <g transform="translate(40, 40)">
                <rect width="480" height="56" rx="28" fill="#090d16" fill-opacity="0.88" stroke="#38bdf8" stroke-width="1.5" />
                <text x="24" y="35" font-family="Arial, sans-serif" font-size="18" fill="#38bdf8">🎵</text>
                <text x="50" y="35" font-family="Arial, sans-serif" font-size="18" font-weight="bold" fill="#ffffff">${safeTitle} • <tspan fill="#94a3b8" font-weight="normal">${safeArtist}</tspan></text>
            </g>
        </svg>
    `;

    return await sharp(formattedBase)
        .composite([{ input: Buffer.from(musicStickerSvg), top: 0, left: 0 }])
        .jpeg({ quality: 92 })
        .toBuffer();
}

/**
 * Mengonversi gambar 1080x1920 dan file lagu MP3 menjadi video MP4 berdurasi 15 detik (dimulai dari reff/drop bass)
 */
async function generateStoryVideo(formattedImageBuffer, track) {
    try {
        let audioPath = track?.filename ? path.join(AUDIO_DIR, track.filename) : null;
        if (!audioPath || !fs.existsSync(audioPath)) {
            const files = fs.existsSync(AUDIO_DIR) ? fs.readdirSync(AUDIO_DIR).filter(f => f.endsWith('.mp3')) : [];
            if (files.length > 0) {
                audioPath = path.join(AUDIO_DIR, files[0]);
            }
        }

        if (!audioPath || !fs.existsSync(audioPath)) {
            console.warn('[IGDirect] Audio MP3 tidak ditemukan, fallback ke unggah foto biasa.');
            return null;
        }

        const tempDir = path.join(os.tmpdir(), 'ig_story_video');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }

        const randId = Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const tempImg = path.join(tempDir, `img_${randId}.jpg`);
        const tempVid = path.join(tempDir, `vid_${randId}.mp4`);

        // Resize ke 720x1280 (HD 9:16) agar encoding FFmpeg di server sangat cepat (~2-3 detik di STB) dan hemat resource
        const scaledImgBuffer = await sharp(formattedImageBuffer)
            .resize(480, 854, { fit: 'fill' })
            .jpeg({ quality: 85 })
            .toBuffer();

        fs.writeFileSync(tempImg, scaledImgBuffer);

        // Ambil detik mulai tepat dari reff / drop bass lagu tanpa batasan clamp keliru
        const startSec = (typeof track?.reffSec === 'number' && !isNaN(track.reffSec)) 
            ? Math.max(0, track.reffSec) 
            : 0;

        // Encode video tepat 15 detik dengan libx264 ultrafast + aac stereo 44.1kHz
        // -stream_loop -1 menjamin musik TIDAK PERNAH terputus di tengah jalan meskipun file sampel pendek
        await execFileAsync(FFMPEG_BIN, [
            '-y',
            '-loop', '1',
            '-i', tempImg,
            '-ss', String(startSec),
            '-stream_loop', '-1',
            '-i', audioPath,
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-profile:v', 'baseline',
            '-level', '3.0',
            '-tune', 'stillimage',
            '-t', '10',
            '-pix_fmt', 'yuv420p',
            '-r', '15',
            '-crf', '28',
            '-c:a', 'aac',
            '-b:a', '96k',
            '-ar', '44100',
            '-ac', '2',
            '-shortest',
            '-movflags', '+faststart',
            tempVid
        ], { timeout: 90000 });

        if (fs.existsSync(tempVid)) {
            const videoBuffer = fs.readFileSync(tempVid);
            try { fs.unlinkSync(tempImg); } catch (e) {}
            try { fs.unlinkSync(tempVid); } catch (e) {}
            return {
                videoBuffer,
                durationMs: 15000,
                width: 720,
                height: 1280
            };
        }
    } catch (e) {
        console.warn('[IGDirect] Peringatan: Gagal merender video FFmpeg (fallback ke foto):', e.message);
    }
    return null;
}

/**
 * Mengonversi gambar 1080x1350 (4:5) dan file lagu MP3 menjadi video Feed berdurasi 15 detik
 */
async function generateFeedVideo(formattedImageBuffer, track) {
    try {
        let audioPath = track?.filename ? path.join(AUDIO_DIR, track.filename) : null;
        if (!audioPath || !fs.existsSync(audioPath)) {
            const files = fs.existsSync(AUDIO_DIR) ? fs.readdirSync(AUDIO_DIR).filter(f => f.endsWith('.mp3')) : [];
            if (files.length > 0) {
                audioPath = path.join(AUDIO_DIR, files[0]);
            }
        }

        if (!audioPath || !fs.existsSync(audioPath)) return null;

        const tempDir = path.join(os.tmpdir(), 'ig_feed_video');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }

        const randId = Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const tempImg = path.join(tempDir, `feed_img_${randId}.jpg`);
        const tempVid = path.join(tempDir, `feed_vid_${randId}.mp4`);

        // Resize ke 720x900 (aspek 4:5 standar Feed Instagram)
        const scaledImgBuffer = await sharp(formattedImageBuffer)
            .resize(720, 900, { fit: 'fill' })
            .jpeg({ quality: 90 })
            .toBuffer();

        fs.writeFileSync(tempImg, scaledImgBuffer);

        // Ambil detik mulai tepat dari reff / drop bass lagu tanpa batasan clamp keliru
        const startSec = (typeof track?.reffSec === 'number' && !isNaN(track.reffSec)) 
            ? Math.max(0, track.reffSec) 
            : 0;

        await execFileAsync(FFMPEG_BIN, [
            '-y',
            '-loop', '1',
            '-i', tempImg,
            '-ss', String(startSec),
            '-stream_loop', '-1',
            '-i', audioPath,
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-profile:v', 'baseline',
            '-level', '3.0',
            '-tune', 'stillimage',
            '-t', '10',
            '-pix_fmt', 'yuv420p',
            '-r', '15',
            '-crf', '28',
            '-c:a', 'aac',
            '-b:a', '96k',
            '-ar', '44100',
            '-ac', '2',
            '-shortest',
            '-movflags', '+faststart',
            tempVid
        ], { timeout: 90000 });

        if (fs.existsSync(tempVid)) {
            const videoBuffer = fs.readFileSync(tempVid);
            try { fs.unlinkSync(tempImg); } catch (e) {}
            try { fs.unlinkSync(tempVid); } catch (e) {}
            return {
                videoBuffer,
                durationMs: 15000,
                width: 720,
                height: 900
            };
        }
    } catch (e) {
        console.warn('[IGDirect] Gagal render Feed Video FFmpeg:', e.message);
    }
    return null;
}

/**
 * Publikasikan konten ke Instagram Story (Video bersuara lagu atau Foto fallback)
 */
async function publishToStory(imageBuffer, customTrack = null, options = {}) {
    const { sessionId, dsUserId } = getSessionCredentials();
    const track = customTrack || getRandomTrack();
    const formattedBuffer = await prepareImageForStory(imageBuffer, track, options);

    const csrf = await fetchCsrfToken(sessionId, dsUserId);
    const uploadId = Date.now().toString();
    const entityName = `fb_uploader_${uploadId}`;

    console.log(`[IGDirect] Menyiapkan konten Instagram Story dengan musik [${track.title} - ${track.artist}]...`);

    // Render video MP4 15 detik bersuara lagu nyata (Option B)
    const videoData = await generateStoryVideo(formattedBuffer, track);

    try {
        if (!sessionId) {
            triggerIgSessionExpiredAlert('Sesi Instagram kosong');
            throw new Error('Sesi Instagram belum dikonfigurasi.');
        }

        if (videoData && videoData.videoBuffer) {
            console.log(`[IGDirect] Mengunggah Story Video (MP4 bersuara musik nyata, size: ${videoData.videoBuffer.length} bytes)...`);

            // 1. Upload file binary video ke rupload_igvideo (720x1280)
            await axios.post(`https://www.instagram.com/rupload_igvideo/${entityName}`, videoData.videoBuffer, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'X-Instagram-Rupload-Params': JSON.stringify({
                        media_type: 2,
                        upload_id: uploadId,
                        upload_media_height: 1280,
                        upload_media_width: 720,
                        upload_media_duration_ms: videoData.durationMs
                    }),
                    'X-Entity-Name': entityName,
                    'X-Entity-Length': videoData.videoBuffer.length,
                    'X-Entity-Type': 'video/mp4',
                    'Offset': 0,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'video/mp4',
                    'Content-Length': videoData.videoBuffer.length
                },
                httpsAgent: ipv4Agent
            });

            // 2. Upload cover photo ke rupload_igphoto (wajib 720x1280 cocok dengan video)
            const coverBuffer = await sharp(formattedBuffer)
                .resize(720, 1280, { fit: 'fill' })
                .jpeg({ quality: 90 })
                .toBuffer();

            await axios.post(`https://www.instagram.com/rupload_igphoto/${entityName}`, coverBuffer, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'X-Instagram-Rupload-Params': JSON.stringify({
                        media_type: 2,
                        upload_id: uploadId,
                        upload_media_height: 1280,
                        upload_media_width: 720
                    }),
                    'X-Entity-Name': entityName,
                    'X-Entity-Length': coverBuffer.length,
                    'X-Entity-Type': 'image/jpeg',
                    'Offset': 0,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'image/jpeg',
                    'Content-Length': coverBuffer.length
                },
                httpsAgent: ipv4Agent
            });

            // Jeda 2.5 detik agar transcode server Instagram siap
            await new Promise(r => setTimeout(r, 2500));

            // 3. Konfigurasi penerbitan video ke Story
            const body = new URLSearchParams({
                upload_id: uploadId,
                source_type: '4',
                configure_mode: '1',
                video_result: ''
            }).toString();

            const configRes = await axios.post('https://www.instagram.com/api/v1/media/configure_to_story/?video=1', body, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                httpsAgent: ipv4Agent
            });

            const publishedMediaId = configRes.data?.media?.id || configRes.data?.media?.pk || uploadId;
            console.log(`[IGDirect] ✅ Berhasil terbit di Instagram Story (Video dengan Musik [${track.title}])! Media ID:`, publishedMediaId);
            return {
                success: true,
                mediaId: publishedMediaId,
                isVideo: true,
                videoBuffer: videoData.videoBuffer,
                imageBuffer: formattedBuffer,
                track
            };
        } else {
            // Fallback Foto Statis jika ffmpeg tidak tersedia
            console.log(`[IGDirect] Mengunggah konten ke Instagram Story (Mode Foto)...`);
            await axios.post(`https://www.instagram.com/rupload_igphoto/${entityName}`, formattedBuffer, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'X-Instagram-Rupload-Params': JSON.stringify({
                        media_type: 1,
                        upload_id: uploadId,
                        upload_media_height: 1920,
                        upload_media_width: 1080
                    }),
                    'X-Entity-Name': entityName,
                    'X-Entity-Length': formattedBuffer.length,
                    'X-Entity-Type': 'image/jpeg',
                    'Offset': 0,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'image/jpeg',
                    'Content-Length': formattedBuffer.length
                },
                httpsAgent: ipv4Agent
            });

            const body = new URLSearchParams({
                upload_id: uploadId,
                source_type: '4',
                configure_mode: '1'
            }).toString();

            const configRes = await axios.post('https://www.instagram.com/api/v1/media/configure_to_story/', body, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                httpsAgent: ipv4Agent
            });

            const publishedMediaId = configRes.data?.media?.id || configRes.data?.media?.pk || uploadId;
            console.log('[IGDirect] ✅ Berhasil terbit di Instagram Story (Foto)! Media ID:', publishedMediaId);
            return {
                success: true,
                mediaId: publishedMediaId,
                isVideo: false,
                videoBuffer: null,
                imageBuffer: formattedBuffer,
                track
            };
        }
    } catch (err) {
        checkAndNotifyIfSessionExpired(err);
        console.error('[IGDirect] ❌ Gagal menerbitkan Instagram Story:', err.response?.data || err.message);
        return {
            success: false,
            error: err.response?.data?.message || err.message,
            mediaId: null,
            isVideo: Boolean(videoData?.videoBuffer),
            videoBuffer: videoData?.videoBuffer || null,
            imageBuffer: formattedBuffer,
            track
        };
    }
}

/**
 * Hapus Story / Media di Instagram via Private API
 */
async function deleteInstagramStory(mediaId) {
    try {
        const { sessionId, dsUserId } = getSessionCredentials();
        if (!sessionId || !dsUserId) {
            console.warn('[IGDirect] Tidak ada credentials Instagram untuk menghapus story.');
            return { success: false, message: 'Tidak ada session Instagram.' };
        }
        const csrf = await fetchCsrfToken(sessionId, dsUserId);
        const cleanMediaId = String(mediaId).split('_')[0];

        const endpoints = [
            `https://www.instagram.com/api/v1/media/${cleanMediaId}/delete/?media_type=VIDEO`,
            `https://www.instagram.com/api/v1/media/${cleanMediaId}/delete/?media_type=PHOTO`,
            `https://i.instagram.com/api/v1/media/${cleanMediaId}/delete/`
        ];

        for (const url of endpoints) {
            try {
                const body = new URLSearchParams({
                    media_id: cleanMediaId,
                    _csrftoken: csrf,
                    _uid: dsUserId
                }).toString();

                const res = await axios.post(url, body, {
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                        'X-IG-App-ID': '936619743392459',
                        'X-CSRFToken': csrf,
                        'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                        'Content-Type': 'application/x-www-form-urlencoded'
                    },
                    httpsAgent: ipv4Agent
                });

                if (res.data?.did_delete || res.data?.status === 'ok') {
                    console.log(`[IGDirect] ✅ Berhasil menghapus story IG (Media ID: ${cleanMediaId})`);
                    return { success: true, data: res.data };
                }
            } catch (err) {
                console.warn(`[IGDirect] Percobaan hapus di ${url}:`, err.response?.data?.message || err.message);
            }
        }
        return { success: false, message: 'Instagram menolak request hapus media.' };
    } catch (e) {
        console.error('[IGDirect] Error deleteInstagramStory:', e.message);
        return { success: false, message: e.message };
    }
}

/**
 * Publikasikan konten ke Instagram Feed (Video dengan Musik Reff atau Foto fallback)
 */
async function publishToFeed(imageBuffer, caption = '', customTrack = null) {
    const { sessionId, dsUserId } = getSessionCredentials();
    const track = customTrack || getRandomTrack();
    const formattedBuffer = await prepareImageForFeed(imageBuffer, track);

    const csrf = await fetchCsrfToken(sessionId, dsUserId);
    const uploadId = Date.now().toString();
    const entityName = `fb_uploader_${uploadId}`;

    const fullCaption = (caption || 'Testimoni Pembayaran & Layanan Prioritas Ry-ITSolutions') + 
        `\n\n🎵 Musik: ${track.title} - ${track.artist}` +
        '\n\n---\n🌐 Website: https://ry-itsolutionts.web.id\n⚡ Unlock Sinyal • Tembak Paket • Cek CEIR\n#ryitsolutions #unlocksinyalsolo #testimoni #unlocksinyal';

    console.log(`[IGDirect] Mengunggah konten ke Instagram Feed dengan musik [${track.title}]...`);

    // Coba render Video MP4 15 detik dengan musik reff / jedag-jedug
    const videoData = await generateFeedVideo(formattedBuffer, track);

    if (videoData && videoData.videoBuffer) {
        try {
            console.log(`[IGDirect] Mengunggah Feed Video (MP4 bersuara musik nyata, size: ${videoData.videoBuffer.length} bytes)...`);

            // 1. Upload file binary video ke rupload_igvideo
            await axios.post(`https://www.instagram.com/rupload_igvideo/${entityName}`, videoData.videoBuffer, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'X-Instagram-Rupload-Params': JSON.stringify({
                        media_type: 2,
                        upload_id: uploadId,
                        upload_media_height: 900,
                        upload_media_width: 720,
                        upload_media_duration_ms: videoData.durationMs
                    }),
                    'X-Entity-Name': entityName,
                    'X-Entity-Length': videoData.videoBuffer.length,
                    'X-Entity-Type': 'video/mp4',
                    'Offset': 0,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'video/mp4',
                    'Content-Length': videoData.videoBuffer.length
                },
                httpsAgent: ipv4Agent
            });

            // 2. Upload cover photo ke rupload_igphoto
            const coverBuffer = await sharp(formattedBuffer)
                .resize(720, 900, { fit: 'fill' })
                .jpeg({ quality: 90 })
                .toBuffer();

            await axios.post(`https://www.instagram.com/rupload_igphoto/${entityName}`, coverBuffer, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'X-Instagram-Rupload-Params': JSON.stringify({
                        media_type: 2,
                        upload_id: uploadId,
                        upload_media_height: 900,
                        upload_media_width: 720
                    }),
                    'X-Entity-Name': entityName,
                    'X-Entity-Length': coverBuffer.length,
                    'X-Entity-Type': 'image/jpeg',
                    'Offset': 0,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'image/jpeg',
                    'Content-Length': coverBuffer.length
                },
                httpsAgent: ipv4Agent
            });

            await new Promise(r => setTimeout(r, 2500));

            // 3. Konfigurasi penerbitan video ke Feed
            const body = new URLSearchParams({
                upload_id: uploadId,
                caption: fullCaption,
                source_type: '4',
                video_result: '',
                clips_share_preview_to_feed: '1'
            }).toString();

            const configRes = await axios.post('https://www.instagram.com/api/v1/media/configure/?video=1', body, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'X-IG-App-ID': '936619743392459',
                    'X-CSRFToken': csrf,
                    'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                httpsAgent: ipv4Agent
            });

            const publishedMediaId = configRes.data?.media?.id || configRes.data?.media?.pk || uploadId;
            console.log(`[IGDirect] ✅ Berhasil terbit di Instagram Feed (Video dengan Musik [${track.title}])! Media ID:`, publishedMediaId);
            return {
                success: true,
                mediaId: publishedMediaId,
                isVideo: true,
                videoBuffer: videoData.videoBuffer,
                track
            };
        } catch (vidErr) {
            console.warn('[IGDirect] Upload feed video gagal, fallback ke posting foto feed:', vidErr.message);
        }
    }

    try {
        // Fallback Foto Statis ke Feed
        console.log(`[IGDirect] Mengunggah konten ke Instagram Feed (Mode Foto)...`);
        await axios.post(`https://www.instagram.com/rupload_igphoto/${entityName}`, formattedBuffer, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'X-IG-App-ID': '936619743392459',
                'X-CSRFToken': csrf,
                'X-Instagram-Rupload-Params': JSON.stringify({
                    media_type: 1,
                    upload_id: uploadId,
                    upload_media_height: 1350,
                    upload_media_width: 1080
                }),
                'X-Entity-Name': entityName,
                'X-Entity-Length': formattedBuffer.length,
                'X-Entity-Type': 'image/jpeg',
                'Offset': 0,
                'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                'Content-Type': 'image/jpeg',
                'Content-Length': formattedBuffer.length
            },
            httpsAgent: ipv4Agent
        });

        const body = new URLSearchParams({
            upload_id: uploadId,
            caption: fullCaption,
            source_type: '4'
        }).toString();

        const configRes = await axios.post('https://www.instagram.com/api/v1/media/configure/', body, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'X-IG-App-ID': '936619743392459',
                'X-CSRFToken': csrf,
                'Cookie': `sessionid=${sessionId}; ds_user_id=${dsUserId}; csrftoken=${csrf}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            httpsAgent: ipv4Agent
        });

        const publishedMediaId = configRes.data?.media?.id || configRes.data?.media?.pk || uploadId;
        console.log('[IGDirect] ✅ Berhasil terbit di Instagram Feed (Foto)! Media ID:', publishedMediaId);
        return {
            success: true,
            mediaId: publishedMediaId,
            isVideo: false,
            track
        };
    } catch (err) {
        checkAndNotifyIfSessionExpired(err);
        console.error('[IGDirect] ❌ Gagal menerbitkan Instagram Feed:', err.response?.data || err.message);
        return {
            success: false,
            error: err.response?.data?.message || err.message,
            mediaId: null,
            isVideo: false,
            track
        };
    }
}

async function generateSoftOpenSvg(theme, timestampWIB, dateWIB, bgOverride = null) {
    const targetW = 1080;
    const targetH = 1920;
    const dayKey = getWIBDayKey();
    const orderContent = (ORDER_CONTENT && ORDER_CONTENT[dayKey]) ? ORDER_CONTENT[dayKey].content : null;
    const content = orderContent || {
        badge: 'ONLINE & READY', eyebrow: 'STORY OPEN • ' + dayKey.toUpperCase(),
        head1: 'WE ARE', head2: 'OPEN!', cardTitle: 'LAYANAN PRIORITAS HARI INI',
        line1: 'Add Roamer • Cek Status CEIR • Klaim Garansi',
        line2: 'Telkomsel, Indosat, XL, Tri, SF',
        cta: 'Fast Response via WhatsApp & Web'
    };
    const bg = bgOverride || await getStoryBackgroundMarkup(theme);
    const photoDataUri = bg && bg.photoUsed ? getPhotoDataUri(bg.photoUsed) : null;
    const svg = renderV6(dayKey, content, photoDataUri);
    if (svg) return svg;
    // Fallback to gradient background if render fails
    const fallbackBg = bgOverride || await getStoryBackgroundMarkup(theme);
    return `<svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg"><defs>${fallbackBg.defs}</defs>${fallbackBg.body}</svg>`;
}

async function generateSoftDisclaimerSvg(theme, musicTrack, bgOverride = null) {
    const targetW = 1080;
    const targetH = 1920;
    const track = musicTrack || getRandomTrack();
    const safeTitle = escapeXml(track.title);
    const safeArtist = escapeXml(track.artist);
    const bg = bgOverride || await getStoryBackgroundMarkup(theme);

    return `
    <svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
            ${bg.defs}
            <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#0f172a" flood-opacity="0.04"/>
            </filter>
        </defs>

        ${bg.body}

        <!-- 1. Music Player Bar (In Safe Zone y=185) -->
        <g transform="translate(150, 185)" filter="url(#cardShadow)">
            <rect width="780" height="74" rx="37" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="1.8"/>
            <circle cx="44" cy="37" r="22" fill="#eff6ff" stroke="${theme.primaryColor}" stroke-width="1.5"/>
            <path d="M41 45V31l8-2v11" fill="none" stroke="${theme.primaryColor}" stroke-width="2" stroke-linecap="round"/>
            <circle cx="39" cy="44" r="3" fill="${theme.primaryColor}"/>
            <circle cx="47" cy="42" r="3" fill="${theme.primaryColor}"/>
            <text x="82" y="34" font-family="Arial, -apple-system, sans-serif" font-size="21" font-weight="bold" fill="#0f172a">${safeTitle.slice(0, 32)}</text>
            <text x="82" y="56" font-family="Arial, -apple-system, sans-serif" font-size="16" fill="#64748b">${safeArtist.slice(0, 36)}</text>
            <g transform="translate(680, 22)">
                <rect x="0" y="10" width="4" height="20" rx="2" fill="${theme.primaryColor}"/>
                <rect x="8" y="4" width="4" height="26" rx="2" fill="${theme.secondaryColor}"/>
                <rect x="16" y="14" width="4" height="16" rx="2" fill="${theme.primaryColor}"/>
                <rect x="24" y="2" width="4" height="28" rx="2" fill="${theme.secondaryColor}"/>
                <rect x="32" y="8" width="4" height="22" rx="2" fill="${theme.primaryColor}"/>
                <rect x="40" y="16" width="4" height="14" rx="2" fill="${theme.secondaryColor}"/>
            </g>
        </g>

        <!-- 2. Header Branding & ADD ROAMER Emblem -->
        <g transform="translate(480, 285)" filter="url(#cardShadow)">
            <rect width="120" height="120" rx="26" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="2.5"/>
            <image href="${getAddRoamerLogoUri()}" x="6" y="6" width="108" height="108" preserveAspectRatio="xMidYMid meet"/>
        </g>

        <!-- 3. Badge + Main Title (redesigned) -->
        <rect x="210" y="415" width="660" height="48" rx="24" fill="${theme.accentBadgeBg}" stroke="${theme.accentBadgeBorder}" stroke-width="1.6"/>
        <circle cx="242" cy="439" r="7" fill="${theme.primaryColor}"/>
        <text x="300" y="448" font-family="Arial, -apple-system, sans-serif" font-size="19" font-weight="bold" fill="${theme.accentBadgeText}" text-anchor="middle">EDUKASI &amp; TRANSPARANSI RESMI</text>
        <text x="540" y="525" font-family="Arial, -apple-system, sans-serif" font-size="62" font-weight="900" fill="#0f172a" text-anchor="middle" letter-spacing="1">DISCLAIMER</text>
        <text x="540" y="580" font-family="Arial, -apple-system, sans-serif" font-size="36" font-weight="900" fill="${theme.primaryColor}" text-anchor="middle" letter-spacing="1">LAYANAN ADD ROAMER</text>
        <text x="540" y="622" font-family="Arial, -apple-system, sans-serif" font-size="22" font-weight="500" fill="#64748b" text-anchor="middle">Wajib Dibaca Demi Keamanan &amp; Kenyamanan Bersama</text>

        <!-- 4. Card 1: Tidak Ada Permanen (redesigned) -->
        <g transform="translate(70, 685)" filter="url(#cardShadow)">
            <rect width="940" height="320" rx="26" fill="#fff1f2" stroke="#f43f5e" stroke-width="2"/>
            <rect x="30" y="24" width="48" height="48" rx="12" fill="#ffe4e6"/>
            <text x="54" y="56" font-family="Arial, sans-serif" font-size="26" text-anchor="middle" fill="#e11d48" font-weight="bold">i</text>
            <text x="96" y="57" font-family="Arial, -apple-system, sans-serif" font-size="28" font-weight="bold" fill="#9f1239">TIDAK ADA ADD ROAMER PERMANEN</text>
            <line x1="30" y1="92" x2="910" y2="92" stroke="#fecdd3" stroke-width="1.2"/>

            <text x="35" y="136" font-family="Arial, -apple-system, sans-serif" font-size="21" fill="#4c0519">Waspada penipuan oknum yang menjanjikan unblock permanen via Add Roamer.</text>
            <text x="35" y="178" font-family="Arial, -apple-system, sans-serif" font-size="21" fill="#4c0519">Secara teknis arsitektur operator selular, Add Roamer bersifat berjangka.</text>
            <text x="35" y="220" font-family="Arial, -apple-system, sans-serif" font-size="21" font-weight="bold" fill="#be123c">Tidak ada bypass Add Roamer yang bisa aktif seumur hidup.</text>
            <text x="35" y="262" font-family="Arial, -apple-system, sans-serif" font-size="19" fill="#881337">Patuhi aturan resmi agar IMEI &amp; perangkat Anda selalu aman terlindungi.</text>
        </g>

        <!-- 5. Card 2: Durasi Resmi (redesigned) -->
        <g transform="translate(70, 1025)" filter="url(#cardShadow)">
            <rect width="940" height="330" rx="26" fill="#f0fdf4" stroke="#10b981" stroke-width="2"/>
            <rect x="30" y="24" width="48" height="48" rx="12" fill="#dcfce7"/>
            <text x="54" y="56" font-family="Arial, sans-serif" font-size="26" text-anchor="middle" fill="#059669" font-weight="bold">✓</text>
            <text x="96" y="57" font-family="Arial, -apple-system, sans-serif" font-size="28" font-weight="bold" fill="#065f46">HANYA TERSEDIA OPSI 1 BULAN &amp; 3 BULAN</text>
            <line x1="30" y1="92" x2="910" y2="92" stroke="#bbf7d0" stroke-width="1.2"/>

            <text x="35" y="136" font-family="Arial, -apple-system, sans-serif" font-size="21" fill="#064e3b">Ry-ITSolutions hanya melayani paket resmi aktivasi 1 Bulan &amp; 3 Bulan.</text>
            <text x="35" y="178" font-family="Arial, -apple-system, sans-serif" font-size="21" fill="#064e3b">Mendukung All Operator Indonesia: Telkomsel, Indosat, XL, Tri, SF.</text>
            <text x="35" y="220" font-family="Arial, -apple-system, sans-serif" font-size="21" fill="#064e3b">Seluruh pengerjaan bergaransi penuh sesuai masa aktif yang dipilih.</text>
            <text x="35" y="262" font-family="Arial, -apple-system, sans-serif" font-size="21" font-weight="bold" fill="#047857">Transaksi 100% transparan, aman &amp; tercatat otomatis</text>
            <text x="52" y="298" font-family="Arial, -apple-system, sans-serif" font-size="21" font-weight="bold" fill="#065f46">ke dalam nota invoice digital resmi.</text>
        </g>

        <!-- 6. Footer Kontak Resmi & Web (redesigned) -->
        <g transform="translate(70, 1400)" filter="url(#cardShadow)">
            <rect width="940" height="180" rx="24" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="2"/>
            <text x="470" y="50" font-family="Arial, -apple-system, sans-serif" font-size="24" font-weight="bold" fill="#0f172a" text-anchor="middle">Konsultasi Resmi &amp; Cek IMEI</text>

            <g transform="translate(320, 82)">
                <circle cx="0" cy="0" r="13" fill="none" stroke="${theme.primaryColor}" stroke-width="2.5"/>
                <ellipse cx="0" cy="0" rx="5.5" ry="13" fill="none" stroke="${theme.primaryColor}" stroke-width="2"/>
                <line x1="-13" y1="0" x2="13" y2="0" stroke="${theme.primaryColor}" stroke-width="2"/>
            </g>
            <text x="350" y="90" font-family="Arial, -apple-system, sans-serif" font-size="30" font-weight="bold" fill="${theme.primaryColor}">ry-itsolutionts.web.id</text>
            <text x="470" y="126" font-family="Arial, -apple-system, sans-serif" font-size="18" fill="#64748b" text-anchor="middle">Ry-ITSolutions Solusi Digital &amp; Jaringan Terpercaya</text>
        </g>
    </svg>
    `;
}

/**
 * Buat dan Publikasikan Banner "OPEN TODAY" & "DISCLAIMER" ke Story
 */
async function publishOpenStory(options = {}) {
    const theme = getSoftDailyTheme();
    const timestampWIB = new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
    const dateWIB = new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const openTrack = getRandomTrack();
    const disclaimerTrack = getRandomTrack();

    // Satu latar untuk kedua story agar mode sekali pakai tidak memilih foto yang sama secara paralel.
    const storyBg = await getStoryBackgroundMarkup(theme);
    const [openSvg, disclaimerSvg] = await Promise.all([
        generateSoftOpenSvg(theme, timestampWIB, dateWIB, storyBg),
        generateSoftDisclaimerSvg(theme, disclaimerTrack, storyBg)
    ]);

    const [openBuffer, disclaimerBuffer] = await Promise.all([
        sharp(Buffer.from(openSvg)).jpeg({ quality: 95 }).toBuffer(),
        sharp(Buffer.from(disclaimerSvg)).jpeg({ quality: 95 }).toBuffer()
    ]);

    const results = {
        openStory: { instagram: null, whatsapp: null },
        disclaimerStory: { instagram: null, whatsapp: null }
    };

    // 1. Publikasi Story 1: "WE ARE OPEN!"
    try {
        results.openStory.instagram = await publishToStory(openBuffer, openTrack, { isFullScreen: true, hasMusicSticker: false });
    } catch (igErr) {
        console.error('[publishOpenStory] Gagal publish IG Story 1 (Open):', igErr.message);
        results.openStory.instagramError = igErr.message;
    }

    if (!options.igOnly) {
        try {
            const { publishWhatsAppStory } = require('./waBot');
            if (typeof publishWhatsAppStory === 'function') {
                const captionStory1 = `📢 *Ry-ITSolutions BUKA HARI INI!*\n\n` +
                    `⚡ Layanan Add Roamer (1 Bulan & 3 Bulan)\n` +
                    `🔍 Cek Status CEIR & Garansi\n\n` +
                    `🗓️ ${dateWIB}\n` +
                    `⏰ Buka: ${timestampWIB} WIB\n\n` +
                    `🌐 https://ry-itsolutionts.web.id`;
                // BUG A(d): WA merender medianya sendiri — JANGAN pinjam dari hasil Instagram
                // BUG A(c): generateStoryVideo() bisa null → label media jujur, jangan klaim "video bermusik" kalau foto
                const videoData1 = await generateStoryVideo(openBuffer, openTrack);
                const mediaToSend1 = videoData1?.videoBuffer || openBuffer;
                const isVid1 = Boolean(videoData1?.videoBuffer);
                results.openStory.whatsapp = await publishWhatsAppStory(mediaToSend1, captionStory1, isVid1);
            }
        } catch (waErr) {
            console.warn('[publishOpenStory] Warning saat posting WA Story 1 (Open):', waErr.message);
            results.openStory.whatsappError = waErr.message;
        }
    }

    // Jeda 2 detik sebelum mempublikasikan Story 2 (Disclaimer)
    await new Promise(r => setTimeout(r, 2000));

    // 2. Publikasi Story 2: "DISCLAIMER ADD ROAMER"
    try {
        results.disclaimerStory.instagram = await publishToStory(disclaimerBuffer, disclaimerTrack, { isFullScreen: true, hasMusicSticker: true });
    } catch (igErr2) {
        console.error('[publishOpenStory] Gagal publish IG Story 2 (Disclaimer):', igErr2.message);
        results.disclaimerStory.instagramError = igErr2.message;
    }

    if (!options.igOnly) {
        try {
            const { publishWhatsAppStory } = require('./waBot');
            if (typeof publishWhatsAppStory === 'function') {
                const captionStory2 = `⚠️ *DISCLAIMER RESMI ADD ROAMER*\n\n` +
                    `❌ *Tidak ada Add Roamer yang permanen.* Waspada penipuan!\n` +
                    `✅ *Hanya tersedia opsi 1 Bulan & 3 Bulan* (All Operator).\n\n` +
                    `🛡️ Garansi penuh & nota transaksi digital resmi.\n` +
                    `🌐 https://ry-itsolutionts.web.id`;
                // BUG A(d): WA merender medianya sendiri — JANGAN pinjam dari hasil Instagram
                // BUG A(c): generateStoryVideo() bisa null → label media jujur, jangan klaim "video bermusik" kalau foto
                const videoData2 = await generateStoryVideo(disclaimerBuffer, disclaimerTrack);
                const mediaToSend2 = videoData2?.videoBuffer || disclaimerBuffer;
                const isVid2 = Boolean(videoData2?.videoBuffer);
                results.disclaimerStory.whatsapp = await publishWhatsAppStory(mediaToSend2, captionStory2, isVid2);
            }
        } catch (waErr2) {
            console.warn('[publishOpenStory] Warning saat posting WA Story 2 (Disclaimer):', waErr2.message);
            results.disclaimerStory.whatsappError = waErr2.message;
        }
    }

    const anySuccess = results.openStory.instagram || results.openStory.whatsapp ||
        results.disclaimerStory.instagram || results.disclaimerStory.whatsapp;

    if (!anySuccess) {
        throw new Error('Gagal memposting Story Open & Disclaimer ke Instagram maupun WhatsApp Story.');
    }

    return results;
}

async function generateNewServiceSvg(theme, serviceName, speed, timestampWIB, dateWIB) {
    const targetW = 1080;
    const targetH = 1920;
    const speedLabel = (speed || 'fast').toUpperCase();
    const bg = await getStoryBackgroundMarkup(theme);

    return `
    <svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg">
        <defs>
            ${bg.defs}
            <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#0f172a" flood-opacity="0.04"/>
            </filter>
        </defs>

        <!-- Background: foto curated hari ini / gradient fallback -->
        ${bg.body}

        <!-- Top Branding Logo (y=220) -->
        <g transform="translate(475, 220)" filter="url(#cardShadow)">
            <rect width="130" height="130" rx="28" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="2.5"/>
            <image href="${getAddRoamerLogoUri()}" x="8" y="8" width="114" height="114" preserveAspectRatio="xMidYMid meet"/>
        </g>

        <!-- Status Pill Badge -->
        <rect x="345" y="380" width="390" height="46" rx="23" fill="#dbeafe" stroke="#93c5fd" stroke-width="1.8"/>
        <circle cx="375" cy="403" r="7" fill="${theme.primaryColor}"/>
        <text x="550" y="411" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="19" font-weight="bold" fill="${theme.primaryColor}" text-anchor="middle">NEW SERVICE RELEASE</text>

        <!-- Main Headlines -->
        <text x="540" y="500" font-family="'Plus Jakarta Sans', Arial, -apple-system, sans-serif" font-size="70" font-weight="900" fill="#0f172a" text-anchor="middle" letter-spacing="1">MENU BARU HADIR!</text>
        <text x="540" y="560" font-family="'Plus Jakarta Sans', Arial, -apple-system, sans-serif" font-size="38" font-weight="900" fill="${theme.primaryColor}" text-anchor="middle" letter-spacing="1.5">${escapeXml(serviceName)}</text>
        <text x="540" y="605" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="23" font-weight="500" fill="#64748b" text-anchor="middle">Resmi Dibuka • ${dateWIB}</text>

        <!-- Highlight Card (y=650, height=530) -->
        <g transform="translate(70, 650)" filter="url(#cardShadow)">
            <rect width="940" height="530" rx="30" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
            
            <text x="470" y="64" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="28" font-weight="bold" fill="#0f172a" text-anchor="middle">DETAIL LAYANAN TERBARU</text>
            <line x1="60" y1="96" x2="880" y2="96" stroke="#e2e8f0" stroke-width="1.5"/>

            <!-- Item 1: Nama Layanan & Garansi -->
            <rect x="50" y="130" width="60" height="60" rx="16" fill="#eff6ff"/>
            <text x="80" y="170" font-family="Arial, sans-serif" font-size="30" fill="${theme.primaryColor}" text-anchor="middle">⚡</text>
            <text x="135" y="156" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="29" font-weight="bold" fill="#0f172a">${escapeXml(serviceName)}</text>
            <text x="135" y="192" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="22" fill="#475569">Jalur Khusus Prioritas Resmi &amp; 100% Bergaransi Sinyal</text>

            <!-- Item 2: Kecepatan Proses -->
            <rect x="50" y="260" width="60" height="60" rx="16" fill="#f0fdf4"/>
            <text x="80" y="300" font-family="Arial, sans-serif" font-size="30" fill="#16a34a" text-anchor="middle">🚀</text>
            <text x="135" y="286" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="28" font-weight="bold" fill="#0f172a">Mode Pengerjaan: Server ${speedLabel}</text>
            <text x="135" y="322" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="22" fill="#475569">Langsung diantrekan ke server kloter aktif tanpa jeda lama</text>

            <!-- Item 3: Transparan Tanpa Drama -->
            <rect x="50" y="390" width="60" height="60" rx="16" fill="#fef3c7"/>
            <text x="80" y="430" font-family="Arial, sans-serif" font-size="30" fill="#d97706" text-anchor="middle">🛡️</text>
            <text x="135" y="416" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="28" font-weight="bold" fill="#0f172a">All Operator &amp; Transparan</text>
            <text x="135" y="452" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="22" fill="#059669">Nota &amp; kartu garansi digital otomatis tersimpan di web</text>
        </g>

        <!-- Footer Card -->
        <g transform="translate(70, 1220)" filter="url(#cardShadow)">
            <rect width="940" height="210" rx="26" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
            <text x="470" y="56" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="26" font-weight="bold" fill="#0f172a" text-anchor="middle">Pemesanan &amp; Cek Layanan Via Website / WA</text>
            <text x="470" y="116" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="36" font-weight="900" fill="${theme.primaryColor}" text-anchor="middle">ry-itsolutionts.web.id</text>
            <text x="470" y="166" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="21" fill="#64748b" text-anchor="middle">Pengerjaan otomatis bergaransi resmi • Slot terbatas!</text>
        </g>
    </svg>
    `;
}

async function publishNewServiceStory(serviceName, speed = "fast") {
    const theme = getSoftDailyTheme();
    const dateWIB = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const timestampWIB = new Date().toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });
    const track = getRandomTrack();

    const svg = await generateNewServiceSvg(theme, serviceName, speed, timestampWIB, dateWIB);
    const buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer();

    const results = { instagram: null, whatsapp: null };

    // 1. Instagram Story
    try {
        results.instagram = await publishToStory(buffer, track, { isFullScreen: true, hasMusicSticker: true });
    } catch (igErr) {
        console.error('[publishNewServiceStory] Gagal publish IG Story:', igErr.message);
        results.instagramError = igErr.message;
    }

    // 2. WhatsApp Story (STRICTLY NO PRICING MENTIONED)
    try {
        const { publishWhatsAppStory } = require('./waBot');
        if (typeof publishWhatsAppStory === 'function') {
            const caption = `🔥 *NEW RELEASE: ${serviceName}!*\n\n` +
                `Layanan baru *${serviceName}* kini resmi tersedia di Ry-ITSolutions!\n` +
                `• Kecepatan Proses: *${speed.toUpperCase()}*\n` +
                `• Aktivasi sinyal all operator & 100% bergaransi resmi\n\n` +
                `🛡️ *Semua Bergaransi Tanpa Drama*\n` +
                `🗓️ ${dateWIB} (${timestampWIB} WIB)\n\n` +
                `🌐 Cek & Order Sekarang: https://ry-itsolutionts.web.id/add-roamer`;
            // BUG A(d): WA merender medianya sendiri — JANGAN pinjam dari hasil Instagram
            // BUG A(c): generateStoryVideo() bisa null → label media jujur
            const videoData = await generateStoryVideo(buffer, track);
            const mediaToSend = videoData?.videoBuffer || buffer;
            const isVid = Boolean(videoData?.videoBuffer);
            results.whatsapp = await publishWhatsAppStory(mediaToSend, caption, isVid);
        }
    } catch (waErr) {
        console.warn('[publishNewServiceStory] Gagal publish WA Story:', waErr.message);
        results.whatsappError = waErr.message;
    }

    return results;
}

/**
 * Parser Pesan Rivera Group & Story WA menggunakan Gemini AI (Multimodal) dengan Fallback Heuristik Per-Baris
 * @param {string} rawText
 * @param {object} options - { imageBuffer?: Buffer|null, mimeType?: string, source?: string }
 */
async function parseRiveraMessage(rawText = '', options = {}) {
    const safeText = String(rawText || '').trim();
    const { imageBuffer = null, mimeType = 'image/jpeg', source = '' } = options || {};

    if (!safeText && !imageBuffer) {
        return { type: "IRRELEVANT" };
    }

    // 0. Cek apakah ada indikasi intake / pesanan dibuka (OPEN / ON / READY / LAST LIST / SENT SAMPE / DONE BESOK / DONE MALEM)
    const hasOpenKeywords = /\b(ON|OPEN|READY|GAS|LANJUT)\b|(?:LAST\s*LIST)|(?:SENT|KIRIM)\s*(?:SAMPE|SAMPAI|S\/D)|(?:DONE\s*(?:MALEM|MALAM|BESOK|NANTI|SORE|PAGI|SIANG))/i.test(safeText);

    // 1. Deteksi Cepat untuk Pesan Penyelesaian Antrean (HANYA jika tidak ada gambar & tidak ada kata buka/intake/ETA)
    const isStrictDoneAll = !imageBuffer && !hasOpenKeywords && /(\bdone\s*all\b|\b(done|selesai)\s*semua\b|\bsemua\s*(?:sudah\s*)?done\b|\bslow\s*(?:3b\s*)?done\s*all\b|\bfast\s*done\s*all\b|\bkloter\s*(?:ini\s*)?(?:sudah\s*)?done\b)/i.test(safeText);

    if (isStrictDoneAll) {
        const upper = safeText.toUpperCase();
        const isFast = upper.includes("FAST");
        const isSlow = upper.includes("SLOW") || upper.includes("3B") || !isFast;

        let doneTitle = "DONE 3B SLOW";
        let services = [];

        if (isSlow && !isFast) {
            doneTitle = "DONE 3B SLOW";
            services = [
                { name: "3B SF SLOW", status: "DONE", desc: "Antrean Kloter Ini Sudah Selesai Diproses" }
            ];
        } else if (isFast && !isSlow) {
            doneTitle = "DONE 3B FAST";
            services = [
                { name: "3B SF FAST", status: "DONE", desc: "Antrean Fast Sudah Selesai Diproses" }
            ];
        } else {
            doneTitle = "DONE ALL";
            services = [
                { name: "3B SF SLOW", status: "DONE", desc: "Antrean Selesai Diproses" },
                { name: "3B SF FAST", status: "DONE", desc: "Antrean Selesai Diproses" }
            ];
        }

        return {
            type: "DONE_NOTIFICATION",
            title: doneTitle,
            badge: "BATCH COMPLETED • SELESAI",
            services: services,
            cutoffTime: null,
            cutoffDay: null,
            note: "3B SF Slow Selesai Diproses • Cek Status Resmi di Web"
        };
    }

    // 2. Coba Analisa dengan Google Gemini AI (Mendukung Multimodal Teks + Gambar Story)
    try {
        const { dbGet } = require('../config/db');
        const row = await dbGet("SELECT value FROM settings WHERE key = 'gemini_api_key'");
        const geminiApiKey = row?.value || process.env.GEMINI_API_KEY;

        if (geminiApiKey) {
            const prompt = `Kamu adalah AI parser pesan & gambar Story WA server provider sinyal/roamer${source ? ` (Sumber: ${source})` : ''}.
Tugasmu adalah menganalisis pesan teks dan/atau gambar Story WA berikut lalu mengonversinya menjadi data JSON terstruktur.
Jika ada gambar terlampir, baca seluruh teks/informasi open/close/jam cut-off yang ada di dalam gambar tersebut.

ATURAN WAJIB (SANGAT KETAT):
1. DILARANG KERAS menyebutkan nama atau kata "Rivera" dalam nama layanan, deskripsi, atau catatan.
2. DILARANG KERAS menyebutkan nama "Smartfren". Gunakan SELALU istilah "SF" (contoh: "3B SF SLOW", "3B SF FAST"). Jika ada penyebutan "IND" atau "EXE", gunakan "3B IND EXE" (DILARANG KERAS mengubah menjadi Indosat).
3. Jika pesan menyebut "3B" saja tanpa kata "FAST" atau "EXE" (contoh: "3B done besok malam last list besok pagijam 11:00 wib ya"), petakan ke "3B SF SLOW".
4. ATURAN BAHASA SANTAI / TYPO:
   - Kata "done besok", "done malem", "done malam", "last list", "open", "gas", "lanjut", "sent sampe" menandakan layanan BUKA ("READY"), BUKAN selesai antrean ("DONE_NOTIFICATION")!
   - Contoh nyata: "3B done besok malam last list besok pagijam 11:00 wib ya" -> type: "SLOT_UPDATE", services: [{ name: "3B SF SLOW", status: "READY", desc: "Done Besok Malam • Last List Besok 11:00 WIB" }], cutoffTime: "11:00", cutoffDay: "tomorrow".
5. Jika pesan menyebutkan "EXE CLOSE" atau "EXE OFF" atau "EXE AKUN MODAR", HANYA layanan "3B IND EXE" yang berstatus "CLOSED". Layanan 3B SF Fast dan Slow TIDAK BOLEH ditutup dan tipe pesan HARUS "PARTIAL_CLOSE", BUKAN "FULL_CLOSE"!
6. DILARANG KERAS menyertakan nominal harga, angka rupiah (Rp/k/rb/ribu). Hapus total semua info harga!
7. Tentukan type pesan:
   - "SLOT_UPDATE": jika ada layanan yang buka/on/ready (termasuk "DONE MALEM", "DONE BESOK", "LAST LIST", "ON", "READY", "OPEN", "GAS", "LANJUT", "SENT SAMPAI").
   - "PARTIAL_CLOSE": jika salah satu layanan full/off sementara layanan lain masih open (misal "FAST ON\n1B CLOSE" atau "EXE CLOSE").
   - "FULL_CLOSE": HANYA jika SEMUA layanan ditutup/off/selesai secara eksplisit (seperti "CLOSE ALL", "OFF SEMUA").
   - "DONE_NOTIFICATION": HANYA jika berisi pengumuman antrean pesanan kloter ini sudah selesai semua (contoh: "DONE ALL", "SLOW 3B DONE ALL").
   - "IRRELEVANT": jika hanya obrolan umum / stiker / promosi non-status tanpa info status layanan.
8. Ekstrak batas waktu list / cut-off jika disebutkan:
   - "cutoffTime": string format "HH:MM" (24 jam, misal "11:00" atau "15:00") atau null jika tidak disebutkan.
   - "cutoffDay": "today" | "tomorrow" | null (gunakan "tomorrow" jika menyebut "besok", atau "today" jika hari ini/tidak menyebut besok tapi ada jam cut-off).
9. Ekstrak daftar layanan (services):
   - "name": nama layanan (contoh: "3B SF SLOW", "3B SF FAST", "1B DIGIPOS / INBOUND", "3B IND EXE").
   - "status": "READY" atau "FULL_SLOT" atau "CLOSED".
   - "desc": deskripsi singkat status/waktu pengerjaan tanpa harga.
10. Output HANYA JSON murni tanpa blok markdown/backticks:
{
  "type": "PARTIAL_CLOSE",
  "title": "UPDATE SLOT",
  "badge": "UPDATE STATUS LAYANAN",
  "cutoffTime": null,
  "cutoffDay": null,
  "services": [
    { "name": "3B SF FAST", "status": "READY", "desc": "Prioritas Server Aktif" }
  ],
  "note": "3B SF Fast Ready"
}

Pesan / Caption:
${safeText || '(Tidak ada teks caption, analisa isi gambar terlampir)'}`;

            const contentParts = [{ text: prompt }];
            if (imageBuffer && Buffer.isBuffer(imageBuffer)) {
                contentParts.push({
                    inlineData: {
                        mimeType: mimeType || 'image/jpeg',
                        data: imageBuffer.toString('base64')
                    }
                });
            }

            for (const model of ["gemini-2.5-flash", "gemini-1.5-flash", "gemini-flash-latest"]) {
                try {
                    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ contents: [{ parts: contentParts }] })
                    });
                    const data = await res.json();
                    let text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
                    if (text) {
                        text = text.replace(/```json/gi, '').replace(/```/g, '').trim();
                        const parsed = JSON.parse(text);
                        if (parsed && parsed.type) {
                            if (Array.isArray(parsed.services)) {
                                parsed.services.forEach(s => {
                                    if (s.name) s.name = s.name.replace(/smartfren/gi, 'SF').replace(/rivera/gi, '').trim();
                                    if (s.desc) s.desc = s.desc.replace(/smartfren/gi, 'SF').replace(/rivera/gi, '').replace(/rp\s*\d+[\d.,]*/gi, '').trim();
                                });
                            }
                            if (parsed.cutoffTime && /^\d{1,2}[.:]\d{2}$/.test(String(parsed.cutoffTime).trim())) {
                                const [hh, mm] = String(parsed.cutoffTime).trim().replace('.', ':').split(':');
                                parsed.cutoffTime = `${hh.padStart(2, '0')}:${mm}`;
                            } else {
                                parsed.cutoffTime = null;
                            }
                            parsed.cutoffDay = ['today', 'tomorrow'].includes(parsed.cutoffDay) ? parsed.cutoffDay : (parsed.cutoffTime ? 'today' : null);

                            if (parsed.type === "SLOT_UPDATE" || parsed.type === "PARTIAL_CLOSE" || parsed.type === "FULL_CLOSE") {
                                const isCloseAll = parsed.type === "FULL_CLOSE";
                                const syncd = syncRiveraDailyServices(parsed.services || [], isCloseAll);
                                parsed.services = syncd;

                                const fastServices = syncd.filter(s => !s.name.toUpperCase().includes("SLOW"));
                                const hasAnyFastReady = fastServices.some(s => s.status === "READY");
                                const hasAnyFastClosed = fastServices.some(s => s.status !== "READY");
                                const isAllFastClosed = isCloseAll || (fastServices.length > 0 && !hasAnyFastReady);

                                if (isAllFastClosed) {
                                    parsed.type = "FULL_CLOSE";
                                    parsed.title = "CLOSED";
                                    parsed.badge = "ORDERAN KLOTER CLOSED";
                                    parsed.services = syncd.filter(s => !s.name.toUpperCase().includes("SLOW"));
                                    if (parsed.services.length === 0) {
                                        parsed.services = [{ name: "3B SF FAST", status: "CLOSED", desc: "Kloter Ditutup Sementara" }];
                                    }
                                    parsed.note = "3B Slow Tetap Tersedia • Sampai Jumpa di Kloter Berikutnya";
                                } else if (hasAnyFastClosed && hasAnyFastReady) {
                                    parsed.type = "PARTIAL_CLOSE";
                                    parsed.title = "UPDATE SLOT";
                                    parsed.badge = "UPDATE STATUS LAYANAN";
                                    parsed.note = "Sebagian Jalur Tutup • Jalur Lain Ready";
                                } else {
                                    parsed.type = "SLOT_UPDATE";
                                    parsed.title = "READY";
                                    parsed.badge = "LIVE SERVER UPDATE";
                                }
                            }
                            // Jalur Gemini: jadwal buka per layanan tetap diambil dari teks asli,
                            // sehingga "3B FAST ON JAM 12:00 WIB" tidak hilang jadi cut-off SLOW.
                            try {
                                const { extractServiceOpenSchedules } = require('./riveraScheduleParser');
                                const sched = extractServiceOpenSchedules(safeText);
                                parsed.openSchedules = sched.schedules;
                                if (Array.isArray(parsed.services)) {
                                    for (const svc of ['fast', 'oneB', 'exe']) {
                                        const at = sched.schedules[svc];
                                        if (!at) continue;
                                        const hit = parsed.services.find(s => {
                                            const n = (s.name || '').toUpperCase();
                                            if (svc === 'fast') return n.includes('FAST') && !n.includes('EXE') && !n.includes('IND');
                                            if (svc === 'oneB') return n.includes('1B') || n.includes('DIGIPOS');
                                            return n.includes('EXE') || n.includes('IND');
                                        });
                                        if (hit && hit.status !== 'CLOSED') {
                                            hit.openAt = at;
                                            hit.desc = `${hit.desc ? hit.desc + ' • ' : ''}Buka ${at} WIB`;
                                        }
                                    }
                                }
                            } catch (schedErr) {}
                            return parsed;
                        }
                    }
                } catch (mErr) {
                    // Coba model berikutnya
                }
            }
        }
    } catch (e) {
        console.warn('[parseRiveraMessage] Gemini parsing fallback:', e.message);
    }

    // 3. Fallback Heuristik Lokal Per-Baris (Zero failure risk)
    if (!safeText) {
        return { type: "IRRELEVANT" };
    }

    const upper = safeText.toUpperCase();
    const lines = safeText.split(/\r?\n|[;,]+/).map(l => l.trim()).filter(Boolean);

    // Ekstrak jam cut-off / last list.
    // Baris layanan yang menyebut jam buka (mis. "3B FAST ON JAM 12:00 WIB") DIKECUALIKAN,
    // supaya jam jadwal buka Fast/1B/EXE tidak tertelan jadi cut-off 3B SLOW.
    let fallbackCutoffTime = null;
    let fallbackCutoffDay = null;
    const { extractServiceOpenSchedules, extractSlowCutoff } = require('./riveraScheduleParser');
    const openSchedules = extractServiceOpenSchedules(safeText);
    const slowCutoff = extractSlowCutoff(safeText, openSchedules.scheduledLines);
    if (slowCutoff) {
        fallbackCutoffTime = slowCutoff.time;
        fallbackCutoffDay = slowCutoff.day;
    }

    const isCloseAll = /(CLOSE\s*ALL|OFF\s*SEMUA|TUTUP\s*SEMUA|FULL\s*SEMUA|STOP\s*ORDER|KLOTER\s*CLOSED|SEMUA\s*OFF)/i.test(upper);
    const isExeOnlyClose = upper.includes("EXE") && /(OFF|FULL|TUTUP|CLOSE|STOP|MODAR)/i.test(upper) && !/(FAST|1B|DIGIPOS|SLOW)/i.test(upper) && !isCloseAll;
    const services = [];

    const CLOSED_RE = /\b(OFF|FULL|TUTUP|CLOSE|CLOSED|STOP|PENDING|MODAR)\b/i;
    const OPEN_RE = /\b(ON|OPEN|READY|GAS|LANJUT)\b|(?:LAST\s*LIST)|(?:DONE\s*(?:MALEM|MALAM|BESOK|NANTI|SORE|PAGI|SIANG))/i;

    const evalServiceInLines = (matcherRe) => {
        const matchedLines = lines.filter(l => matcherRe.test(l));
        if (matchedLines.length === 0) return null;
        // Jika ada kata buka di baris yang sama, prioritaskan OPEN kecuali ada kata tutup tanpa kata buka
        let hasClosed = false;
        let hasOpen = false;
        for (const l of matchedLines) {
            if (CLOSED_RE.test(l)) hasClosed = true;
            if (OPEN_RE.test(l)) hasOpen = true;
        }
        if (hasClosed && !hasOpen) return 'CLOSED';
        return 'READY';
    };

    // Deteksi SLOW (termasuk sebutan "3B" saja tanpa FAST/EXE/1B yang disertai kata buka)
    const slowStatus = evalServiceInLines(/\b(3B\s*SF\s*SLOW|3B\s*SLOW|SLOW)\b/i);
    const generic3BOnly = /\b3B\b/i.test(upper) && !/\b(FAST|EXE|1B|DIGIPOS|INBOUND)\b/i.test(upper);
    if (slowStatus) {
        services.push({
            name: "3B SF SLOW",
            status: slowStatus,
            desc: slowStatus === 'CLOSED'
                ? "Full Slot / Ditutup Sementara"
                : (fallbackCutoffTime ? `Done Malam • Last List ${fallbackCutoffDay === 'tomorrow' ? 'Besok ' : ''}${fallbackCutoffTime} WIB` : "Done Malam • Sent s/d Sore")
        });
    } else if (generic3BOnly && (hasOpenKeywords || fallbackCutoffTime)) {
        const isClosedGeneric = CLOSED_RE.test(upper) && !hasOpenKeywords;
        services.push({
            name: "3B SF SLOW",
            status: isClosedGeneric ? "CLOSED" : "READY",
            desc: isClosedGeneric
                ? "Full Slot / Ditutup Sementara"
                : (fallbackCutoffTime ? `Done Malam • Last List ${fallbackCutoffDay === 'tomorrow' ? 'Besok ' : ''}${fallbackCutoffTime} WIB` : "Done Malam • Sent s/d Sore")
        });
    }

    // Deteksi FAST (evaluasi per baris agar "FAST ON\n1B CLOSE" tidak tertimpa)
    const fastStatus = evalServiceInLines(/\b(3B\s*SF\s*FAST|3B\s*FAST|FAST)\b/i);
    if (fastStatus) {
        services.push({
            name: "3B SF FAST",
            status: fastStatus,
            desc: fastStatus === 'CLOSED' ? "Full Slot / Ditutup Sementara" : "Prioritas Server Aktif"
        });
    }

    // Deteksi 1B / DIGIPOS
    const oneBStatus = evalServiceInLines(/\b(1B|DIGIPOS|INBOUND)\b/i);
    if (oneBStatus) {
        services.push({
            name: "1B DIGIPOS / INBOUND",
            status: oneBStatus,
            desc: oneBStatus === 'CLOSED' ? "Full Slot / Ditutup Sementara" : "Inbound • On"
        });
    }

    // Deteksi 3B IND EXE / INB EXE
    const exeStatus = evalServiceInLines(/\b(EXE|3B\s*IND|3B\s*INB)\b/i);
    if (exeStatus) {
        services.push({
            name: "3B IND EXE",
            status: exeStatus,
            desc: exeStatus === 'CLOSED' ? "Full Slot / Ditutup Sementara" : "Jalur Khusus 3B IND EXE • Ready"
        });
    }

    // Jika yang close HANYA EXE, pastikan 3B SF FAST dan 3B SF SLOW tetap terdaftar sebagai READY
    if (isExeOnlyClose) {
        if (!services.some(s => s.name === "3B SF FAST")) {
            services.unshift({
                name: "3B SF FAST",
                status: "READY",
                desc: "Prioritas Server Aktif"
            });
        }
        if (!services.some(s => s.name === "3B SF SLOW")) {
            services.push({
                name: "3B SF SLOW",
                status: "READY",
                desc: "Done Malam • Sent s/d Sore"
            });
        }
    }

    // Jika ada kata umum KLOTER / SLOT tanpa menyebut nama layanan spesifik
    if (services.length === 0 && (upper.includes("KLOTER") || upper.includes("SLOT")) && !isCloseAll) {
        const isClosed = CLOSED_RE.test(upper) && !hasOpenKeywords;
        services.push({
            name: "3B SF",
            status: isClosed ? "CLOSED" : "READY",
            desc: isClosed ? "Full Slot / Ditutup Sementara" : "Slot Tersedia Hari Ini"
        });
    }

    if (services.length === 0 && !isCloseAll) {
        return { type: "IRRELEVANT" };
    }

    // Sinkronkan status dengan catatan layanan aktif hari ini (Daily State)
    const synchronizedServices = syncRiveraDailyServices(services, isCloseAll);

    // Evaluasi layanan Fast (tanpa Slow) untuk menentukan apakah kloter Fast ditutup
    const fastServices = synchronizedServices.filter(s => !s.name.toUpperCase().includes("SLOW"));
    const hasAnyFastReady = fastServices.some(s => s.status === "READY");
    const hasAnyFastClosed = fastServices.some(s => s.status !== "READY");
    const isReallyAllClosed = !isExeOnlyClose && (isCloseAll || (fastServices.length > 0 && !hasAnyFastReady));

    let finalType = "SLOT_UPDATE";
    let finalTitle = "READY";
    let finalBadge = "LIVE SERVER UPDATE";
    let finalServices = synchronizedServices;
    let finalNote = "Semua Bergaransi Tanpa Drama";

    if (isReallyAllClosed) {
        finalType = "FULL_CLOSE";
        finalTitle = "CLOSED";
        finalBadge = "ORDERAN KLOTER CLOSED";
        finalServices = synchronizedServices.filter(s => !s.name.toUpperCase().includes("SLOW"));
        if (finalServices.length === 0) {
            finalServices = [{ name: "3B SF FAST", status: "CLOSED", desc: "Kloter Ditutup Sementara" }];
        }
        finalNote = "3B Slow Tetap Tersedia • Sampai Jumpa di Kloter Berikutnya";
    } else if (isExeOnlyClose || (hasAnyFastClosed && hasAnyFastReady)) {
        finalType = "PARTIAL_CLOSE";
        finalTitle = "UPDATE SLOT";
        finalBadge = "UPDATE STATUS LAYANAN";
        finalNote = isExeOnlyClose
            ? "3B SF Fast & Slow Ready • Jalur EXE Ditutup Sementara"
            : "Sebagian Jalur Tutup • Jalur Lain Ready";
    } else {
        finalType = "SLOT_UPDATE";
        finalTitle = "READY";
        finalBadge = "LIVE SERVER UPDATE";
    }

    return {
        type: finalType,
        title: finalTitle,
        badge: finalBadge,
        services: finalServices,
        cutoffTime: fallbackCutoffTime,
        cutoffDay: fallbackCutoffDay,
        openSchedules: openSchedules.schedules,
        note: finalNote
    };
}

const RIVERA_STATUS_FILE = path.resolve(__dirname, '../data/rivera_daily_status.json');

function getTodayWIBDate() {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

function loadRiveraDailyServices() {
    try {
        if (fs.existsSync(RIVERA_STATUS_FILE)) {
            const raw = JSON.parse(fs.readFileSync(RIVERA_STATUS_FILE, 'utf-8'));
            if (raw && raw.date === getTodayWIBDate() && Array.isArray(raw.services)) {
                return raw.services;
            }
        }
    } catch {}
    return [];
}

function saveRiveraDailyServices(services) {
    try {
        const dir = path.dirname(RIVERA_STATUS_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(RIVERA_STATUS_FILE, JSON.stringify({
            date: getTodayWIBDate(),
            updatedAt: Date.now(),
            services
        }, null, 2));
    } catch (e) {
        console.warn('[RiveraStatus] Gagal simpan status harian:', e.message);
    }
}

/**
 * Standardisasi nama layanan Rivera secara canonical agar tidak terjadi duplikasi entri
 */
function getCanonicalServiceName(name) {
    const raw = String(name || '').toUpperCase().trim();
    if (raw.includes("EXE") || (raw.includes("3B") && (raw.includes("IND") || raw.includes("INB")))) {
        return "3B IND EXE";
    }
    // CEK 1B / DIGIPOS / INBOUND TERLEBIH DAHULU SEBELUM FAST!
    if (raw.includes("1B") || raw.includes("DIGIPOS") || raw.includes("INBOUND")) {
        return "1B DIGIPOS / INBOUND";
    }
    if (raw.includes("SLOW")) {
        return "3B SF SLOW";
    }
    if (raw.includes("FAST") || raw.includes("SF")) {
        return "3B SF FAST";
    }
    return String(name || '').trim().replace(/smartfren/gi, 'SF').replace(/indosat/gi, 'IND').replace(/rivera/gi, '');
}

/**
 * Sinkronisasi layanan Rivera berdasarkan riwayat hari berjalan:
 * - Layanan yang open (READY) ditambahkan ke daftar aktif hari ini.
 * - Layanan yang close diperbarui statusnya JIKA memang pernah open hari ini.
 * - Jika close all, semua layanan hari ini ditandai CLOSED kecuali 3B Slow yang buka 24 jam.
 */
function syncRiveraDailyServices(incomingServices = [], isFullClose = false) {
    const rawCurrent = loadRiveraDailyServices();

    // Pastikan deduplikasi canonical pada currentServices
    const dedupeMap = new Map();
    for (const s of rawCurrent) {
        const canonical = getCanonicalServiceName(s.name);
        if (!dedupeMap.has(canonical)) {
            dedupeMap.set(canonical, { ...s, name: canonical });
        } else {
            const existing = dedupeMap.get(canonical);
            if (s.status === 'READY') existing.status = 'READY';
            if (s.desc) existing.desc = s.desc;
        }
    }
    let currentServices = Array.from(dedupeMap.values());

    // 1. Masukkan / perbarui incomingServices terlebih dahulu
    if (Array.isArray(incomingServices) && incomingServices.length > 0) {
        for (const inc of incomingServices) {
            const canonicalName = getCanonicalServiceName(inc.name);
            const existingIdx = currentServices.findIndex(s => getCanonicalServiceName(s.name) === canonicalName);

            if (existingIdx !== -1) {
                currentServices[existingIdx].name = canonicalName;
                currentServices[existingIdx].status = inc.status;
                if (inc.desc) currentServices[existingIdx].desc = inc.desc;
            } else {
                currentServices.push({
                    name: canonicalName,
                    status: inc.status,
                    desc: inc.desc || (inc.status === 'READY' ? 'Slot Tersedia Hari Ini' : 'Full Slot / Ditutup Sementara')
                });
            }
        }
    }

    // 2. Jika Full Close, tandai semua layanan aktif hari ini (selain Slow) sebagai CLOSED
    if (isFullClose) {
        if (currentServices.length > 0) {
            currentServices = currentServices.map(s => {
                // 3B SF Slow buka 24 jam, tidak pernah ditutup
                if (s.name.includes("SLOW")) return s;
                return {
                    ...s,
                    status: "CLOSED",
                    desc: "Ditutup Sementara"
                };
            });
        } else {
            currentServices = [
                { name: "3B SF SLOW", status: "READY", desc: "Done Malam • Sent s/d Sore" },
                { name: "3B SF FAST", status: "CLOSED", desc: "Ditutup Sementara" },
                { name: "1B DIGIPOS / INBOUND", status: "CLOSED", desc: "Ditutup Sementara" }
            ];
        }
    }

    saveRiveraDailyServices(currentServices);
    return currentServices;
}

/**
 * Desain khusus FULL CLOSE (toko tutup): dark editorial, headline besar, kartu layanan gelap.
 * Terpisah dari layout READY supaya tidak terlihat seperti template pastel yang sama.
 */
function renderCloseStorySvg({ bg, services, timestampWIB, dateWIB, note }) {
    const items = (services || []).slice(0, 3);
    const rowH = 118, rowGap = 16, startY = 900;
    const rows = items.map((s, i) => {
        const y = startY + i * (rowH + rowGap);
        const name = escapeXml(getDisplayServiceName(s.name || '').replace(/smartfren/gi, 'SF')
            .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}]/gu, ''));
        const desc = escapeXml(sanitizeStoryText(s.desc || 'Full Slot / Ditutup Sementara'));
        return `<g transform="translate(90,${y})">
            <rect width="900" height="${rowH}" rx="26" fill="#0B1220" opacity="0.78" stroke="#FB7185" stroke-opacity="0.26" stroke-width="1.5"/>
            <rect x="0" y="18" width="6" height="${rowH - 36}" rx="3" fill="#F43F5E"/>
            <text x="40" y="50" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="33" font-weight="800" fill="#FFFFFF">${name}</text>
            <text x="40" y="84" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="19" font-weight="500" fill="#CBD5E1">${desc}</text>
            <rect x="710" y="36" width="150" height="44" rx="22" fill="#F43F5E" opacity="0.18"/>
            <circle cx="734" cy="58" r="5.5" fill="#FB7185"/>
            <text x="752" y="64" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="17" font-weight="800" fill="#FDA4AF" letter-spacing="1">CLOSED</text>
        </g>`;
    }).join('');

    const noteY = startY + items.length * (rowH + rowGap);
    const rawNote = sanitizeStoryText(note || '')
        .replace(/^3B\s*(SF\s*)?SLOW\s*(TETAP\s*TERSEDIA|READY|BUKA|OPEN)?\s*[\u2022\-–|,]?\s*/i, '')
        .trim();
    const noteText = escapeXml(rawNote || 'Tetap Dibuka • Antrean Diproses Malam Ini');

    return `
    <svg width="1080" height="1920" xmlns="http://www.w3.org/2000/svg">
        <defs>
            ${bg.defs}
            <linearGradient id="closeVeil" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#0B1220" stop-opacity="0.9"/>
                <stop offset="0.45" stop-color="#0B1220" stop-opacity="0.72"/>
                <stop offset="1" stop-color="#0B1220" stop-opacity="0.95"/>
            </linearGradient>
        </defs>
        ${bg.body}
        <rect width="1080" height="1920" fill="url(#closeVeil)"/>

        <!-- Brand bar -->
        <g transform="translate(90,176)">
            <rect width="92" height="92" rx="26" fill="#FFFFFF"/>
            <image href="${getAddRoamerLogoUri()}" x="6" y="6" width="80" height="80" preserveAspectRatio="xMidYMid meet"/>
            <text x="116" y="42" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="27" font-weight="800" letter-spacing="3" fill="#FFFFFF">RY-ITSOLUTIONS</text>
            <text x="116" y="72" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="17" font-weight="700" letter-spacing="2.5" fill="#FDA4AF">SERVER PUSAT • STATUS JALUR</text>
        </g>
        <text x="990" y="232" text-anchor="end" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="19" font-weight="600" fill="#94A3B8">${escapeXml(dateWIB)}</text>

        <!-- Status pill -->
        <g transform="translate(90,320)">
            <rect width="360" height="52" rx="26" fill="#F43F5E" opacity="0.2" stroke="#FB7185" stroke-opacity="0.4" stroke-width="1.5"/>
            <circle cx="28" cy="26" r="6" fill="#FB7185"/>
            <text x="48" y="33" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="19" font-weight="800" letter-spacing="1.5" fill="#FDA4AF">ORDERAN KLOTER CLOSED</text>
        </g>

        <!-- Headline -->
        <text x="90" y="596" font-family="'Plus Jakarta Sans', 'Inter', Arial, sans-serif" font-size="172" font-weight="900" letter-spacing="-5" fill="#FFFFFF">CLOSED</text>
        <rect x="96" y="634" width="190" height="10" rx="5" fill="#F43F5E"/>
        <text x="90" y="712" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="30" font-weight="800" letter-spacing="4" fill="#FDA4AF">ORDERAN KLOTER DITUTUP</text>
        <text x="90" y="758" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="21" font-weight="500" fill="#94A3B8">Update Pukul ${timestampWIB} WIB • Pengerjaan sesuai antrean</text>

        <!-- Divider -->
        <line x1="90" y1="806" x2="990" y2="806" stroke="#FB7185" stroke-opacity="0.35" stroke-width="2"/>
        <text x="90" y="862" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="18" font-weight="800" letter-spacing="4" fill="#94A3B8">STATUS JALUR HARI INI</text>

        ${rows}

        <!-- Jalur yang masih buka -->
        <g transform="translate(90,${noteY})">
            <rect width="900" height="${rowH}" rx="26" fill="#052E21" stroke="#34D399" stroke-opacity="0.55" stroke-width="2"/>
            <rect x="0" y="18" width="6" height="${rowH - 36}" rx="3" fill="#34D399"/>
            <text x="40" y="50" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="32" font-weight="800" fill="#FFFFFF">3B SF SLOW</text>
            <text x="40" y="84" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="19" font-weight="500" fill="#A7F3D0">${noteText}</text>
            <rect x="710" y="36" width="150" height="44" rx="22" fill="#34D399" opacity="0.16"/>
            <circle cx="734" cy="58" r="5.5" fill="#34D399"/>
            <text x="752" y="64" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="17" font-weight="800" fill="#6EE7B7" letter-spacing="1">READY</text>
        </g>

        <!-- Footer -->
        <g transform="translate(90,${noteY + rowH + 36})">
            <rect width="900" height="150" rx="26" fill="#0B1220" opacity="0.8" stroke="#334155" stroke-width="1.5"/>
            <text x="450" y="46" text-anchor="middle" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="22" font-weight="700" fill="#E2E8F0">Pemesanan &amp; Antrean Via Web / WhatsApp</text>
            <text x="450" y="96" text-anchor="middle" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="34" font-weight="800" fill="#60A5FA">ry-itsolutionts.web.id</text>
            <text x="450" y="128" text-anchor="middle" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="17" font-weight="500" fill="#94A3B8">Web buka 24 jam • WA tutup 22.00 WIB • Pengerjaan sesuai antrean</text>
        </g>
    </svg>
    `;
}

/**
 * Generate Story 3 Graphic (1080x1920) untuk Update Slot & Status Rivera
 */
async function generateRiveraUpdateGraphic(parsedData, options = {}) {
    const targetW = 1080;
    const targetH = 1920;
    const theme = getSoftDailyTheme();
    const bg = await getStoryBackgroundMarkup(theme, { veil: parsedData.type !== "FULL_CLOSE" });
    const dateWIB = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const timestampWIB = new Date().toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });

    const isFullClose = parsedData.type === "FULL_CLOSE";
    const isPartialClose = parsedData.type === "PARTIAL_CLOSE";
    const isDone = parsedData.type === "DONE_NOTIFICATION";
    const isCloseListSlow = parsedData.type === "CLOSE_LIST_SLOW";

    const rawServices = Array.isArray(parsedData.services) && parsedData.services.length > 0
        ? parsedData.services
        : [
            { name: "3B SF FAST", status: isDone ? "DONE" : (isFullClose ? "CLOSED" : "READY"), desc: isDone ? "Antrean Fast Selesai Diproses" : (isFullClose ? "Ditutup Sementara" : "Prioritas Server Aktif") }
        ];

    // Canonical deduplication on services before rendering
    const dedupeMap = new Map();
    for (const s of rawServices) {
        const canonical = getCanonicalServiceName(s.name);
        if (!dedupeMap.has(canonical)) {
            dedupeMap.set(canonical, { ...s, name: canonical });
        } else {
            const existing = dedupeMap.get(canonical);
            if (s.status === 'READY') existing.status = 'READY';
            if (s.desc) existing.desc = s.desc;
        }
    }
    let services = Array.from(dedupeMap.values());

    if (isFullClose) {
        services = services.filter(s => !s.name.toUpperCase().includes("SLOW"));
        if (services.length === 0) {
            services = [{ name: "3B SF FAST", status: "CLOSED", desc: "Kloter Ditutup Sementara" }];
        }
    }

    // Desain CLOSED punya layout sendiri (dark editorial), bukan layout READY pastel.
    if (isFullClose) {
        const out = renderCloseStorySvg({ bg, services, timestampWIB, dateWIB, note: parsedData.note });
        if (options.returnSvg) return out;
        return await sharp(Buffer.from(out)).jpeg({ quality: 95 }).toBuffer();
    }

    const numCards = services.length;
    const cardH = numCards > 3 ? 120 : 135;
    const cardStep = numCards > 3 ? 135 : 155;
    const startCardsY = 595;

    const cardsSvg = services.map((s, idx) => {
        const yPos = startCardsY + (idx * cardStep);
        const isCardDoneTonight = s.status === "DONE_TONIGHT";
        const isCardNextBatch = s.status === "NEXT_BATCH";
        const isCardDone = s.status === "DONE" || isDone;
        const isCardReady = s.status === "READY" && !isCardDone && !isCardDoneTonight && !isCardNextBatch;

        let badgeColor = "#059669";
        let badgeBg = "#dcfce7";
        let badgeBorder = "#86efac";
        let badgeText = "READY";
        let cardBg = "#ffffff";
        let cardBorder = "#cbd5e1";

        if (isCardDoneTonight) {
            badgeColor = "#059669";
            badgeBg = "#dcfce7";
            badgeBorder = "#86efac";
            badgeText = "DONE MALAM INI";
            cardBg = "#f0fdf4";
            cardBorder = "#bbf7d0";
        } else if (isCardNextBatch) {
            badgeColor = "#2563eb";
            badgeBg = "#eff6ff";
            badgeBorder = "#bfdbfe";
            badgeText = "KLOTER BESOK";
            cardBg = "#ffffff";
            cardBorder = "#cbd5e1";
        } else if (isCardDone) {
            badgeColor = "#059669";
            badgeBg = "#dcfce7";
            badgeBorder = "#86efac";
            badgeText = "SELESAI";
            cardBg = "#f0fdf4";
            cardBorder = "#bbf7d0";
        } else if (!isCardReady) {
            badgeColor = "#e11d48";
            badgeBg = "#ffe4e6";
            badgeBorder = "#fca5a5";
            badgeText = s.status === "FULL_SLOT" ? "FULL SLOT" : "CLOSED";
            cardBg = "#fff1f2";
            cardBorder = "#fecdd3";
        }

        const cleanName = escapeXml(getDisplayServiceName(s.name).replace(/smartfren/gi, 'SF').replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}]/gu, ''));
        const cleanDesc = escapeXml(sanitizeStoryText(s.desc ? s.desc.replace(/smartfren/gi, 'SF').replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}]/gu, '') : ''));
        const pillY = numCards > 3 ? 37 : 44;
        const textTitleY = numCards > 3 ? 52 : 58;
        const textDescY = numCards > 3 ? 88 : 98;
        const titleFontSize = numCards > 3 ? 26 : 28;
        const descFontSize = numCards > 3 ? 18 : 20;

        return `
            <g transform="translate(80, ${yPos})">
                <rect width="920" height="${cardH}" rx="24" fill="${cardBg}" stroke="${cardBorder}" stroke-width="2"/>
                <text x="40" y="${textTitleY}" font-family="Arial, -apple-system, sans-serif" font-size="${titleFontSize}" font-weight="900" fill="#0f172a">${cleanName}</text>
                <text x="40" y="${textDescY}" font-family="Arial, -apple-system, sans-serif" font-size="${descFontSize}" font-weight="500" fill="#475569">${cleanDesc}</text>
                
                <!-- Status Pill -->
                <rect x="690" y="${pillY}" width="190" height="46" rx="23" fill="${badgeBg}" stroke="${badgeBorder}" stroke-width="1.6"/>
                <circle cx="715" cy="${pillY + 23}" r="6" fill="${badgeColor}"/>
                <text x="785" y="${pillY + 30}" font-family="Arial, -apple-system, sans-serif" font-size="16" font-weight="bold" fill="${badgeColor}" text-anchor="middle">${badgeText}</text>
            </g>
        `;
    }).join("\n");

    // Dynamic positioning for slogan card and footer info card so they never collide
    const lastCardBottom = startCardsY + (numCards * cardStep) - (cardStep - cardH);
    const noteY = Math.max(lastCardBottom + 25, 1075);
    const noteH = numCards > 3 ? 80 : 88;
    const noteTextY = numCards > 3 ? 49 : 54;
    const footerY = noteY + noteH + 25;
    const footerH = numCards > 3 ? 190 : 200;

    // 5 Tampilan Desain Berbeda: ALL READY vs PARTIAL CLOSE vs FULL CLOSE vs DONE vs CLOSE_LIST_SLOW
    let badgeBgTop = "#dcfce7";
    let badgeStrokeTop = "#86efac";
    let badgeTextTop = "LIVE SERVER UPDATE";
    let badgeTextColorTop = "#15803d";
    let dotColorTop = "#16a34a";
    let mainTitle = "READY";
    let mainTitleFontSize = 76;
    let mainTitleLetterSpacing = 6;
    let mainTitleColor = "#0f172a";
    let mainSubTitle = "SLOT & JALUR ON HARI INI";
    let mainSubTitleColor = theme.primaryColor;

    if (isCloseListSlow) {
        badgeBgTop = "#eff6ff";
        badgeStrokeTop = "#bfdbfe";
        badgeTextTop = "CUT-OFF KLOTER HARI INI";
        badgeTextColorTop = "#1e3a8a";
        dotColorTop = "#2563eb";
        mainTitle = "CLOSE LIST 3B SLOW";
        mainTitleFontSize = 52;
        mainTitleLetterSpacing = 3;
        mainTitleColor = "#1e3a8a";
        const cutoffLabel = parsedData.cutoffTime ? `${parsedData.cutoffTime} WIB` : "15.00 WIB";
        mainSubTitle = `ORDER SEBELUM ${cutoffLabel} SELESAI MALAM INI`;
        mainSubTitleColor = "#2563eb";
    } else if (isDone) {
        badgeBgTop = "#d1fae5";
        badgeStrokeTop = "#6ee7b7";
        badgeTextTop = "BATCH COMPLETED • SELESAI";
        badgeTextColorTop = "#047857";
        dotColorTop = "#059669";
        mainTitle = parsedData.title || "DONE 3B SLOW";
        mainTitleFontSize = 56;
        mainTitleLetterSpacing = 3;
        mainTitleColor = "#047857";
        mainSubTitle = "ANTREAN BERHASIL SELESAI DIPROSES";
        mainSubTitleColor = "#059669";
    } else if (isPartialClose) {
        badgeBgTop = "#fef3c7";
        badgeStrokeTop = "#fcd34d";
        badgeTextTop = "UPDATE STATUS LAYANAN";
        badgeTextColorTop = "#b45309";
        dotColorTop = "#f59e0b";
        mainTitle = "UPDATE SLOT";
        mainTitleFontSize = 58;
        mainTitleLetterSpacing = 3;
        mainTitleColor = "#0f172a";
        mainSubTitle = "SEBAGIAN TUTUP • JALUR LAIN TETAP READY";
        mainSubTitleColor = "#d97706";
    }

    // Catatan slogan rapi & profesional (tidak menggunakan teks mentah chat berantakan)
    let displayNote = STORY_READY_LIST;
    let noteCardBg = "#eff6ff";
    let noteCardBorder = theme.primaryColor;
    let noteTextColor = theme.primaryColor;

    if (isCloseListSlow) {
        displayNote = `${STORY_HOURS_NOTICE} • Antrean Otomatis`;
        noteCardBg = "#eff6ff";
        noteCardBorder = "#3b82f6";
        noteTextColor = "#1d4ed8";
    } else if (isDone) {
        displayNote = "3B SF Slow Selesai Diproses • Cek Status Resmi di Web";
        noteCardBg = "#f0fdf4";
        noteCardBorder = "#86efac";
        noteTextColor = "#15803d";
    } else if (isFullClose) {
        displayNote = sanitizeStoryText(parsedData.note || `${STORY_HOURS_NOTICE} • Sampai Jumpa di Kloter Berikutnya`);
        noteCardBg = "#fff1f2";
        noteCardBorder = "#fda4af";
        noteTextColor = "#e11d48";
    } else if (isPartialClose) {
        displayNote = "Sebagian Jalur Tutup • Jalur Lain Tetap Ready";
        noteCardBg = "#fffbeb";
        noteCardBorder = "#fde68a";
        noteTextColor = "#b45309";
    }

    const svg = `
        <svg width="${targetW}" height="${targetH}" xmlns="http://www.w3.org/2000/svg">
            <defs>
                ${bg.defs}
                <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="120%">
                    <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#0f172a" flood-opacity="0.04"/>
                </filter>
            </defs>

            <!-- Background: foto curated hari ini / gradient fallback -->
            ${bg.body}

            <!-- Logo Seal ADD ROAMER ALL PROVIDER (y=224, proporsional dan rapi) -->
            <g transform="translate(485, 224)" filter="url(#cardShadow)">
                <rect width="110" height="110" rx="24" fill="#ffffff" stroke="${theme.primaryColor}" stroke-width="2.5"/>
                <image href="${getAddRoamerLogoUri()}" x="5" y="5" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>
            </g>

            <!-- Pill Badge (y=350, lega dan terpisah jelas dari Headline) -->
            <rect x="325" y="350" width="430" height="40" rx="20" fill="${badgeBgTop}" stroke="${badgeStrokeTop}" stroke-width="1.8"/>
            <circle cx="352" cy="370" r="6" fill="${dotColorTop}"/>
            <text x="548" y="376" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="16" font-weight="bold" fill="${badgeTextColorTop}" text-anchor="middle">${escapeXml(badgeTextTop)}</text>

            <!-- Main Headline (y=462, lega tanpa tabrakan dengan badge di atasnya) -->
            <text x="540" y="462" font-family="'Plus Jakarta Sans', 'Montserrat', 'Inter', -apple-system, sans-serif" font-size="${mainTitleFontSize}" font-weight="900" fill="${mainTitleColor}" text-anchor="middle" letter-spacing="${mainTitleLetterSpacing}">${escapeXml(mainTitle)}</text>
            <text x="540" y="508" font-family="'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif" font-size="25" font-weight="800" fill="${mainSubTitleColor}" text-anchor="middle" letter-spacing="1">${escapeXml(mainSubTitle)}</text>
            <text x="540" y="544" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="20" font-weight="500" fill="#64748b" text-anchor="middle">Update Pukul ${timestampWIB} WIB • ${dateWIB}</text>

            <!-- Dynamic Service Cards -->
            <g filter="url(#cardShadow)">
                ${cardsSvg}
            </g>

            <!-- Slogan Guarantee Card (Bebas emoji rusak, tema warna dinamis & anti overflow) -->
            <g transform="translate(80, ${noteY})" filter="url(#cardShadow)">
                <rect width="920" height="${noteH}" rx="22" fill="${noteCardBg}" stroke="${noteCardBorder}" stroke-width="2"/>
                <text x="460" y="${noteTextY}" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="23" font-weight="900" fill="${noteTextColor}" text-anchor="middle">${escapeXml(displayNote)}</text>
            </g>

            <!-- Footer Info Card -->
            <g transform="translate(80, ${footerY})" filter="url(#cardShadow)">
                <rect width="920" height="${footerH}" rx="24" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
                <text x="460" y="52" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="25" font-weight="bold" fill="#0f172a" text-anchor="middle">Pemesanan &amp; Antrean Via Web / WhatsApp</text>
                
                <g transform="translate(310, 104)">
                    <circle cx="0" cy="0" r="14" fill="none" stroke="${theme.primaryColor}" stroke-width="2.5"/>
                    <ellipse cx="0" cy="0" rx="6" ry="14" fill="none" stroke="${theme.primaryColor}" stroke-width="2"/>
                    <line x1="-14" y1="0" x2="14" y2="0" stroke="${theme.primaryColor}" stroke-width="2"/>
                </g>
                <text x="340" y="113" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="34" font-weight="bold" fill="${theme.primaryColor}">ry-itsolutionts.web.id</text>
                <text x="460" y="160" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="18" fill="#64748b" text-anchor="middle">${STORY_HOURS_NOTICE} • Pengerjaan sesuai antrean</text>
            </g>
        </svg>
    `;

    if (options.returnSvg) return svg;
    return await sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer();
}

/**
 * Publikasikan Story 3 (Live Status / Update Slot Rivera) ke Instagram & WhatsApp
 */
const recentStoryPublish = new Map();
const STORY_DEDUPE_MS = 3 * 60 * 1000;

// Kunci konten: Rivera sering mengirim info yang sama di grup DAN di Story WA-nya,
// dua-duanya terparsing jadi status yang sama, lalu story terbit dua kali.
// Untuk CLOSED/DONE, kalimat grup dan Story WA sering beda redaksi, jadi cukup type+jam.
function riveraStoryKey(parsedData) {
    const type = String(parsedData?.type || '-').toUpperCase();
    const cutoff = parsedData?.cutoffTime || '-';
    if (type === 'FULL_CLOSE' || type === 'DONE_NOTIFICATION') return `${type}|${cutoff}`;
    const services = (parsedData?.services || [])
        .map(s => `${String(s.name || '').toUpperCase()}:${String(s.status || '').toUpperCase()}`)
        .sort()
        .join('|');
    return `${type}|${cutoff}|${services}`;
}

async function publishRiveraStory(parsedData, options = {}) {
    const dedupeKey = riveraStoryKey(parsedData);
    const nowMs = Date.now();
    for (const [k, ts] of recentStoryPublish) if (nowMs - ts > STORY_DEDUPE_MS) recentStoryPublish.delete(k);
    const lastAt = recentStoryPublish.get(dedupeKey);
    if (!options.force && lastAt && nowMs - lastAt < STORY_DEDUPE_MS) {
        console.warn(`[publishRiveraStory] ⏭️ Story dobel dicegah (konten sama ${Math.round((nowMs - lastAt) / 1000)}s lalu): ${dedupeKey}`);
        return { instagram: null, whatsapp: null, skipped: true, reason: 'DUPLICATE_STORY' };
    }

    const buffer = await generateRiveraUpdateGraphic(parsedData);
    const dateWIB = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const timestampWIB = new Date().toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });
    const track = getRandomTrack();

    const results = { instagram: null, whatsapp: null };

    // Pastikan video MP4 berlagu nyata di-render terlebih dahulu agar WA Story SELALU BERMUSIK 100%!
    let videoData = null;
    try {
        console.log(`[publishRiveraStory] Menyiapkan Video Story dengan musik [${track.title} - ${track.artist}]...`);
        videoData = await generateStoryVideo(buffer, track);
    } catch (vErr) {
        console.warn('[publishRiveraStory] Gagal generateStoryVideo:', vErr.message);
    }

    if (!options.igOnly) {
        // 1. Publikasikan ke WhatsApp Story (Prioritas utama: Video berlagu nyata)
        try {
            const { publishWhatsAppStory } = require('./waBot');
            if (typeof publishWhatsAppStory === 'function') {
                const isFullClose = parsedData.type === "FULL_CLOSE";
                const isDone = parsedData.type === "DONE_NOTIFICATION";
                const servicesText = (parsedData.services || [])
                    .map(s => {
                        const cleanName = getDisplayServiceName(s.name || '').replace(/rivera/gi, '').trim();
                        const cleanDesc = sanitizeStoryText((s.desc || '').replace(/rivera/gi, '').trim());
                        const isOk = s.status === 'READY' || s.status === 'DONE';
                        const statusLabel = s.status === 'READY' ? 'Ready' : (s.status === 'DONE' ? 'Done / Selesai' : 'Full Slot / Closed');
                        return `${isOk ? '🟢' : '🔴'} *${cleanName}*: ${statusLabel}${cleanDesc ? ` (${cleanDesc})` : ''}`;
                    })
                    .join('\n');

                const isCloseListSlow = parsedData.type === "CLOSE_LIST_SLOW";
                const isPartialClose = parsedData.type === "PARTIAL_CLOSE";
                let caption = '';
                if (isCloseListSlow) {
                    const cutoffLabel = parsedData.cutoffTime ? `${parsedData.cutoffTime} WIB` : "15.00 WIB";
                    caption = `⏳ *INFO SERVER PUSAT: CLOSE LIST 3B SF SLOW (KLOTER HARI INI)!*\n\n` +
                      `• Orderan yang masuk *sebelum ${cutoffLabel}* sedang diproses server dan estimasi *DONE malam ini*.\n` +
                      `• ${STORY_HOURS_NOTICE}. Orderan yang masuk *setelah ${cutoffLabel}* otomatis diproses pada *kloter esok hari*.\n\n` +
                      `🛡️ *${STORY_HOURS_NOTICE}*\n` +
                      `🗓️ ${dateWIB} (${timestampWIB} WIB)\n\n` +
                      `🌐 Order via Web: https://ry-itsolutionts.web.id`;
                } else if (isDone) {
                    caption = `✅ *INFO SERVER PUSAT: ANTREAN SELESAI DIPROSES (DONE 3B SLOW)!*\n\n` +
                      `Pesanan 3B SF Slow kloter saat ini telah selesai diproses oleh server.\n` +
                      `Silakan periksa status sinyal & verifikasi garansi digital Anda di web.\n\n` +
                      `🗓️ ${dateWIB} (${timestampWIB} WIB)\n` +
                      `🌐 Cek Status: https://ry-itsolutionts.web.id`;
                } else if (isFullClose) {
                    caption = `🔴 *UPDATE SERVER PUSAT: ORDERAN KLOTER HARI INI DITUTUP!*\n\n` +
                      (servicesText ? `${servicesText}\n\n` : '') +
                      `Antrean kloter saat ini sedang diproses.\n` +
                      `Pemesanan 3B Slow tetap diterima via web. ${STORY_HOURS_NOTICE}.\n\n` +
                      `🗓️ ${dateWIB} (${timestampWIB} WIB)\n` +
                      `🌐 https://ry-itsolutionts.web.id`;
                } else if (isPartialClose) {
                    caption = `⚡ *UPDATE STATUS & SLOT LAYANAN HARI INI!*\n\n` +
                      `${servicesText}\n\n` +
                      `🛡️ *${STORY_HOURS_NOTICE}*\n` +
                      `⏰ Update: ${timestampWIB} WIB • ${dateWIB}\n\n` +
                      `🌐 Order via Web: https://ry-itsolutionts.web.id`;
                } else {
                    caption = `⚡ *LIVE STATUS & SLOT UPDATE HARI INI!*\n\n` +
                      `${servicesText}\n\n` +
                      `🟢 *${STORY_READY_LIST}*\n` +
                      `🛡️ ${STORY_HOURS_NOTICE}\n` +
                      `⏰ Update: ${timestampWIB} WIB • ${dateWIB}\n\n` +
                      `🌐 Order via Web: https://ry-itsolutionts.web.id`;
                }

                // Pengaman ganda: Dilarang keras ada kata "Rivera" di story maupun caption WhatsApp
                caption = sanitizeStoryText(caption.replace(/rivera/gi, 'SERVER PUSAT').replace(/&amp;/g, '&'));
                assertNoForbiddenPhrases(caption, 'WA caption');

                const mediaToSend = videoData?.videoBuffer || buffer;
                const isVid = Boolean(videoData?.videoBuffer);
                console.log(`[publishRiveraStory] Mengirim ke WhatsApp Story (isVideo: ${isVid}, size: ${mediaToSend.length} bytes)...`);
                results.whatsapp = await publishWhatsAppStory(mediaToSend, caption, isVid);
            }
        } catch (waErr) {
            console.warn('[publishRiveraStory] Warning saat posting WA Story 3:', waErr.message);
            results.whatsappError = waErr.message;
        }
    }

    // 2. Publikasikan ke Instagram Story (dengan retry hingga 3x jika transient error / network glitch)
    let igAttempts = 0;
    while (igAttempts < 3) {
        try {
            igAttempts++;
            results.instagram = await publishToStory(buffer, track, { isFullScreen: true, hasMusicSticker: false });
            if (results.instagram && results.instagram.success) {
                results.instagramError = null;
                break;
            } else {
                throw new Error(results.instagram?.error || 'Gagal menerbitkan Instagram Story');
            }
        } catch (igErr) {
            console.error(`[publishRiveraStory] Gagal publish IG Story (Percobaan ${igAttempts}/3):`, igErr.message);
            results.instagramError = igErr.message;
            if (igAttempts < 3) {
                await new Promise(r => setTimeout(r, 2500));
            }
        }
    }

    const succeeded = Boolean(results.instagram?.success || results.whatsapp?.status === true);
    if (succeeded) recentStoryPublish.set(dedupeKey, Date.now());

    return { ...results, buffer, videoBuffer: videoData?.videoBuffer || null };
}

/**
 * Publikasikan Story Khusus Close List 3B Slow (Pukul 15.00 WIB atau Jam Rivera)
 */
async function publishCloseListSlowStory(cutoffTime = '15:00', options = {}) {
    const parsedData = {
        type: "CLOSE_LIST_SLOW",
        title: "CLOSE LIST 3B SLOW",
        badge: "CUT-OFF KLOTER HARI INI",
        cutoffTime: cutoffTime,
        services: [
            { name: `3B SF SLOW (< ${cutoffTime} WIB)`, status: "DONE_TONIGHT", desc: "Masuk antrean hari ini • Selesai malam ini" },
            { name: `3B SF SLOW (> ${cutoffTime} WIB)`, status: "NEXT_BATCH", desc: "Pemesanan tetap dibuka • Diproses kloter besok" }
        ],
        note: `${STORY_HOURS_NOTICE} • Antrean Otomatis`
    };
    return await publishRiveraStory(parsedData, options);
}

module.exports = {
    publishToStory,
    publishToFeed,
    publishOpenStory,
    parseRiveraMessage,
    generateRiveraUpdateGraphic,
    generateStoryVideo,
    publishRiveraStory,
    publishCloseListSlowStory,
    deleteInstagramStory,
    saveSessionFromCookie,
    getUniqueTracks,
    getRandomTrack,
    getActiveDJTracks,
    getSoftDailyTheme,
    SOFT_BLUE_THEMES,
    STORY_HOURS_NOTICE,
    STORY_READY_LIST,
    STORY_V5_DAY_ORDER,
    sanitizeStoryText,
    assertNoForbiddenPhrases,
    getDisplayServiceName,
    getStoryBackgroundMarkup,
    getStoryBackgroundSvg,
    getStoryBackgroundMode,
    setStoryBackgroundMode,
    generateSoftOpenSvg,
    generateSoftDisclaimerSvg,
    generateNewServiceSvg,
    publishNewServiceStory,
    getCanonicalServiceName,
    syncRiveraDailyServices,
    riveraStoryKey
};


