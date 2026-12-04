require('dotenv').config();
const dns = require('dns');
if (typeof dns.setDefaultResultOrder === 'function') {
    dns.setDefaultResultOrder('ipv4first');
}
const path = require('path');
const fs = require('fs');
const { requiredSecret } = require('./utils/secrets');

// Fallback defaults for critical environment variables
process.env.PORT = process.env.PORT || '3001';
process.env.CEIRGO_BASE_URL = process.env.CEIRGO_BASE_URL || 'https://ceirgo.id';
process.env.QRIS_NOBU_STATIS_STRING = process.env.QRIS_NOBU_STATIS_STRING || process.env.QRIS_STATIS_STRING || "00020101021126670016COM.NOBUBANK.WWW01189360050300000879140214550177920473550303UMI51440014ID.CO.QRIS.WWW0215ID20253782970190303UMI5204541153033605802ID5918RYYSTORE OK22859056009SURAKARTA61055712462070703A016304774D";
process.env.QRIS_GOPAY_STATIS_STRING = process.env.QRIS_GOPAY_STATIS_STRING || "00020101021126610014COM.GO-JEK.WWW01189360091432137105260210G2137105260303UMI51440014ID.CO.QRIS.WWW0215ID10264985528880303UMI5204737953033605802ID5921RyyStore IT Solutions6011KARANGANYAR61055773162070703A016304F027";
process.env.QRIS_STATIS_STRING = process.env.QRIS_NOBU_STATIS_STRING;
// SESSION_SECRET: dibaca via requiredSecret() di sessionConfig, tidak di-set di process.env lagi

console.log(`[CEIRGO_INIT] API Key Loaded: ${process.env.CEIRGO_API_KEY ? 'YES' : 'NO'}`);
console.log(`[QRIS_INIT] Nobu/Orkut String: ${process.env.QRIS_NOBU_STATIS_STRING ? 'CONFIGURED' : 'MISSING'} | GoPay String: ${process.env.QRIS_GOPAY_STATIS_STRING ? 'CONFIGURED' : 'MISSING'}`);

const express = require('express');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const cors = require('cors');
const helmet = require('helmet');

const { db, dbRun, dbGet, dbAll, initializeDatabase } = require('./config/db');
const { isAuthenticated, isAdmin, isReseller, handleSseStream } = require('./middleware/auth');
const { inputSanitizer, globalRateLimiter, sensitiveRateLimiter } = require('./middleware/security');
const { initSchedulers } = require('./cron/schedulers');
const { pollTelegramUpdates } = require('./routes/telegram');
const { ceirgoRoutes, initCeirgoRoutes, setDependencies } = require('./ceirgoRoutes');

// Route Modules
const authRoutes = require('./routes/auth');
const transactionRoutes = require('./routes/transactions');
const serviceRoutes = require('./routes/services');
const adminRoutes = require('./routes/admin');
const reviewRoutes = require('./routes/reviews');
const igFeedRoutes = require('./routes/igfeed');
const gameRoutes = require('./routes/games');
const telegramRoutes = require('./routes/telegram');
const orderRoutes = require('./routes/orders');
const webhookRoutes = require('./routes/webhook');
const gatewayRoutes = require('./routes/gateway');
const themeRoutes = require('./routes/theme');
const presenceRoutes = require('./routes/presence');
const pushRoutes = require('./routes/push');
const tiktokMusicRoutes = require('./routes/tiktokMusic');
const waBot = require('./services/waBot');
const { proxyCreateQris, proxyCheckPayment } = require('./services/paymentRouter');

const app = express();
const PORT = process.env.PORT || 3001;
const CEIRGO_API_KEY = process.env.CEIRGO_API_KEY;
const CEIRGO_BASE_URL = process.env.CEIRGO_BASE_URL || 'https://ceirgo.my.id';

// Trust reverse proxy headers (Cloudflare -> app = 1 hop)
// Set to false for stricter IP handling (prevents spoofing via X-Forwarded-For)
// If set to false, req.ip becomes the Cloudflare edge IP, and localhost whitelist must use socket address
app.set('trust proxy', 1);

// 1. Ensure required public/upload directories exist
const uploadDirs = [
    path.join(__dirname, 'public', 'uploads', 'avatars'),
    path.join(__dirname, 'public', 'uploads', 'manual_orders'),
    path.join(__dirname, 'public', 'uploads', 'reviews'),
    path.join(__dirname, 'public', 'ig-testi'),
    path.join(__dirname, 'backups'),
    path.join(__dirname, 'sessions')
];
uploadDirs.forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// 2. Security Headers (Helmet)
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            frameAncestors: ["'none'"],
            // Allow inline scripts/styles for admin dashboard & theme engine
            scriptSrc: ["'self'", "'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],
            fontSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'"]
        }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    frameguard: { action: 'deny' }
}));

// 3. Strict CORS Enforcement
const allowedOrigins = [
    'http://localhost:3005',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3005',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://ry-itsolutionts.web.id',
    'http://ry-itsolutionts.web.id',
    'https://www.ry-itsolutionts.web.id',
    'http://www.ry-itsolutionts.web.id',
    'https://ry-itsolutions.web.id',
    'http://ry-itsolutions.web.id',
    'https://www.ry-itsolutions.web.id',
    'http://www.ry-itsolutions.web.id',
    process.env.FRONTEND_URL
].filter(Boolean);

function isAllowedOrigin(origin) {
    return Boolean(
        allowedOrigins.includes(origin) ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        origin.startsWith('http://192.168.') ||
        origin.includes('telegram.org') ||
        /^https?:\/\/([a-z0-9-]+\.)*ry-itsolutiont?s?\.web\.id$/i.test(origin)
    );
}

app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (!origin || isAllowedOrigin(origin)) return next();
    // Tolak rapi (403 JSON) supaya tidak jadi 500 + log error tiap permintaan asing
    res.status(403).json({ status: false, message: 'Origin tidak diizinkan.' });
});

// Paksa HTTPS kalau request masuk lewat http:// (Cloudflare "Always Use HTTPS" belum aktif).
// Cookie sesi sudah Secure, tapi tanpa ini password tetap terkirim polos di jaringan.
app.use((req, res, next) => {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (proto !== 'http') return next();
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (!host) return next();
    const target = `https://${host}${req.originalUrl}`;
    if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(301, target);
    return res.redirect(308, target);
});

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (isAllowedOrigin(origin)) {
            return callback(null, true);
        }
        return callback(new Error('Blocked by CORS policy: Origin unauthorized'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-telegram-init-data', 'x-telegram-bot-api-secret-token', 'X-Requested-With', 'Accept', 'Cache-Control', 'x-internal-test-key', 'x-api-key', 'X-Api-Key'],
    exposedHeaders: ['Content-Range', 'X-Content-Range']
}));
app.options('*', cors());
// verify option untuk menangkap raw body (diperlukan HMAC signature webhook GitHub)
app.use(express.json({ limit: '15mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true, limit: '15mb', verify: (req, res, buf) => { req.rawBody = buf; } }));

// 4. Rate Limiting & Input Sanitization
app.use('/api', globalRateLimiter);
app.use(inputSanitizer);
app.use([
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/google',
    '/api/auth/forgot-password',
    '/api/auth/register-request-otp',
    '/api/auth/register-verify-otp',
    '/api/auth/forgot-password-request',
    '/api/auth/forgot-password-verify',
    '/api/auth/reset-password',
    '/api/user/request-email-otp',
    '/api/user/verify-email-otp',
    '/api/phone/request-otp',
    '/api/phone/verify-otp',
    '/api/user/bind-phone',
    '/api/user/bind-phone/request-otp',
    '/api/coupons/claim',
    '/api/order/ceir',
    '/api/order/barcode',
    '/api/order/manual'
], sensitiveRateLimiter);

// 5. Session Store Configuration
const sessionConfig = {
    store: new FileStore({
        path: path.join(__dirname, 'sessions'),
        ttl: 86400 * 7,
        retries: 2
    }),
    secret: requiredSecret('SESSION_SECRET'),
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.SESSION_COOKIE_SECURE === 'true' || (process.env.NODE_ENV === 'production' && process.env.SESSION_COOKIE_SECURE !== 'false'),
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        sameSite: 'lax'
    }
};
app.use(session(sessionConfig));

// 4. Static Asset Hosting
// nosniff everywhere; Content-Disposition: attachment for /uploads except avatars (needed for inline <img>)
function setStaticHeaders(res, filePath) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // /uploads/avatars/ -> inline (no attachment header)
    // other /uploads/* -> attachment (force download)
    if (filePath.includes('/uploads/') && !filePath.includes('/uploads/avatars/')) {
        res.setHeader('Content-Disposition', 'attachment');
    }
}

app.use('/public', express.static(path.join(__dirname, 'public'), { setHeaders: setStaticHeaders }));
app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads'), { setHeaders: setStaticHeaders }));
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: setStaticHeaders }));

// 5. Database Initialization
initializeDatabase();

// 6. Mount Realtime SSE Stream Endpoint
app.get('/api/stream', handleSseStream);

// 6b. Public liveness endpoint (tanpa auth & tanpa DB) untuk monitoring eksternal.
// GET /healthz atau /api/healthz -> 200 {"status":"ok",...}
app.get(['/healthz', '/api/healthz'], (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
        status: 'ok',
        service: 'ry-itsolutions-api',
        uptime: Math.round(process.uptime()),
        commit: process.env.GIT_COMMIT || process.env.COMMIT_SHA || null,
        time: new Date().toISOString()
    });
});

// 7. Mount CeirGO Module
setDependencies({ dbGet, dbAll, dbRun, isAuthenticated, isAdmin, CEIRGO_API_KEY, CEIRGO_BASE_URL });
initCeirgoRoutes();
app.use('/api', ceirgoRoutes);

// 8. Mount All Modular API Routers
app.use('/api', authRoutes.router);
app.use('/api', orderRoutes);
app.use('/api', transactionRoutes.router);
app.use('/api', serviceRoutes);
app.use('/api', adminRoutes);
app.use('/api', reviewRoutes);
app.use('/api', igFeedRoutes);
app.use('/api', gameRoutes);
app.use('/api', telegramRoutes.router);
app.use('/api/webhook', webhookRoutes);
app.use('/api', webhookRoutes);
app.use('/api', gatewayRoutes);
app.use('/api/theme', themeRoutes);
app.use('/api', presenceRoutes);
app.use('/api', pushRoutes);
app.use('/api/tiktok-music', tiktokMusicRoutes);
app.use('/api/music', tiktokMusicRoutes);

// Dual Payment Gateway Router (GoPay & ShopeePay with Auto-Rotation & Fallback)
app.all(['/create-qris', '/api/create-qris'], (req, res) => proxyCreateQris(req, res, dbGet, dbRun));
app.all(['/check-payment', '/api/check-payment'], (req, res) => proxyCheckPayment(req, res, dbGet));

// WhatsApp Admin Bot Control Endpoints
app.get('/api/admin/whatsapp/status', isAuthenticated, isAdmin, (req, res) => {
    res.json({ status: true, data: waBot.getWAStatus() });
});
app.post('/api/admin/whatsapp/init', isAuthenticated, isAdmin, (req, res) => {
    waBot.initWABot(req.body.forceNew === true);
    res.json({ status: true, message: "Inisialisasi WhatsApp Bot dimulai. Silakan cek terminal/QR." });
});
app.post('/api/admin/whatsapp/logout', isAuthenticated, isAdmin, async (req, res) => {
    const ok = await waBot.logoutWABot();
    res.json({ status: ok, message: ok ? "WhatsApp Bot berhasil logout dan sesi dihapus." : "Gagal logout WhatsApp." });
});
app.post('/api/admin/whatsapp/pairing-code', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const phone = req.body?.phone || req.body?.phoneNumber || '6287767287284';
        const result = await waBot.requestPairingCode(phone);
        if (result.status) {
            res.json({ status: true, success: true, code: result.code, phone: result.phone, message: "Kode pairing 8 digit berhasil dibuat." });
        } else {
            res.status(500).json({ status: false, success: false, message: result.message || "Gagal membuat kode pairing." });
        }
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: err.message });
    }
});
app.post('/api/admin/whatsapp/test', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const results = await waBot.testAdminNotification(req.body?.message);
        res.json({ status: true, message: "Pesan uji coba telah dikirim ke nomor admin.", data: results });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Test Notifikasi Pembayaran Berhasil (WA Admin & Bot Telegram)
app.post('/api/admin/payment-notification/test', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { advancePaymentCounter, getPaymentGatewaySelection } = require('./services/paymentRouter');
        const advRes = await advancePaymentCounter(dbGet, dbRun).catch(() => ({ nextGateway: 'gopay' }));
        const sampleGateway = req.body?.gateway || (advRes?.newCounter % 2 === 0 ? 'gopay' : 'shoppepay');
        const results = await waBot.notifyPaymentSuccessToAdmin({
            userName: req.body?.userName || "Ryan Putra (Uji Coba)",
            userContact: req.body?.userContact || "0877-6728-7284",
            amount: req.body?.amount || 50000,
            trxId: req.body?.trxId || `TEST-${Date.now()}`,
            refTag: req.body?.refTag || (sampleGateway === 'shoppepay' ? 'SHOPEEPAY-TEST-REF' : 'TRX-GP-TEST-REF'),
            gatewayUsed: sampleGateway,
            serviceOrItem: req.body?.serviceOrItem || "Top Up Saldo Akun / Simulasi Dual Gateway",
            nextGateway: advRes?.nextGateway || 'shoppepay'
        });
        res.json({ status: true, message: "Notifikasi pembayaran berhasil dikirim ke WA Admin & Telegram Bot.", data: results, rotator: advRes });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});


// Internal / Admin: kirim reminder ulasan ke user yang sudah beli IMEI
// Dipakai oleh admin panel atau script admin yang terautentikasi
app.post('/api/internal/review-reminder', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { phone, message } = req.body || {};
        if (!phone || !message) {
            return res.status(400).json({ status: false, message: "phone dan message wajib diisi." });
        }
        const result = await waBot.sendTextMessage(phone, String(message));
        res.json(result);
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Internal / Admin: kirim ulang notifikasi status transaksi ke WhatsApp pelanggan
app.post('/api/internal/resend-customer-status', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { trxId, status, note, forceFresh } = req.body || {};
        if (!trxId) {
            return res.status(400).json({ status: false, message: "trxId wajib diisi." });
        }
        const trx = await dbGet("SELECT * FROM transactions WHERE id = ?", [trxId]);
        if (!trx) {
            return res.status(404).json({ status: false, message: "Transaksi tidak ditemukan." });
        }
        if (forceFresh && typeof waBot.purgePeerSession === 'function') {
            const custPhone = await waBot.getCustomerPhoneForTransaction(trx);
            if (custPhone) {
                waBot.purgePeerSession(custPhone);
            }
        }
        await waBot.notifyCustomerOnStatusChange(trx, status || trx.status, note || trx.admin_note || '');
        res.json({ status: true, message: `Notifikasi status untuk ${trxId} berhasil diproses.` });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Internal / Admin: trigger eksekusi pesan Rivera ke Story IG & WA + notifikasi WA admin
app.post('/api/internal/trigger-rivera', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { message, senderName, groupName } = req.body || {};
        const text = message || `3B SF SLOW DONE MALEM SENT SAMPE SORE 🔥\n\n3B SF FAST UNDER 15 MENIT ON ‼️\n\n1B DIGIPOS ON TURUN HARGA‼️\n\nSEMUA BERGARANSI TANPA ADA DRAMA 🎭\n\n@all`;
        await waBot.handleRiveraGroupMessage(text, senderName || "Rivera Group", groupName || "3B & REKBER by RIVERA");
        res.json({ status: true, message: "Pesan Rivera berhasil diproses dan dikirim ke Story IG & WA serta WA Admin." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Internal / Admin: trigger eksekusi posting Testimoni SS ke Story IG & WA + notifikasi WA admin
app.post('/api/internal/trigger-testimoni', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { imagePath, caption } = req.body || {};
        const defaultSsPath = fs.existsSync(path.join(__dirname, 'public', 'sample_testimoni.png'))
            ? path.join(__dirname, 'public', 'sample_testimoni.png')
            : path.join(__dirname, 'sessions', 'sample_testimoni.png');
        const ssPath = imagePath || defaultSsPath;
        const result = await waBot.publishDirectTestimonialStory(ssPath, null, caption);
        res.json({ status: true, message: "Story Testimoni berhasil dipublikasikan ke IG & WA.", data: result });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Internal / Admin: trigger publish new service story ke IG & WA
app.post('/api/internal/trigger-new-service-story', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { serviceName, speed } = req.body || {};
        const igDirectService = require('./services/igDirectService');
        const result = await igDirectService.publishNewServiceStory(serviceName || '3B IND', speed || 'fast');
        res.json({ status: true, message: "New Service Story berhasil dipublikasikan.", data: result });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Internal / Admin: hapus story di Instagram via private API
app.post('/api/internal/delete-story', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { mediaId } = req.body || {};
        if (!mediaId) return res.status(400).json({ status: false, message: "mediaId is required" });
        const igDirectService = require('./services/igDirectService');
        const result = await igDirectService.deleteInstagramStory(mediaId);
        res.json({ status: true, data: result });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 9. Initialize Cron Schedulers
initSchedulers();

// Auto-start WhatsApp Bot if session exists
waBot.initWABot(false);

// 10. Start Server

// Payment Gateway SaaS Subscription Auto-Renew, Expiry Warning & Expire Monitor (runs every hour)
setInterval(async () => {
    try {
        const now = new Date();
        const nowIso = now.toISOString();
        const todayStr = nowIso.split('T')[0];

        // 1. Check keys approaching expiry (3 days & 1 day left) and send automated WA reminder
        try {
            const warningKeys = await dbAll(`
                SELECT k.*, u.name, u.email, u.verifiedPhone, u.savedPhones, u.balance FROM merchant_gateway_keys k JOIN users u ON k.userId = u.id WHERE k.status = 'active' AND k.expiresAt > ?
            `, [nowIso]);

            for (const k of warningKeys) {
                const diffTime = new Date(k.expiresAt).getTime() - now.getTime();
                const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                // Send reminder if 3 days or 1 day left and not yet reminded today
                if ((daysLeft === 3 || daysLeft === 1 || daysLeft === 0) && k.lastReminderSentAt !== todayStr) {
                    const userPhone = k.verifiedPhone || k.gopayPhone || '';
                    const userName = k.name || (k.email ? k.email.split('@')[0] : 'Merchant');
                    if (userPhone && userPhone.length >= 8) {
                        const expFormatted = new Date(k.expiresAt).toLocaleDateString('id-ID', { dateStyle: 'long' });
                        const reminderMsg = `⚠️ *PENGINGAT MASA AKTIF PAYMENT GATEWAY GOPAY* ⚡\n\n` +
                            `Halo Kak *${userName}*! 👋\n\n` +
                            `Masa aktif API Key GoPay & QRIS Anda (*${k.name}*) akan kedaluwarsa dalam *${daysLeft} HARI LAGI* (pada ${expFormatted}).\n\n` +
                            `💰 Biaya perpanjangan: *Rp 10.000 / 30 hari*\n` +
                            `💳 Saldo Anda saat ini: *Rp ${(k.balance || 0).toLocaleString('id-ID')}*\n\n` +
                            `Segera lakukan perpanjangan di web agar proses pembayaran toko / bot Anda tidak terhenti:\n` +
                            `👉 https://ry-itsolutionts.web.id/gateway\n\n` +
                            `*Ry-ITSolutions*`;

                        waBot.sendTextMessage(userPhone, reminderMsg).catch(err => console.error('[Auto Expiry Reminder WA Error]', err.message));
                        await dbRun("UPDATE merchant_gateway_keys SET lastReminderSentAt = ? WHERE id = ?", [todayStr, k.id]);
                        console.log(`[Gateway Expiry Reminder] WA Sent to ${userPhone} (${k.name}, ${daysLeft} days left)`);
                    }
                }
            }
        } catch (warnErr) {
            console.error('[Gateway Expiry Warning Monitor Error]', warnErr.message);
        }

        // 2. Check expired keys & auto-renew or mark expired
        const expiredKeys = await dbAll(
            "SELECT * FROM merchant_gateway_keys WHERE status = 'active' AND expiresAt <= ?",
            [nowIso]
        );
        for (const k of (expiredKeys || [])) {
            if (k.autoRenew) {
                const user = await dbGet("SELECT id, name, balance FROM users WHERE id = ?", [k.userId]);
                const price = k.pricePerMonth || 10000;
                if (user && user.balance >= price) {
                    await dbRun("UPDATE users SET balance = balance - ? WHERE id = ?", [price, user.id]);
                    const newExp = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
                    await dbRun("UPDATE merchant_gateway_keys SET expiresAt = ?, status = 'active' WHERE id = ?", [newExp, k.id]);
                    const trxId = `gw_auto_${Date.now()}`;
                    await dbRun(`
                        INSERT INTO transactions (id, userId, userName, packageId, packageName, platformFee, originalPrice, status, api_response, createdAt)
                        VALUES (?, ?, ?, 'gateway_apikey_renew', ?, ?, ?, 'completed', 'Auto-renew Langganan API Key Gateway 30 Hari', ?)
                    `, [trxId, user.id, user.name, `Auto-renew API Key (${k.name})`, price, price, new Date().toISOString()]);
                    console.log(`[Gateway SaaS] Auto-renewed API key ${k.id} for user ${user.name}`);
                    continue;
                }
            }
            await dbRun("UPDATE merchant_gateway_keys SET status = 'expired' WHERE id = ?", [k.id]);
            console.log(`[Gateway SaaS] API key ${k.id} marked as expired.`);
        }
    } catch (e) {
        console.warn("[Gateway SaaS Monitor Error]", e.message);
    }
}, 60 * 60 * 1000);

app.listen(PORT, () => {
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_USE_POLLING !== 'false') {
        pollTelegramUpdates();
        console.log(`[Telegram] Polling updates mode active.`);
    } else if (process.env.TELEGRAM_BOT_TOKEN) {
        console.log(`[Telegram] Webhook mode active on /api/telegram/webhook`);
    }
    console.log(`🚀 Ry-ITSolutions Modular Backend Running on http://localhost:${PORT}`);
});

const gracefulShutdown = async (signal) => {
    console.log(`[Server] Signal ${signal} diterima: Menutup koneksi WhatsApp Bot secara bersih...`);
    try {
        if (typeof waBot.closeWABot === 'function') {
            await waBot.closeWABot();
        }
    } catch (e) {}
    process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Jaring pengaman: satu kegagalan library (mis. error sesi/kripto Baileys untuk satu nomor
// penerima) tidak boleh mematikan seluruh backend. Dulu proses mati di tengah pengiriman status
// sehingga sebagian penerima tidak pernah menerima story.
process.on('unhandledRejection', (reason) => {
    const msg = reason && reason.message ? reason.message : String(reason);
    console.error('[Process] unhandledRejection ditahan:', msg);
});
process.on('uncaughtException', (err) => {
    const msg = err && err.message ? err.message : String(err);
    console.error('[Process] uncaughtException ditahan:', msg);
});

module.exports = app;

