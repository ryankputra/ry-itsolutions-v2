/**
 * Admin Panel Management, Settings, Orders, CeirGO & KMSP Integration, Support Tickets
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const excel = require('exceljs');
const fetch = require('node-fetch');
const axios = require('axios');
const rateLimit = require('express-rate-limit');

const { db, dbGet, dbAll, dbRun } = require('../config/db');
const { isAuthenticated, isAdmin, sseSend, sseBroadcast } = require('../middleware/auth');
const { sendTelegramNotification } = require('../telegramService');
const { requiredSecret, safeSecretMatch } = require('../utils/secrets');
const INTERNAL_API_KEY = requiredSecret('INTERNAL_API_KEY');
const { getKmspAdminBalance } = require('./transactions');
const servicesRoutes = require('./services');
const getImeiServiceSettingsPublic = servicesRoutes.getImeiServiceSettings;
const ceirgoClient = require('../ceirgoClient');
const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
const ceirMaintenanceService = require('../services/ceirMaintenanceService');

const KMSP_API_KEY = process.env.KMSP_API_KEY;
const CEIRGO_API_KEY = process.env.CEIRGO_API_KEY;
const CEIRGO_BASE_URL = process.env.CEIRGO_BASE_URL || 'https://ceirgo.my.id';
const DB_PATH = path.join(__dirname, '..', 'database.sqlite');

const dbBackupUpload = multer({ dest: path.join(__dirname, '..', 'scratch') });

// Setup Multer for Manual Orders Updates
const manualOrderStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, path.join(__dirname, '..', 'public', 'uploads', 'manual_orders'));
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname) || '.jpg';
        cb(null, `admin_reply_${Date.now()}${ext}`);
    }
});
const manualOrderUpload = multer({
    storage: manualOrderStorage,
    limits: { fileSize: 10 * 1024 * 1024 }
}).fields([
    { name: 'admin_image', maxCount: 1 },
    { name: 'image', maxCount: 1 }
]);

// 1. GET /api/admin/users
router.get('/admin/users', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const users = await dbAll('SELECT id, name, email, balance, COALESCE(coins, 0) AS coins, role, status, createdAt, verifiedPhone, lastSeen FROM users ORDER BY createdAt DESC');
        const mapped = (users || []).map(u => ({
            ...u,
            isOnline: isUserOnline(u.id)
        }));
        res.status(200).json({ status: true, data: mapped });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal mengambil data pengguna." });
    }
});

// 1b. GET /api/admin/presence (Real-time Online Users & Total Online)
router.get('/admin/presence', isAuthenticated, isAdmin, (req, res) => {
    try {
        const stats = getOnlineStats();
        res.status(200).json({ status: true, ...stats });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal mengambil data pengguna online." });
    }
});

// 1c. GET /api/admin/user-logs (Paginated & Filterable Activity Logs)
router.get('/admin/user-logs', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { userId, action, search, page = 1, limit = 30 } = req.query;
        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
        const offset = (pageNum - 1) * limitNum;

        let whereClauses = [];
        let params = [];

        if (userId) {
            whereClauses.push("userId = ?");
            params.push(String(userId));
        }

        if (action && action !== 'ALL') {
            whereClauses.push("action = ?");
            params.push(String(action).toUpperCase());
        }

        if (search && String(search).trim()) {
            const s = `%${String(search).trim()}%`;
            whereClauses.push("(userName LIKE ? OR userEmail LIKE ? OR description LIKE ? OR ip LIKE ? OR path LIKE ?)");
            params.push(s, s, s, s, s);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

        const countRow = await dbGet(`SELECT COUNT(*) as total FROM user_activity_logs ${whereSql}`, params);
        const total = countRow ? countRow.total : 0;

        const logs = await dbAll(
            `SELECT id, userId, userName, userEmail, action, description, path, ip, userAgent, createdAt 
             FROM user_activity_logs ${whereSql} 
             ORDER BY id DESC LIMIT ? OFFSET ?`,
            [...params, limitNum, offset]
        );

        res.status(200).json({
            status: true,
            data: logs,
            total,
            page: pageNum,
            limit: limitNum,
            totalPages: Math.ceil(total / limitNum) || 1
        });
    } catch (e) {
        console.error("Error fetching user logs:", e);
        res.status(500).json({ status: false, message: "Gagal mengambil log aktivitas." });
    }
});

// 1d. GET /api/admin/user-logs/:userId (Logs for Specific User)
router.get('/admin/user-logs/:userId', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { userId } = req.params;
        const logs = await dbAll(
            `SELECT id, userId, userName, userEmail, action, description, path, ip, userAgent, createdAt 
             FROM user_activity_logs WHERE userId = ? 
             ORDER BY id DESC LIMIT 100`,
            [userId]
        );
        res.status(200).json({ status: true, data: logs });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal mengambil log pengguna." });
    }
});

// 1e. DELETE /api/admin/user-logs (Clear Logs)
router.delete('/admin/user-logs', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { olderThanDays, userId } = req.body || {};
        if (userId) {
            await dbRun("DELETE FROM user_activity_logs WHERE userId = ?", [userId]);
            return res.json({ status: true, message: `Log untuk pengguna ${userId} berhasil dibersihkan.` });
        }
        if (olderThanDays) {
            const days = parseInt(olderThanDays, 10);
            if (!isNaN(days) && days > 0) {
                await dbRun("DELETE FROM user_activity_logs WHERE createdAt < datetime('now', '-' || ? || ' days')", [days]);
                return res.json({ status: true, message: `Log lebih lama dari ${days} hari berhasil dibersihkan.` });
            }
        }
        await dbRun("DELETE FROM user_activity_logs");
        res.json({ status: true, message: "Seluruh log aktivitas berhasil dibersihkan." });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal membersihkan log aktivitas." });
    }
});

// 2. POST /api/admin/update-balance
// 2b. POST /api/admin/update-coins
router.post('/admin/update-coins', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { userId, amount } = req.body;
        const parsedAmount = parseInt(amount, 10);
        if (!userId || isNaN(parsedAmount) || parsedAmount === 0) {
            return res.status(400).json({ status: false, message: "Input koin tidak valid atau bernilai 0." });
        }

        const targetUser = await dbGet('SELECT name, coins FROM users WHERE id = ?', [userId]);
        if (!targetUser) {
            return res.status(404).json({ status: false, message: "Pengguna target tidak ditemukan." });
        }

        await dbRun('UPDATE users SET coins = MAX(0, COALESCE(coins, 0) + ?) WHERE id = ?', [parsedAmount, userId]);
        const updatedUser = await dbGet('SELECT coins FROM users WHERE id = ?', [userId]);

        try {
            if (typeof sseSend === 'function') {
                sseSend(userId, 'balance_update', { coins: updatedUser.coins, source: 'admin' });
            }
        } catch (e) {}

        res.status(200).json({
            status: true,
            message: `Koin ${targetUser.name} berhasil diubah (${parsedAmount > 0 ? '+' : ''}${parsedAmount}). Total koin: ${updatedUser.coins}.`,
            coins: updatedUser.coins
        });
    } catch (e) {
        console.error("Error updating user coins:", e);
        res.status(500).json({ status: false, message: "Gagal memperbarui koin pengguna." });
    }
});

router.post('/admin/update-balance', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { userId, amount } = req.body;
        const parsedAmount = parseFloat(amount);
        if (!userId || isNaN(parsedAmount) || parsedAmount === 0) {
            return res.status(400).json({ status: false, message: "Input tidak valid atau jumlah adalah nol." });
        }

        const targetUser = await dbGet('SELECT name, balance FROM users WHERE id = ?', [userId]);
        if (!targetUser) {
            return res.status(404).json({ status: false, message: "Pengguna target tidak ditemukan." });
        }
        const adminUser = await dbGet('SELECT name FROM users WHERE id = ?', [req.session.userId]);

        await dbRun('UPDATE users SET balance = balance + ? WHERE id = ?', [parsedAmount, userId]);
        const updatedUser = await dbGet('SELECT balance FROM users WHERE id = ?', [userId]);

        if (parsedAmount > 0) {
            const topUpId = `TU-ADMIN-${Date.now()}`;
            await dbRun(
                "INSERT INTO topups (id, userId, userName, baseAmount, uniqueAmount, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [topUpId, userId, targetUser.name, parsedAmount, parsedAmount, 'completed', new Date().toISOString()]
            );

            const notifMessage = `<b>✅ Top Up Manual Berhasil</b>\n──────────────────────\n👨‍💼 <b>Oleh Admin:</b> ${adminUser?.name || 'Admin'}\n👤 <b>Untuk Pengguna:</b> ${targetUser.name}\n💰 <b>Jumlah:</b> Rp ${parsedAmount.toLocaleString('id-ID')}\n📈 <b>Saldo Baru:</b> Rp ${updatedUser.balance.toLocaleString('id-ID')}`;
            sendTelegramNotification(notifMessage, 'group');

            sseSend(userId, 'balance_update', { balance: updatedUser.balance, source: 'admin' });
            sseSend(userId, 'transaction_status', { id: topUpId, type: 'topup', status: 'completed', message: 'Top up manual berhasil' });
        }

        res.status(200).json({ status: true, message: `Saldo ${targetUser.name} berhasil diubah. Saldo baru: Rp ${updatedUser.balance.toLocaleString('id-ID')}` });
    } catch (error) {
        res.status(500).json({ status: false, message: "Gagal memperbarui saldo." });
    }
});

// 3. POST /api/admin/update-user-role
router.post('/admin/update-user-role', isAuthenticated, isAdmin, async (req, res) => {
    const { userId, newRole } = req.body;
    if (!userId || !['user', 'reseller', 'admin'].includes(newRole)) {
        return res.status(400).json({ status: false, message: 'User ID atau Peran tidak valid.' });
    }
    try {
        const user = await dbGet("SELECT name FROM users WHERE id = ?", [userId]);
        if (!user) return res.status(404).json({ status: false, message: 'Pengguna tidak ditemukan.' });

        await dbRun("UPDATE users SET role = ? WHERE id = ?", [newRole, userId]);
        sseSend(userId, 'role_change', { newRole, reason: 'Peran diubah oleh Admin.' });
        sendTelegramNotification(`Peran untuk pengguna <b>${user.name}</b> telah diubah menjadi <b>${newRole.toUpperCase()}</b> oleh admin.`, 'admin');

        res.json({ status: true, message: `Peran untuk ${user.name} berhasil diubah menjadi ${newRole}.` });
    } catch (error) {
        res.status(500).json({ status: false, message: 'Gagal mengubah peran pengguna.' });
    }
});

// 4. POST /api/admin/approve-user & reject-user & delete-user
router.post('/admin/approve-user', isAuthenticated, isAdmin, async (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ status: false, message: "User ID diperlukan." });
    try {
        const userToApprove = await dbGet("SELECT email, name FROM users WHERE id = ?", [userId]);
        if (!userToApprove) return res.status(404).json({ status: false, message: "Pengguna tidak ditemukan." });

        const result = await dbRun('UPDATE users SET status = ? WHERE id = ? AND status = ?', ['approved', userId, 'pending']);
        if (result.changes === 0) return res.status(404).json({ status: false, message: "Pengguna sudah disetujui." });

        const adminUser = await dbGet("SELECT name FROM users WHERE id = ?", [req.session.userId]);
        sendTelegramNotification(
            `<b>✅ Persetujuan Pengguna Berhasil</b>\n──────────────────────\n👤 <b>Pengguna:</b> ${userToApprove.name} (${userToApprove.email})\n👨‍💼 <b>Disetujui oleh:</b> Admin ${adminUser?.name || 'Sistem'}`
        );

        res.status(200).json({ status: true, message: `Pengguna ${userToApprove.name} berhasil disetujui.` });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal menyetujui pengguna." });
    }
});

router.post('/admin/reject-user', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { userId } = req.body;
        if (!userId) return res.status(400).json({ status: false, message: "User ID diperlukan." });
        const user = await dbGet("SELECT name FROM users WHERE id = ?", [userId]);
        if (!user) return res.status(404).json({ status: false, message: "Pengguna tidak ditemukan." });
        await dbRun('DELETE FROM users WHERE id = ?', [userId]);
        res.status(200).json({ status: true, message: `Pengguna ${user.name} berhasil ditolak dan dihapus.` });
    } catch (error) {
        res.status(500).json({ status: false, message: "Gagal menolak pengguna." });
    }
});

router.post('/admin/delete-user', isAuthenticated, isAdmin, async (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ status: false, message: "User ID diperlukan." });
    if (req.session.userId === userId) return res.status(400).json({ status: false, message: "Anda tidak dapat menghapus akun Anda sendiri." });
    try {
        const result = await dbRun("DELETE FROM users WHERE id = ?", [userId]);
        if (result.changes === 0) return res.status(404).json({ status: false, message: "Pengguna tidak ditemukan." });
        res.json({ status: true, message: "Akun pengguna berhasil dihapus." });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal menghapus pengguna." });
    }
});

router.delete('/admin/delete-zero-balance', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const result = await dbRun("DELETE FROM users WHERE balance = 0 AND role != 'admin'");
        res.json({ status: true, message: `${result.changes} akun dengan saldo 0 berhasil dihapus.` });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal menghapus akun saldo 0." });
    }
});

// 5. GET /api/admin/manual-orders
router.get('/admin/manual-orders', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { type } = req.query; // 'manual' | 'automated' | undefined
        
        const orders = await dbAll(
            `SELECT t.*, 
                    u.verifiedPhone AS userVerifiedPhone, 
                    u.name AS userFullName, 
                    u.email AS userEmail, 
                    u.savedPhones AS userSavedPhones
             FROM transactions t
             LEFT JOIN users u ON t.userId = u.id
             WHERE t.service_type IN ('imei', 'ceir', 'barcode') 
                OR t.packageId LIKE 'cek_%' 
                OR t.packageId LIKE 'create_%' 
             ORDER BY t.createdAt DESC`
        );

        const automatedCodes = new Set([
            'cek_imei', 'cek_imei_beacukai', 'cek_history_imei', 'cek_validity', 'cek_digi', 'cek_sf',
            'create_barcode', 'create_barcode_samsung', 'create_barcode_redmi', 'create_barcode_ios26'
        ]);

        const speedRanges = await dbAll("SELECT key, value FROM settings WHERE key LIKE 'imei_speed_%_range'");
        const speedRangeMap = {
            fast: '1-3 Jam',
            semi: '1-12 Jam',
            slow: 'Max kirim jam 15:00, selesai max jam 00:00 WIB'
        };
        speedRanges.forEach(r => {
            const m = r.key.match(/^imei_speed_(.*)_range$/);
            if (m && r.value) speedRangeMap[m[1]] = r.value;
        });

        const isPhoneValid = (p, imei) => {
            if (!p) return false;
            const cleanDigits = String(p).trim().replace(/\D/g, '');
            const cleanImei = String(imei || '').replace(/\D/g, '');
            if (cleanDigits.length < 9 || cleanDigits.length > 14) return false;
            if (cleanImei && cleanDigits === cleanImei) return false;
            return cleanDigits.startsWith('08') || cleanDigits.startsWith('628') || cleanDigits.startsWith('8');
        };

        const resolveCustomerPhone = (trx) => {
            if (isPhoneValid(trx.targetPhone, trx.imei)) return String(trx.targetPhone).trim();
            if (isPhoneValid(trx.userVerifiedPhone, trx.imei)) return String(trx.userVerifiedPhone).trim();
            if (trx.userSavedPhones) {
                try {
                    const sp = JSON.parse(trx.userSavedPhones);
                    if (Array.isArray(sp)) {
                        for (const p of sp) {
                            if (isPhoneValid(p, trx.imei)) return String(p).trim();
                        }
                    }
                } catch (e) {}
            }
            return null;
        };

        let categorizedOrders = orders.map(o => {
            const pkgId = (o.packageId || '').toLowerCase();
            const sType = (o.service_type || '').toLowerCase();
            const isAuto = sType === 'ceir' || sType === 'barcode' || automatedCodes.has(pkgId) || pkgId.startsWith('cek_') || pkgId.startsWith('create_');

            let speedLabel = null;
            if (o.speed_option && o.speed_option !== 'instant') {
                const optKey = o.speed_option.toLowerCase();
                const rangeStr = speedRangeMap[optKey] || speedRangeMap['slow'];
                const optName = optKey === 'slow' ? 'Slow' : optKey === 'fast' ? 'Fast' : optKey === 'semi' ? 'Semi Fast' : optKey;
                speedLabel = `${optName} (${rangeStr})`;
            }

            const cleanCustPhone = resolveCustomerPhone(o);

            return {
                ...o,
                targetPhone: cleanCustPhone || null,
                customerPhone: cleanCustPhone || null,
                userVerifiedPhone: o.userVerifiedPhone || null,
                userName: o.userName || o.userFullName || 'Pelanggan',
                speed_label: speedLabel,
                speed_range: speedRangeMap[(o.speed_option || 'slow').toLowerCase()] || speedRangeMap['slow'],
                is_automated: isAuto,
                queue_type: isAuto ? 'automated' : 'manual'
            };
        });

        if (type === 'manual') {
            categorizedOrders = categorizedOrders.filter(o => !o.is_automated);
        } else if (type === 'automated') {
            categorizedOrders = categorizedOrders.filter(o => o.is_automated);
        }

        res.json({ status: true, data: categorizedOrders });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 6. PUT /api/admin/manual-orders/:id
router.put('/admin/manual-orders/:id', isAuthenticated, isAdmin, (req, res) => {
    manualOrderUpload(req, res, async (err) => {
        if (err) return res.status(400).json({ status: false, message: err.message });
        try {
            const trxId = req.params.id;
            const { status, admin_note } = req.body;

            const existingTrx = await dbGet("SELECT * FROM transactions WHERE id = ?", [trxId]);
            if (!existingTrx) return res.status(404).json({ status: false, message: "Transaksi tidak ditemukan" });

            let adminImagePath = existingTrx.admin_image;
            const uploadedFile = (req.files && req.files['admin_image'] && req.files['admin_image'][0]) ||
                                 (req.files && req.files['image'] && req.files['image'][0]);
            if (uploadedFile) {
                adminImagePath = `/uploads/manual_orders/${uploadedFile.filename}`;
            }

            const newStatus = status || existingTrx.status;
            let newNote = admin_note !== undefined ? admin_note : existingTrx.admin_note;
            const nowIso = new Date().toISOString();

            if (newStatus === 'success' && (!newNote || newNote.includes('Sinyal aktif') || newNote === 'Pesanan berhasil diselesaikan oleh admin.')) {
                const { calculateTransactionWarranty } = require('../utils/warrantyHelper');
                const warranty = calculateTransactionWarranty(existingTrx);
                if (warranty?.defaultSuccessNote) {
                    newNote = warranty.defaultSuccessNote;
                }
            }

            await dbRun("UPDATE transactions SET status = ?, admin_note = ?, admin_image = ?, updatedAt = ? WHERE id = ?",
                [newStatus, newNote, adminImagePath, nowIso, trxId]);

            let refundMsg = "";
            if (status === 'failed' && (existingTrx.status === 'pending' || existingTrx.status === 'processing' || existingTrx.status === 'in_queue')) {
                const refundAmount = Number(existingTrx.platformFee || existingTrx.originalPrice || 0);
                if (refundAmount > 0) {
                    await dbRun("UPDATE users SET balance = balance + ? WHERE id = ?", [refundAmount, existingTrx.userId]);
                    const updatedUser = await dbGet("SELECT balance FROM users WHERE id = ?", [existingTrx.userId]);
                    if (updatedUser) {
                        sseSend(existingTrx.userId, 'balance_update', { balance: updatedUser.balance, source: 'order_refund' });
                    }
                    refundMsg = ` Saldo Rp ${refundAmount.toLocaleString('id-ID')} telah dikembalikan.`;
                }
            }

            // Real-time instant notification via SSE to client browser
            if (existingTrx.userId) {
                sseSend(existingTrx.userId, 'transaction_status', { id: trxId, status: newStatus, message: newNote });
                sseSend(existingTrx.userId, 'transaction_update', { id: trxId, status: newStatus, note: newNote });
            }
            if (typeof sseBroadcast === 'function') {
                sseBroadcast('transaction_status', { id: trxId, status: newStatus, message: newNote });
            }

            // Process referral reward if transaction completed successfully
            if (newStatus === 'success' && existingTrx.status !== 'success') {
                try {
                    const { processReferralReward } = require('../services/referralService');
                    processReferralReward(trxId).catch(e => console.error('[Referral Reward Error]', e.message));
                } catch (e) {}
            }

            // WhatsApp notification to customer on status change
            if (newStatus !== existingTrx.status && (newStatus === 'processing' || newStatus === 'success' || newStatus === 'failed')) {
                try {
                    const { notifyCustomerOnStatusChange } = require('../services/waBot');
                    notifyCustomerOnStatusChange(trxId, newStatus, newNote).catch(e => console.error('[WABot Admin Notif Error]', e.message));
                } catch (e) {}
            }

            res.json({ status: true, message: `Pesanan berhasil diperbarui.${refundMsg}` });
        } catch (e) {
            res.status(500).json({ status: false, message: e.message });
        }
    });
});

// 7. POST /api/admin/manual-orders/:id/recheck (CeirGO Re-check Order Status)
router.post('/admin/manual-orders/:id/recheck', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const trxId = req.params.id;
        const trx = await dbGet("SELECT * FROM transactions WHERE id = ?", [trxId]);
        if (!trx) return res.status(404).json({ status: false, message: "Transaksi tidak ditemukan." });

        if (!CEIRGO_API_KEY) {
            return res.status(500).json({ status: false, message: "CEIRGO_API_KEY tidak dikonfigurasi." });
        }

        const ceirRef = trx.accessToken || trx.id;
        const ceirRes = await ceirgoClient.getOrderDetail(ceirRef);

        if (!ceirRes.status) {
            return res.status(502).json({ status: false, message: `CeirGO API error: ${ceirRes.message || 'Gagal mengecek order'}` });
        }

        const ceirData = ceirRes.data || ceirRes.fullResponse || {};
        let newStatus = trx.status;
        let note = trx.admin_note || '';

        const remoteStatus = (ceirData.status || ceirData.order_status || '').toLowerCase();
        if (remoteStatus === 'success' || remoteStatus === 'completed' || remoteStatus === 'succeeded') {
            newStatus = 'success';
            note = ceirData.result || ceirData.note || 'Sukses diverifikasi dari CeirGO';
        } else if (remoteStatus === 'failed' || remoteStatus === 'cancelled' || remoteStatus === 'rejected') {
            newStatus = 'failed';
            note = ceirData.reason || ceirData.error || 'Gagal dari CeirGO';
        } else if (remoteStatus === 'processing' || remoteStatus === 'paid') {
            newStatus = 'processing';
        }

        await dbRun("UPDATE transactions SET status = ?, admin_note = ?, api_response = ? WHERE id = ?",
            [newStatus, note, JSON.stringify(ceirData), trxId]);

        res.json({ status: true, message: "Status pesanan berhasil disinkronkan dengan CeirGO.", data: { status: newStatus, note, ceirData } });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message || "Gagal melakukan recheck CeirGO." });
    }
});

// 7b. POST /api/admin/orders/:id/retry-ceirgo & /api/admin/manual-orders/:id/retry-ceirgo
router.post(['/admin/orders/:id/retry-ceirgo', '/admin/manual-orders/:id/retry-ceirgo'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const trxId = req.params.id;
        const trx = await dbGet("SELECT * FROM transactions WHERE id = ?", [trxId]);
        if (!trx) return res.status(404).json({ status: false, message: "Transaksi tidak ditemukan." });

        const canonicalCode = (trx.packageId || trx.service_type || '').replace(/^ceirgo_price_/, '');
        const cleanImei = (trx.imei || '').split(/[\n,]+/)[0].trim().replace(/\D/g, '');

        if (!canonicalCode || !cleanImei) {
            return res.status(400).json({ status: false, message: "Data kode layanan atau IMEI tidak lengkap untuk disubmit ulang." });
        }

        console.log(`[Admin CeirGO Retry] Menjalankan submit ulang ${trxId} (${canonicalCode} -> ${cleanImei})...`);
        const ceirRes = await ceirgoClient.createOrder({
            code: canonicalCode,
            data: { imeis: [cleanImei] }
        });

        if (ceirRes.status && ceirRes.data) {
            const cd = ceirRes.data;
            const refId = cd.reference_id || cd.order_id || cd.trx_id || `CRG_${Date.now()}`;
            const serverStatus = (cd.status || cd.order_status || 'processing').toLowerCase();
            const finalStatus = (serverStatus === 'success' || serverStatus === 'completed') ? 'success' : 'processing';
            const note = typeof cd.result === 'string' ? cd.result : (cd.message || 'Sukses disubmit ulang ke CeirGO.');

            if (cd.remaining_balance != null) {
                const rb = Number(cd.remaining_balance);
                if (!isNaN(rb) && rb >= 0) {
                    await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('lastCeirgoBalance', ?)", [String(rb)]).catch(() => {});
                }
            }

            await dbRun(
                "UPDATE transactions SET status = ?, admin_note = ?, api_response = ?, kmspTrxId = ? WHERE id = ?",
                [finalStatus, note, JSON.stringify(cd.result || cd), refId, trxId]
            );

            return res.json({
                status: true,
                message: `Pesanan berhasil dikirim ulang ke CeirGO! Status: ${finalStatus.toUpperCase()}`,
                data: { status: finalStatus, refId, result: cd.result }
            });
        } else {
            const errMsg = ceirRes.message || ceirRes.error || 'Respon gagal dari CeirGO';
            const isBalanceErr = ceirRes.statusCode === 402 ||
                String(errMsg).toLowerCase().includes('balance-mu tidak mencukupi') ||
                String(errMsg).toLowerCase().includes('balance') ||
                String(errMsg).toLowerCase().includes('saldo') ||
                String(errMsg).toLowerCase().includes('tidak mencukupi') ||
                String(errMsg).toLowerCase().includes('user_insufficient_balance_error');

            console.error(`[Admin CeirGO Retry Error] ${trxId}:`, errMsg);
            const adminErrMsg = isBalanceErr
                ? "Saldo API akun CeirGO pusat Anda tidak mencukupi. Silakan lakukan Top Up saldo di portal https://ceirgo.id terlebih dahulu sebelum mencoba submit ulang."
                : `Gagal submit ulang ke CeirGO: ${errMsg}`;

            await dbRun(
                "UPDATE transactions SET status = 'cancelled', admin_note = ?, api_response = ? WHERE id = ?",
                [`[CeirGO Retry Error] ${isBalanceErr ? 'Saldo API CeirGO Habis: Silakan top-up di ceirgo.id' : errMsg}`, JSON.stringify(ceirRes), trxId]
            );
            return res.status(400).json({
                status: false,
                message: adminErrMsg
            });
        }
    } catch (e) {
        console.error("[Admin CeirGO Retry Exception]", e.message);
        res.status(500).json({ status: false, message: `Terjadi kendala: ${e.message}` });
    }
});

router.get('/admin/ceirgo-display-settings', async (req, res) => {
    try {
        const DEFAULT_CEK_CEIR = ['cek_imei', 'cek_imei_beacukai', 'cek_history_imei', 'cek_validity', 'cek_digi', 'cek_sf'];
        const DEFAULT_BARCODE = ['create_barcode', 'create_barcode_samsung', 'create_barcode_redmi', 'create_barcode_ios26'];

        const row = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_display_settings'");
        if (row && row.value) {
            const parsed = JSON.parse(row.value);
            const cekCeir = Array.isArray(parsed.cekCeir) && parsed.cekCeir.length > 0 ? parsed.cekCeir : DEFAULT_CEK_CEIR;
            const barcode = Array.isArray(parsed.barcode) && parsed.barcode.length > 0 ? parsed.barcode : DEFAULT_BARCODE;
            return res.json({ status: true, data: { cekCeir, barcode } });
        }
        res.json({ status: true, data: { cekCeir: DEFAULT_CEK_CEIR, barcode: DEFAULT_BARCODE } });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/ceirgo-display-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { cekCeir, barcode } = req.body;
        const val = JSON.stringify({
            cekCeir: Array.isArray(cekCeir) ? cekCeir : [],
            barcode: Array.isArray(barcode) ? barcode : []
        });
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('ceirgo_display_settings', ?)", [val]);
        res.json({ status: true, message: "Pengaturan tampilan CeirGO berhasil disimpan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/ceirgo-display-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { cekCeir, barcode } = req.body;
        const val = JSON.stringify({
            cekCeir: Array.isArray(cekCeir) ? cekCeir : [],
            barcode: Array.isArray(barcode) ? barcode : []
        });
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('ceirgo_display_settings', ?)", [val]);
        res.json({ status: true, message: "Pengaturan tampilan CeirGO berhasil disimpan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 8b. CeirGO Maintenance Mode Settings (GET & POST)
router.get('/admin/ceir-maintenance-mode', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const status = await ceirMaintenanceService.getCeirSystemStatus(true);
        res.json({
            status: true,
            success: true,
            data: status,
            ...status
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/ceir-maintenance-mode', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { mode } = req.body;
        if (!mode) {
            return res.status(400).json({
                status: false,
                message: "Parameter 'mode' wajib diisi ('auto' | 'manual_on' | 'manual_off')."
            });
        }

        const updatedMode = await ceirMaintenanceService.setCeirMaintenanceMode(mode);
        const status = await ceirMaintenanceService.getCeirSystemStatus(true);

        res.json({
            status: true,
            success: true,
            message: `Mode maintenance CEIR berhasil diubah menjadi '${updatedMode}'.`,
            data: status,
            ...status
        });
    } catch (e) {
        res.status(400).json({ status: false, message: e.message });
    }
});

// 9. CeirGO Pricing Configuration (POST & PUT)
router.post('/admin/ceirgo-pricing', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const pricing = req.body;
        for (const [key, value] of Object.entries(pricing)) {
            const normalizedKey = key.startsWith('ceirgo_price_') ? key : `ceirgo_price_${key}`;
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [normalizedKey, String(value)]);
        }
        res.json({ status: true, message: "Harga layanan CeirGO berhasil diperbarui." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/ceirgo-pricing', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const pricing = req.body;
        for (const [key, value] of Object.entries(pricing)) {
            const normalizedKey = key.startsWith('ceirgo_price_') ? key : `ceirgo_price_${key}`;
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [normalizedKey, String(value)]);
        }
        res.json({ status: true, message: "Harga layanan CeirGO berhasil diperbarui." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/ceirgo-pricing', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const rows = await dbAll("SELECT key, value FROM settings WHERE key LIKE 'ceirgo_price_%'");
        const pricing = rows.reduce((acc, row) => {
            const normalizedKey = row.key.replace(/^ceirgo_price_ceirgo_price_/, 'ceirgo_price_').replace('ceirgo_price_', '');
            acc[normalizedKey] = parseInt(row.value) || 0;
            return acc;
        }, {});
        res.json({ status: true, data: pricing, pricing });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/ceirgo-custom-names', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const row = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_custom_names'");
        let customNames = {};
        if (row && row.value) {
            try { customNames = JSON.parse(row.value); } catch (e) {}
        }
        res.json({ status: true, data: customNames, customNames });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/ceirgo-custom-names', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const customNames = req.body;
        const val = typeof customNames === 'object' && customNames !== null ? JSON.stringify(customNames) : '{}';
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('ceirgo_custom_names', ?)", [val]);
        res.json({ status: true, message: "Nama tampilan produk berhasil diperbarui." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 10. CeirGO Deposit & Providers
const DEFAULT_FALLBACK_PROVIDERS = [
    { id: 'gopay', code: 'gopay', name: 'QRIS Realtime 24 Jam', display_name: 'QRIS Realtime 24 Jam', min: 10000, fee: 0, type: 'qris', status: 'active' },
    { id: 'bank_bca', code: 'bank_bca', name: 'Transfer Bank BCA', display_name: 'Transfer Bank BCA', min: 50000, fee: 0, type: 'bank', status: 'maintenance' },
    { id: 'bank_jago', code: 'bank_jago', name: 'Bank Jago', display_name: 'Bank Jago', min: 50000, fee: 0, type: 'bank', status: 'inactive' }
];

router.get('/admin/ceirgo-deposit-providers', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const resp = await ceirgoClient.getDepositProviders();
        const rawItems = resp.data?.items || (Array.isArray(resp.data) ? resp.data : null);
        if (resp.status && Array.isArray(rawItems) && rawItems.length > 0) {
            const formatted = rawItems
                .filter(p => !p.status || p.status === 'active')
                .map(p => ({
                    id: p.code,
                    code: p.code,
                    name: (p.code === 'gopay' || p.channel === 'qris') ? 'QRIS Realtime 24 Jam' : (p.display_name || p.name),
                    display_name: (p.code === 'gopay' || p.channel === 'qris') ? 'QRIS Realtime 24 Jam' : (p.display_name || p.name),
                    status: p.status || 'active',
                    channel: p.channel || 'qris',
                    icon_url: p.icon_url,
                    min: p.rule?.min_deposit ? Number(p.rule.min_deposit) : 10000
                }));
            return res.json({ status: true, data: formatted.length > 0 ? formatted : DEFAULT_FALLBACK_PROVIDERS });
        }
        res.json({ status: true, data: DEFAULT_FALLBACK_PROVIDERS, fallback: true });
    } catch (e) {
        console.warn("[API Warning] CeirGO deposit providers fetch failed:", e.message);
        res.json({ status: true, data: DEFAULT_FALLBACK_PROVIDERS, fallback: true });
    }
});

router.get('/admin/ceirgo-deposit-provider/:code', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const resp = await ceirgoClient.getDepositProviderDetail(req.params.code);
        res.json(resp);
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/ceirgo-deposit', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const resp = await ceirgoClient.createDeposit(req.body);
        res.json(resp);
    } catch (e) {
        res.status(500).json({ status: false, message: e.message || "Gagal menghubungi server CeirGO" });
    }
});

router.get('/admin/ceirgo-deposits', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const resp = await ceirgoClient.getDeposits(req.query);
        res.json(resp);
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/ceirgo-deposit/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const resp = await ceirgoClient.getDepositDetail(req.params.id);
        res.json(resp);
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/ceirgo-orders', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const resp = await ceirgoClient.getOrders(req.query);
        res.json(resp);
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 11. KMSP Packages Management & Sync
router.post('/admin/sync-packages', isAuthenticated, isAdmin, async (req, res) => {
    try {
        if (!KMSP_API_KEY) return res.status(400).json({ status: false, message: "KMSP_API_KEY belum dikonfigurasi." });

        const response = await fetch(`https://golang-openapi-packagelist-xltembakservice.kmsp-store.com/v1?api_key=${KMSP_API_KEY}`, { timeout: 15000 });
        const kmspData = await response.json();

        if (!kmspData.status || !Array.isArray(kmspData.data)) {
            throw new Error(kmspData.message || "Gagal mengambil data dari KMSP.");
        }

        const kmspPackages = new Map(kmspData.data.map(p => [p.package_code, p]));
        const localPackages = await dbAll('SELECT package_code FROM packages');
        const localPackageCodes = new Set(localPackages.map(p => p.package_code));
        let added = 0, updated = 0;

        for (const [code, pkg] of kmspPackages.entries()) {
            const price = (parseInt(String(pkg.package_harga).replace(/\D/g, '')) || 0) / 100;
            const methods = JSON.stringify(pkg.available_payment_methods || []);
            if (localPackageCodes.has(code)) {
                await dbRun('UPDATE packages SET name = ?, description = ?, original_price = ?, payment_methods = ? WHERE package_code = ?',
                    [pkg.package_name, pkg.package_description || '', price, methods, code]);
                updated++;
            } else {
                await dbRun(`
                    INSERT INTO packages (package_code, name, description, original_price, platform_fee, reseller_fee, isVisible, category, isMultiPurchase, payment_methods, position) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [code, pkg.package_name, pkg.package_description || '', price, 0, 0, 0, 'reguler', 0, methods, 0]);
                added++;
            }
        }

        res.json({ status: true, message: `Sinkronisasi selesai. Ditambahkan: ${added}, Diperbarui: ${updated}.` });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/packages', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const packages = await dbAll('SELECT * FROM packages ORDER BY position ASC, rowid ASC');
        res.json({ status: true, data: packages });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/packages/bulk-update', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { packages } = req.body;
        if (!Array.isArray(packages)) return res.status(400).json({ status: false, message: "Invalid packages array" });

        for (const pkg of packages) {
            await dbRun(`
                UPDATE packages SET 
                    platform_fee = ?,
                    reseller_fee = ?,
                    isVisible = ?,
                    category = ?,
                    isMultiPurchase = ?,
                    position = ?
                WHERE package_code = ?
            `, [pkg.platform_fee, pkg.reseller_fee, pkg.isVisible, pkg.category, pkg.isMultiPurchase, pkg.position, pkg.package_code]);
        }
        res.json({ status: true, message: "Paket berhasil diperbarui." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 12. Manual Services Pricing Settings & IMEI Service Status
router.get('/admin/imei-service-status', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const s = await getImeiServiceSettingsPublic();
        res.json({
            status: true,
            isOpen: s.manualOpen,
            service_status: s.statusVal,
            note: s.note,
            openHour: s.openHour,
            closeHour: s.closeHour
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/imei-service-status', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { isOpen, service_status, note, openHour, closeHour } = req.body;
        const statusVal = (typeof isOpen !== 'undefined') ? (isOpen ? 'open' : 'closed') : (service_status || 'open');
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('imei_service_status', ?)", [statusVal]);
        if (typeof note !== 'undefined') {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('imei_service_note', ?)", [note]);
        }
        const parseHour = v => {
            if (v === '' || v === null || v === undefined) return null;
            const n = parseInt(v, 10);
            return Number.isFinite(n) && n >= 0 && n <= 23 ? String(n) : null;
        };
        const oh = parseHour(openHour);
        const ch = parseHour(closeHour);
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('imei_open_hour', ?)", [oh === null ? '' : oh]);
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('imei_close_hour', ?)", [ch === null ? '' : ch]);
        res.json({
            status: true,
            message: `Status layanan IMEI berhasil diperbarui menjadi ${statusVal}.`,
            isOpen: statusVal === 'open',
            service_status: statusVal,
            note: note || '',
            openHour: oh === null ? null : Number(oh),
            closeHour: ch === null ? null : Number(ch)
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/manual-services-pricing', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const pricing = req.body;
        for (const [key, value] of Object.entries(pricing)) {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, String(value)]);
        }
        res.json({ status: true, message: "Pengaturan harga layanan manual berhasil disimpan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 13. Menu & Announcement Settings
router.get('/admin/menu-settings', async (req, res) => {
    try {
        const row = await dbGet("SELECT value FROM settings WHERE key = 'show_beli_paket'");
        res.json({ status: true, data: { showBeliPaket: row ? row.value === 'true' : false } });
    } catch (error) {
        res.status(500).json({ status: false, message: error.message });
    }
});

router.put('/admin/menu-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { showBeliPaket } = req.body;
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('show_beli_paket', ?)", [String(showBeliPaket)]);
        res.json({ status: true, message: "Pengaturan menu berhasil disimpan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/announcement', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { message, bgColor } = req.body;
        if (message !== undefined && message.trim()) {
            const annId = `ann_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
            const chosenBg = bgColor || '#0066cc';
            await dbRun("INSERT INTO announcements (id, message, createdAt, bgColor, is_active) VALUES (?, ?, ?, ?, 1)", [annId, message.trim(), new Date().toISOString(), chosenBg]);
            if (bgColor) {
                await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('announcementBgColor', ?)", [chosenBg]);
            }
            sseBroadcast('announcement', { id: annId, message: message.trim(), bgColor: chosenBg });
        }
        res.json({ status: true, message: "Pengumuman berhasil diperbarui." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/announcements', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const list = await dbAll('SELECT * FROM announcements ORDER BY datetime(createdAt) DESC LIMIT 50');
        res.json({ status: true, data: list });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.delete('/admin/announcement/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        await dbRun('DELETE FROM announcements WHERE id = ?', [id]);
        res.json({ status: true, message: 'Broadcast pengumuman berhasil dihapus.' });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Helper function to fetch live CeirGO profile and balance via GET /api/me & ledger fallbacks
async function getCeirgoAdminBalance() {
    try {
        const profileRes = await ceirgoClient.getProfile();
        console.log("[CEIRGO_ME_DEBUG] Balance check summary:", JSON.stringify({
            status: profileRes.status,
            connected: profileRes.connected,
            statusCode: profileRes.statusCode,
            balance: profileRes.balance,
            hasLiveBalance: profileRes.hasLiveBalance,
            isFromCache: profileRes.isFromCache,
            message: profileRes.message
        }));

        let bal = profileRes.balance;

        if (bal == null || isNaN(bal)) {
            const cachedRow = await dbGet("SELECT value FROM settings WHERE key IN ('lastCeirgoBalance', 'ceirgo_balance', 'ceirgoBalance') AND value IS NOT NULL AND value != '' ORDER BY ROWID DESC LIMIT 1").catch(() => null);
            if (cachedRow && cachedRow.value != null) {
                const cachedVal = Number(cachedRow.value);
                if (!isNaN(cachedVal) && cachedVal >= 0) {
                    bal = cachedVal;
                }
            }
        }

        const isConnected = Boolean(profileRes.connected || profileRes.status);
        const finalBal = Number(bal || 0);

        return {
            balance: finalBal,
            connected: isConnected,
            live: Boolean(profileRes.hasLiveBalance),
            isFromCache: Boolean(profileRes.isFromCache),
            error: isConnected ? null : profileRes.message,
            profile: profileRes
        };
    } catch (e) {
        console.error("[API Error] getCeirgoAdminBalance failed:", e.message);
        const cachedRow = await dbGet("SELECT value FROM settings WHERE key IN ('lastCeirgoBalance', 'ceirgo_balance', 'ceirgoBalance') AND value IS NOT NULL AND value != '' ORDER BY ROWID DESC LIMIT 1").catch(() => null);
        const cachedVal = cachedRow && cachedRow.value ? Number(cachedRow.value) : 0;
        return { balance: isNaN(cachedVal) ? 0 : cachedVal, connected: false, live: false, isFromCache: true, error: e.message, profile: {} };
    }
}

// 14. Admin Balances
router.get('/admin/kmsp-balance', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const balance = await getKmspAdminBalance();
        res.status(200).json({ status: true, data: { balance, kmspBalance: balance }, kmspBalance: balance });
    } catch (error) {
        res.status(500).json({ status: false, message: "Gagal terhubung ke KMSP." });
    }
});

router.get('/admin/ceirgo-balance', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const ceirgoInfo = await getCeirgoAdminBalance();
        const bal = Number(ceirgoInfo.balance || 0);
        const isConnected = Boolean(ceirgoInfo.connected || ceirgoInfo.live || bal > 0);

        return res.status(200).json({
            status: isConnected,
            connected: isConnected,
            live: Boolean(ceirgoInfo.live),
            ceirgoBalance: bal,
            balance: bal,
            error: isConnected ? null : ceirgoInfo.error,
            data: {
                ceirgoBalance: bal,
                balance: bal,
                connected: isConnected,
                live: Boolean(ceirgoInfo.live),
                error: isConnected ? null : ceirgoInfo.error,
                reserved: 0,
                profile: ceirgoInfo.profile?.profile || null,
                role: ceirgoInfo.profile?.role || null,
                permissions: ceirgoInfo.profile?.permissions || []
            }
        });
    } catch (e) {
        console.error("[API Error] CeirGO balance fetch failed:", e.message);
        res.status(200).json({
            status: false,
            connected: false,
            live: false,
            ceirgoBalance: 0,
            balance: 0,
            error: e.message,
            data: {
                balance: 0,
                ceirgoBalance: 0,
                connected: false,
                live: false,
                reserved: 0,
                error: e.message
            },
            fallback: true
        });
    }
});

router.post('/admin/ceirgo-balance/set', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { balance } = req.body;
        const num = Number(balance);
        if (isNaN(num)) return res.status(400).json({ status: false, message: "Nominal tidak valid" });
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('lastCeirgoBalance', ?)", [String(num)]);
        return res.status(200).json({ status: true, message: `Saldo CeirGO berhasil disimpan ke cache: Rp ${num.toLocaleString('id-ID')}`, balance: num, ceirgoBalance: num });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/provider-balances', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const kmspBal = await getKmspAdminBalance();
        const ceirgoInfo = await getCeirgoAdminBalance();
        const ceirgoBal = Number(ceirgoInfo.balance || 0);
        const isConnected = Boolean(ceirgoInfo.connected || ceirgoInfo.live || ceirgoBal > 0);

        return res.status(200).json({
            status: true,
            ceirgoBalance: ceirgoBal,
            kmspBalance: Number(kmspBal || 0),
            balance: ceirgoBal,
            connected: isConnected,
            ceirgoConnected: isConnected,
            ceirgoLive: Boolean(ceirgoInfo.live),
            ceirgoError: isConnected ? null : ceirgoInfo.error,
            data: {
                ceirgoBalance: ceirgoBal,
                kmspBalance: Number(kmspBal || 0),
                kmsp: Number(kmspBal || 0),
                ceirgo: ceirgoBal,
                balance: ceirgoBal,
                connected: isConnected,
                ceirgoConnected: isConnected,
                ceirgoLive: Boolean(ceirgoInfo.live),
                ceirgoError: isConnected ? null : ceirgoInfo.error,
                profile: ceirgoInfo.profile?.profile || null,
                role: ceirgoInfo.profile?.role || null,
                permissions: ceirgoInfo.profile?.permissions || []
            }
        });
    } catch (e) {
        console.error("[API Error] provider-balances failed:", e.message);
        res.status(500).json({ status: false, message: e.message || "Gagal mengambil saldo provider." });
    }
});

// 15. Broadcast System
router.post('/admin/broadcast', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { title, message, voucherCode, targetTelegram, targetWhatsApp, targetInApp, targetWebPush, bgColor } = req.body;
        if (!message) return res.status(400).json({ status: false, message: "Pesan broadcast wajib diisi." });

        if (targetInApp) {
            const annId = `ann_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
            const inAppMessage = title ? `[${title}] ${message}${voucherCode ? ' (Gunakan Kupon: ' + voucherCode + ')' : ''}` : message;
            const chosenBg = bgColor || '#0066cc';
            await dbRun("INSERT INTO announcements (id, message, createdAt, bgColor, is_active) VALUES (?, ?, ?, ?, 1)", [annId, inAppMessage, new Date().toISOString(), chosenBg]);
            if (bgColor) await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('announcementBgColor', ?)", [chosenBg]);
            sseBroadcast('announcement', { id: annId, message: inAppMessage, bgColor: chosenBg });
        }

        if (targetTelegram) {
            let tgMsg = `<b>${title || 'INFORMASI PROMO TERBARU'}</b>\n──────────────────────\n${message}`;
            if (voucherCode) tgMsg += `\n\n<b>KODE VOUCHER:</b> <code>${voucherCode}</code>`;
            sendTelegramNotification(tgMsg, 'group');
        }

        if (targetWhatsApp) {
            try {
                const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
                const targetMode = req.body.targetMode === 'admin_only' ? 'admin_only' : 'all';
                let coupon = null;
                if (voucherCode) {
                    coupon = await dbGet("SELECT * FROM coupons WHERE UPPER(code) = ?", [voucherCode.trim().toUpperCase()]);
                }

                if (coupon && typeof waBot.notifyPromoBroadcast === 'function') {
                    waBot.notifyPromoBroadcast({
                        coupon,
                        customMessage: message,
                        targetMode
                    }).catch(e => console.error('[Broadcast WA Promo Error]', e.message));
                } else if (typeof waBot.notifyPromoBroadcast === 'function') {
                    // General promo broadcast with banner
                    waBot.notifyPromoBroadcast({
                        coupon: {
                            code: voucherCode || 'RYPROMO',
                            discount_type: 'percent',
                            discount_value: 10,
                            end_date: null
                        },
                        customMessage: `${title ? `*${title}*\n` : ''}${message}`,
                        targetMode
                    }).catch(e => console.error('[Broadcast WA Error]', e.message));
                }
            } catch (wErr) {
                console.error('[Broadcast WA Error]', wErr.message);
            }
        }

        if (targetWebPush) {
            try {
                const { broadcastPushNotification } = require('../services/webPushService');
                const pushBody = voucherCode ? `${message} (Kupon: ${voucherCode})` : message;
                broadcastPushNotification({
                    title: title || '🔥 Promo Spesial Ry-ITSolutions!',
                    body: pushBody,
                    url: '/add-roamer',
                    tag: `promo-${Date.now()}`
                }).catch(() => {});
            } catch (pErr) {}
        }

        res.json({ status: true, message: "Pesan broadcast berhasil dikirimkan!" });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 16. Coupons Management (GET, POST, PUT, DELETE)
router.get('/admin/coupons', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const coupons = await dbAll("SELECT * FROM coupons ORDER BY created_at DESC");
        const claimCounts = await dbAll("SELECT coupon_id, COUNT(*) as count FROM user_claimed_coupons GROUP BY coupon_id");
        const claimMap = {};
        claimCounts.forEach(c => { claimMap[c.coupon_id] = c.count; });
        const enriched = coupons.map(c => ({
            ...c,
            total_claimed_count: claimMap[c.id] || 0
        }));
        res.json({ status: true, data: enriched });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/coupons', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { code, discount_type, discount_value, min_order_amount, max_discount_amount, max_usage_limit, max_claim_limit, is_public, start_date, end_date, max_per_user } = req.body;
        if (!code || !discount_value) return res.status(400).json({ status: false, message: "Kode dan nilai diskon wajib diisi." });

        const cleanCode = code.trim().toUpperCase();
        const existing = await dbGet("SELECT id FROM coupons WHERE UPPER(code) = ?", [cleanCode]);
        if (existing) {
            return res.status(400).json({ status: false, message: `Kode kupon "${cleanCode}" sudah digunakan. Silakan gunakan kode lain.` });
        }

        const couponId = `cpn_${Date.now()}`;
        await dbRun(`
            INSERT INTO coupons (id, code, discount_type, discount_value, min_order_amount, max_discount_amount, max_usage_limit, max_claim_limit, used_count, is_active, is_public, start_date, end_date, max_per_user, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?)
        `, [
            couponId,
            cleanCode,
            discount_type || 'fixed',
            Number(discount_value),
            Number(min_order_amount) || 0,
            Number(max_discount_amount) || 0,
            Number(max_usage_limit) || 100,
            Number(max_claim_limit) || Number(max_usage_limit) || 100,
            is_public !== undefined ? Number(is_public) : 1,
            start_date || null,
            end_date || null,
            Number(max_per_user) || 1,
            new Date().toISOString()
        ]);

        if (req.body.notify_wa || req.body.send_notification) {
            const targetMode = req.body.notify_target === 'all' ? 'all' : 'admin_only';
            const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
            if (typeof waBot.notifyPromoBroadcast === 'function') {
                waBot.notifyPromoBroadcast({
                    coupon: {
                        id: couponId,
                        code: cleanCode,
                        discount_type: discount_type || 'fixed',
                        discount_value: Number(discount_value),
                        min_order_amount: Number(min_order_amount) || 0,
                        max_discount_amount: Number(max_discount_amount) || 0,
                        max_claim_limit: Number(max_claim_limit) || 100,
                        end_date: end_date || null,
                        total_claimed_count: 0
                    },
                    customMessage: req.body.custom_message || '',
                    targetMode
                }).catch(err => console.error('[Auto Promo WA Broadcast Error]', err));
            }

            if (req.body.send_web_notification !== false) {
                const isPercent = discount_type === 'percent';
                const discText = isPercent ? `${discount_value}%` : `Rp ${Number(discount_value).toLocaleString('id-ID')}`;
                const annId = `ann_promo_${Date.now()}`;
                const annMsg = `[PROMO SPESIAL] Gunakan Voucher "${cleanCode}" dan nikmati potongan ${discText}! Klik menu Klaim Voucher untuk mengklaim.`;
                dbRun("INSERT INTO announcements (id, message, createdAt) VALUES (?, ?, ?)", [annId, annMsg, new Date().toISOString()]).catch(() => {});
                sseBroadcast('announcement', { message: annMsg, bgColor: '#2563eb' });
            }
        }

        res.json({ status: true, message: "Kupon promo berhasil dibuat." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/coupons/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const coupon = await dbGet("SELECT * FROM coupons WHERE id = ?", [req.params.id]);
        if (!coupon) return res.status(404).json({ status: false, message: "Kupon tidak ditemukan." });

        if (Object.keys(req.body).length === 1 && req.body.is_active !== undefined) {
            await dbRun("UPDATE coupons SET is_active = ? WHERE id = ?", [Number(req.body.is_active), req.params.id]);
            return res.json({ status: true, message: "Status kupon berhasil diubah." });
        }

        const { code, discount_type, discount_value, min_order_amount, max_discount_amount, max_usage_limit, max_claim_limit, is_public, start_date, end_date, max_per_user, is_active } = req.body;

        if (code) {
            const cleanCode = code.trim().toUpperCase();
            const existing = await dbGet("SELECT id FROM coupons WHERE UPPER(code) = ? AND id != ?", [cleanCode, req.params.id]);
            if (existing) {
                return res.status(400).json({ status: false, message: `Kode kupon "${cleanCode}" sudah digunakan oleh kupon lain.` });
            }
        }

        await dbRun(`
            UPDATE coupons SET
                code = COALESCE(?, code),
                discount_type = COALESCE(?, discount_type),
                discount_value = COALESCE(?, discount_value),
                min_order_amount = COALESCE(?, min_order_amount),
                max_discount_amount = COALESCE(?, max_discount_amount),
                max_usage_limit = COALESCE(?, max_usage_limit),
                max_claim_limit = COALESCE(?, max_claim_limit),
                is_public = COALESCE(?, is_public),
                start_date = ?,
                end_date = ?,
                max_per_user = COALESCE(?, max_per_user),
                is_active = COALESCE(?, is_active)
            WHERE id = ?
        `, [
            code ? code.trim().toUpperCase() : null,
            discount_type || null,
            discount_value !== undefined ? Number(discount_value) : null,
            min_order_amount !== undefined ? Number(min_order_amount) : null,
            max_discount_amount !== undefined ? Number(max_discount_amount) : null,
            max_usage_limit !== undefined ? Number(max_usage_limit) : null,
            max_claim_limit !== undefined ? Number(max_claim_limit) : null,
            is_public !== undefined ? Number(is_public) : null,
            start_date !== undefined ? (start_date || null) : coupon.start_date,
            end_date !== undefined ? (end_date || null) : coupon.end_date,
            max_per_user !== undefined ? Number(max_per_user) : null,
            is_active !== undefined ? Number(is_active) : null,
            req.params.id
        ]);

        res.json({ status: true, message: "Kupon promo berhasil diperbarui." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.delete('/admin/coupons/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        await dbRun("DELETE FROM user_claimed_coupons WHERE coupon_id = ?", [req.params.id]).catch(() => {});
        await dbRun("DELETE FROM coupons WHERE id = ?", [req.params.id]);
        res.json({ status: true, message: "Kupon berhasil dihapus." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Preview daftar & jumlah target broadcast WhatsApp aktif (Exclude 2025 legacy)
// Internal trigger to test promo broadcast to Admin WhatsApp
router.post("/admin/test-promo-to-admin", async (req, res) => {
    const remoteIp = req.socket.remoteAddress;
    const isLocal = remoteIp === "127.0.0.1" || remoteIp === "::1" || remoteIp === "::ffff:127.0.0.1";
    if (!isLocal && (!req.session || !req.session.userId)) {
        return res.status(403).json({ status: false, message: "Forbidden" });
    }

    try {
        const couponCode = req.body.code || "SEPTEMBERCERAH";
        const coupon = await dbGet("SELECT * FROM coupons WHERE UPPER(code) = ?", [couponCode.toUpperCase()]);
        if (!coupon) return res.status(404).json({ status: false, message: "Kupon tidak ditemukan" });

        const waBot = require("../services/waBot");
        const result = await waBot.notifyPromoBroadcast({
            coupon,
            customMessage: req.body.customMessage || "",
            targetMode: "admin_only"
        });
        res.json({ status: true, result });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get("/admin/broadcast-recipients", isAuthenticated, isAdmin, async (req, res) => {
    try {
        const waBot = require("../services/waBot");
        const mode = req.query.mode === "admin_only" ? "admin_only" : "all";
        const recipients = typeof waBot.getBroadcastRecipients === "function"
            ? await waBot.getBroadcastRecipients(mode)
            : [];
        res.json({
            status: true,
            mode,
            count: recipients.length,
            recipients
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Broadcast Promo Kupon via WhatsApp & Web
router.post('/admin/coupons/:id/broadcast', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const coupon = await dbGet("SELECT * FROM coupons WHERE id = ?", [req.params.id]);
        if (!coupon) return res.status(404).json({ status: false, message: "Kupon tidak ditemukan." });

        const { targetMode = 'admin_only', customMessage = '', sendWebNotification = true } = req.body;
        const claimRow = await dbGet("SELECT COUNT(*) as count FROM user_claimed_coupons WHERE coupon_id = ?", [coupon.id]);
        const enrichedCoupon = {
            ...coupon,
            total_claimed_count: claimRow?.count || 0
        };

        const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
        let waResult = null;
        if (typeof waBot.notifyPromoBroadcast === 'function') {
            waResult = await waBot.notifyPromoBroadcast({
                coupon: enrichedCoupon,
                customMessage,
                targetMode
            });
        }

        // Web In-App announcement
        if (sendWebNotification) {
            const isPercent = coupon.discount_type === 'percent';
            const discText = isPercent ? `${coupon.discount_value}%` : `Rp ${Number(coupon.discount_value).toLocaleString('id-ID')}`;
            const annId = `ann_promo_${Date.now()}`;
            const annMsg = `[PROMO SPESIAL] Gunakan Voucher "${coupon.code}" dan nikmati potongan ${discText}! Klik menu Klaim Voucher untuk mengklaim.`;
            await dbRun("INSERT INTO announcements (id, message, createdAt) VALUES (?, ?, ?)", [annId, annMsg, new Date().toISOString()]);
            sseBroadcast('announcement', { message: annMsg, bgColor: '#2563eb' });
        }

        res.json({
            status: true,
            message: targetMode === 'all' 
                ? `Promo voucher ${coupon.code} berhasil disebarkan ke ${waResult?.totalSent || 0} nomor WhatsApp!` 
                : `Uji coba notifikasi promo ${coupon.code} berhasil dikirim ke WhatsApp Admin!`,
            data: waResult
        });
    } catch (e) {
        console.error("Error broadcasting coupon promo:", e);
        res.status(500).json({ status: false, message: e.message || "Gagal menyebarkan promo voucher." });
    }
});

// Broadcast Produk Baru via WhatsApp & Web
router.post('/admin/products/broadcast', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { product, targetMode = 'admin_only', customMessage = '', sendWebNotification = true } = req.body;
        if (!product || !product.name) {
            return res.status(400).json({ status: false, message: "Data produk wajib diisi." });
        }

        const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
        let waResult = null;
        if (typeof waBot.notifyNewProductBroadcast === 'function') {
            waResult = await waBot.notifyNewProductBroadcast({
                product,
                customMessage,
                targetMode
            });
        }

        if (sendWebNotification) {
            const annId = `ann_prod_${Date.now()}`;
            const annMsg = `[PRODUK BARU] ${product.name} kini telah tersedia dengan harga mulai Rp ${Number(product.price || 0).toLocaleString('id-ID')}! Cek sekarang.`;
            await dbRun("INSERT INTO announcements (id, message, createdAt) VALUES (?, ?, ?)", [annId, annMsg, new Date().toISOString()]);
            sseBroadcast('announcement', { message: annMsg, bgColor: '#059669' });
        }

        res.json({
            status: true,
            message: targetMode === 'all'
                ? `Notifikasi produk baru '${product.name}' berhasil disebarkan ke ${waResult?.totalSent || 0} nomor WhatsApp!`
                : `Uji coba notifikasi produk baru '${product.name}' berhasil dikirim ke WhatsApp Admin!`,
            data: waResult
        });
    } catch (e) {
        console.error("Error broadcasting product:", e);
        res.status(500).json({ status: false, message: e.message || "Gagal menyebarkan notifikasi produk." });
    }
});

// 17. Referral Settings (GET & POST)
router.get('/admin/referral-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const rows = await dbAll("SELECT key, value FROM settings WHERE key LIKE 'referral_%'");
        const data = rows.reduce((acc, r) => { acc[r.key] = r.value; return acc; }, {});
        res.json({ status: true, data });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/referral-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const settings = req.body;
        for (const [key, value] of Object.entries(settings)) {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, String(value)]);
        }
        res.json({ status: true, message: "Pengaturan referral berhasil disimpan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 18. Admin Reviews Management (POST & DELETE)
router.post('/admin/reviews', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { userName, userAvatar, productId, serviceType, variation, rating, comment, images, likesCount, userRole, userTotalOrders, userJoinedAt, transactionDate } = req.body;
        const reviewId = `rev_adm_${Date.now()}`;
        const dummyUserId = `usr_adm_${Date.now()}`;
        const avatarClean = userAvatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(userName || 'User')}&backgroundColor=0066cc&textColor=ffffff`;

        await dbRun(`
            INSERT INTO reviews (id, userId, userName, userAvatar, orderId, productId, serviceType, variation, rating, comment, images, likesCount, transactionDate, userJoinedAt, userTotalOrders, userRole, createdAt)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            reviewId, dummyUserId, userName, avatarClean, `trx_adm_${Date.now()}`, productId || 'add-roamer', serviceType || 'imei',
            variation || 'GARANSI 3 BULAN', Number(rating) || 5, comment, JSON.stringify(images || []), Number(likesCount) || 5,
            transactionDate || new Date().toISOString().substring(0, 10), userJoinedAt || '2026-01-15T08:30:00.000Z', Number(userTotalOrders) || 12, userRole || 'Pembeli Terverifikasi', new Date().toISOString()
        ]);

        res.json({ status: true, message: "Ulasan dummy berhasil ditambahkan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.delete('/admin/reviews/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        await dbRun("DELETE FROM reviews WHERE id = ?", [req.params.id]);
        res.json({ status: true, message: "Ulasan berhasil dihapus." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 19. Payment Gateway Configuration (User & Admin Access)
router.get(['/payment/active-gateway', '/admin/payment-gateway'], async (req, res) => {
    try {
        const row = await dbGet("SELECT value FROM settings WHERE key IN ('payment_gateway', 'paymentGateway') ORDER BY key DESC");
        const activeGw = row ? row.value : 'orkut';
        const formattedGw = activeGw === 'gopay' ? 'gopay' : 'nobu';
        res.json({
            status: true,
            success: true,
            gateway: activeGw,
            activeGateway: formattedGw,
            data: {
                gateway: activeGw,
                activeGateway: formattedGw,
                merchants: {
                    nobu: 'RYYSTORE OK2285905',
                    gopay: 'RyyStore IT Solutions'
                }
            }
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/payment-gateway', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { gateway } = req.body;
        const selected = gateway || 'orkut';
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('payment_gateway', ?)", [selected]);
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('paymentGateway', ?)", [selected]);
        res.json({ status: true, message: `Gateway pembayaran berhasil diubah ke ${selected.toUpperCase()}.` });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Dual Gateway Mode (GoPay & ShopeePay Rotation)
router.get('/admin/dual-gateway', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const modeRow = await dbGet("SELECT value FROM settings WHERE key = 'payment_gateway_mode'");
        const counterRow = await dbGet("SELECT value FROM settings WHERE key = 'payment_counter'");
        const urlRow = await dbGet("SELECT value FROM settings WHERE key = 'shoppepay_gateway_url'");
        const startRow = await dbGet("SELECT value FROM settings WHERE key = 'rotate_start'");
        res.json({
            status: true,
            mode: modeRow ? modeRow.value : 'rotate',
            rotate_start: startRow ? startRow.value : 'gopay',
            counter: counterRow ? parseInt(counterRow.value || '0', 10) : 0,
            shoppepay_url: urlRow ? urlRow.value : (process.env.SHOPPEPAY_GATEWAY_URL || 'http://localhost:3003'),
            merchants: {
                gopay: 'GoPay Merchant (Anda)',
                shoppepay: 'ShopeePay Merchant (Pacar)'
            }
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/dual-gateway', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { mode, shoppepay_url, rotate_start } = req.body;
        if (mode && ['rotate', 'gopay', 'shoppepay'].includes(mode)) {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('payment_gateway_mode', ?)", [mode]);
        }
        if (rotate_start && ['gopay', 'shoppepay'].includes(rotate_start)) {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('rotate_start', ?)", [rotate_start]);
        }
        if (shoppepay_url) {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('shoppepay_gateway_url', ?)", [shoppepay_url]);
        }
        res.json({ status: true, message: 'Konfigurasi Dual Gateway GoPay & ShopeePay berhasil disimpan.' });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/dual-gateway/reset-counter', isAuthenticated, isAdmin, async (req, res) => {
    try {
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('payment_counter', '0')");
        res.json({ status: true, message: 'Counter rotasi berhasil di-reset ke 0.' });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post('/admin/dual-gateway/simulate-rotation', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { advancePaymentCounter } = require('../services/paymentRouter');
        const advRes = await advancePaymentCounter(dbGet, dbRun);
        res.json({ status: true, message: `Counter berhasil digulirkan ke #${advRes.newCounter}. Giliran gateway berikutnya: ${advRes.nextGateway.toUpperCase()}`, data: advRes });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.get('/admin/dual-gateway/health', isAuthenticated, isAdmin, async (req, res) => {
    const gopayUrl = process.env.GOPAY_GATEWAY_URL || 'http://localhost:3002';
    const shoppepayUrl = process.env.SHOPPEPAY_GATEWAY_URL || 'http://localhost:3003';
    const gopayKey = requiredSecret('GOPAY_GATEWAY_API_KEY');
    const shoppepayKey = requiredSecret('SHOPPEPAY_GATEWAY_API_KEY');

    const results = {
        gopay: { online: false, message: '', latency_ms: null },
        shoppepay: { online: false, message: '', latency_ms: null }
    };

    // Test GoPay
    const startGp = Date.now();
    try {
        const gpRes = await axios.get(`${gopayUrl}/token-status`, {
            headers: { 'x-api-key': gopayKey },
            timeout: 4000
        });
        const gpData = gpRes.data?.data || gpRes.data;
        const isConnected = gpData?.token_status === 'valid' || gpRes.status === 200;
        results.gopay = {
            online: true,
            message: isConnected ? 'GoPay Gateway Online & Sesi GoBiz Aktif' : 'GoPay Gateway Online (Belum Login)',
            latency_ms: Date.now() - startGp,
            details: gpData
        };
    } catch (e) {
        // Fallback coba /health
        try {
            const hRes = await axios.get(`${gopayUrl}/health`, { timeout: 3000 });
            results.gopay = {
                online: true,
                message: 'GoPay Gateway Online',
                latency_ms: Date.now() - startGp,
                details: hRes.data
            };
        } catch (hErr) {
            results.gopay = {
                online: false,
                message: e.response?.data?.message || e.message || 'Koneksi ke port 3002 gagal',
                latency_ms: Date.now() - startGp
            };
        }
    }

    // Test ShopeePay
    const startSp = Date.now();
    try {
        const spRes = await axios.get(`${shoppepayUrl}/`, {
            headers: { 'x-api-key': shoppepayKey },
            timeout: 4000
        });
        results.shoppepay = {
            online: true,
            message: 'ShopeePay Gateway Online & Siap',
            latency_ms: Date.now() - startSp,
            details: spRes.data
        };
    } catch (e) {
        results.shoppepay = {
            online: false,
            message: e.response?.data?.message || e.message || 'Koneksi ke port 3003 gagal',
            latency_ms: Date.now() - startSp
        };
    }

    res.json({ status: true, data: results });
});

// 20. WhatsApp & Fonnte Settings
router.get('/admin/whatsapp-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const tokenRow = await dbGet("SELECT value FROM settings WHERE key = 'whatsapp_token'");
        const urlRow = await dbGet("SELECT value FROM settings WHERE key = 'whatsapp_url'");
        const autoRow = await dbGet("SELECT value FROM settings WHERE key = 'whatsapp_auto_send'");
        res.json({
            status: true,
            data: {
                token: tokenRow ? tokenRow.value : '',
                url: urlRow ? urlRow.value : 'https://api.fonnte.com/send',
                autoSend: autoRow ? autoRow.value === 'true' : false
            }
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/whatsapp-settings', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { token, url, autoSend } = req.body;
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('whatsapp_token', ?)", [token || '']);
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('whatsapp_url', ?)", [url || 'https://api.fonnte.com/send']);
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('whatsapp_auto_send', ?)", [String(autoSend)]);
        res.json({ status: true, message: "Pengaturan WhatsApp berhasil disimpan." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// 22. Maintenance & Dev Mode API
router.get('/admin/maintenance-status', async (req, res) => {
    try {
        const row = await dbGet("SELECT value FROM settings WHERE key = 'maintenanceMode'");
        res.json({ status: true, maintenanceMode: row ? row.value === 'true' : false });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.put('/admin/maintenance-status', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { maintenanceMode } = req.body;
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('maintenanceMode', ?)", [String(Boolean(maintenanceMode))]);
        res.json({ status: true, maintenanceMode: Boolean(maintenanceMode), message: "Status maintenance berhasil diubah." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// Dev-mode bypass (kunci UI admin di /adminmode).
// DEFAULT MATI. Aktif hanya bila ALLOW_DEV_MODE_LOGIN=1 DAN DEV_MODE_PASSKEY diset
// (minimal 16 karakter) di environment. Tidak ada fallback hardcoded dan tidak
// membaca passkey dari database, supaya tidak ada nilai default yang bisa ditebak.
// Pesan balasan selalu sama untuk passkey salah / endpoint mati / bukan admin,
// jadi endpoint ini tidak bisa dipakai sebagai alat verifikasi tebakan.
const devModeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { status: false, message: 'Terlalu banyak percobaan. Coba lagi nanti.' }
});

router.post('/admin/dev-mode-login', devModeLimiter, async (req, res) => {
    const deny = () => res.status(403).json({ status: false, message: 'Passkey salah atau Anda bukan admin.' });
    try {
        // Admin yang sudah login tetap boleh membuka dev mode tanpa passkey.
        if (req.session && req.session.userId) {
            const user = await dbGet('SELECT id, role FROM users WHERE id = ?', [req.session.userId]);
            if (user && user.role === 'admin') {
                return res.json({ status: true, message: 'Passkey valid.' });
            }
        }

        if (process.env.ALLOW_DEV_MODE_LOGIN !== '1') return deny();
        const expected = process.env.DEV_MODE_PASSKEY || '';
        if (expected.length < 16) return deny();

        const provided = typeof (req.body && req.body.passkey) === 'string' ? req.body.passkey : '';
        if (!safeSecretMatch(provided, expected)) return deny();
        return res.json({ status: true, message: 'Passkey valid.' });
    } catch (e) {
        return res.status(500).json({ status: false, message: 'Gagal memproses permintaan.' });
    }
});

// 21. Admin Support Tickets
router.get('/user/tickets', isAuthenticated, async (req, res) => {
    try {
        const tickets = await dbAll("SELECT * FROM tickets WHERE userId = ? ORDER BY updatedAt DESC", [req.session.userId]);
        res.json({ status: true, data: tickets });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal mengambil daftar tiket.' });
    }
});

router.post('/user/tickets', isAuthenticated, async (req, res) => {
    try {
        const { subject, message } = req.body;
        if (!subject || !message) return res.status(400).json({ status: false, message: 'Subjek dan pesan wajib diisi.' });

        const ticketId = `TKT-${Date.now()}`;
        const messageId = `MSG-${Date.now()}`;
        const now = new Date().toISOString();

        await dbRun("INSERT INTO tickets (id, userId, subject, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)", [ticketId, req.session.userId, subject, 'open', now, now]);
        await dbRun("INSERT INTO ticket_messages (id, ticketId, senderId, senderRole, message, createdAt) VALUES (?, ?, ?, ?, ?, ?)", [messageId, ticketId, req.session.userId, 'user', message, now]);

        const user = await dbGet("SELECT name FROM users WHERE id = ?", [req.session.userId]);
        sendTelegramNotification(`<b>💬 TIKET BANTUAN BARU</b>\n──────────────────────\n<b>User:</b> ${user.name}\n<b>Subjek:</b> ${subject}\n<b>Pesan:</b>\n<i>${message}</i>`, 'admin');

        res.json({ status: true, message: 'Tiket berhasil dibuat.' });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal membuat tiket.' });
    }
});

router.get('/tickets/:id', isAuthenticated, async (req, res) => {
    try {
        const ticket = await dbGet("SELECT tickets.*, users.name as userName FROM tickets JOIN users ON tickets.userId = users.id WHERE tickets.id = ?", [req.params.id]);
        if (!ticket) return res.status(404).json({ status: false, message: 'Tiket tidak ditemukan.' });

        const currentUser = await dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
        if (currentUser.role !== 'admin' && ticket.userId !== req.session.userId) {
            return res.status(403).json({ status: false, message: 'Akses ditolak.' });
        }

        const messages = await dbAll("SELECT ticket_messages.*, users.name as senderName FROM ticket_messages JOIN users ON ticket_messages.senderId = users.id WHERE ticketId = ? ORDER BY ticket_messages.createdAt ASC", [req.params.id]);
        res.json({ status: true, data: { ticket, messages } });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal mengambil detail tiket.' });
    }
});

router.post('/tickets/:id/messages', isAuthenticated, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message) return res.status(400).json({ status: false, message: 'Pesan wajib diisi.' });

        const ticket = await dbGet("SELECT * FROM tickets WHERE id = ?", [req.params.id]);
        if (!ticket) return res.status(404).json({ status: false, message: 'Tiket tidak ditemukan.' });

        const currentUser = await dbGet('SELECT role, name FROM users WHERE id = ?', [req.session.userId]);
        const isAdminUser = currentUser.role === 'admin';

        if (!isAdminUser && ticket.userId !== req.session.userId) {
            return res.status(403).json({ status: false, message: 'Akses ditolak.' });
        }

        const messageId = `MSG-${Date.now()}`;
        const now = new Date().toISOString();
        const newStatus = isAdminUser ? 'answered' : 'open';

        await dbRun("INSERT INTO ticket_messages (id, ticketId, senderId, senderRole, message, createdAt) VALUES (?, ?, ?, ?, ?, ?)", [messageId, req.params.id, req.session.userId, isAdminUser ? 'admin' : 'user', message, now]);
        await dbRun("UPDATE tickets SET status = ?, updatedAt = ? WHERE id = ?", [newStatus, now, req.params.id]);

        if (isAdminUser) {
            sseSend(ticket.userId, 'announcement', { title: 'Balasan Tiket', message: `Admin telah membalas tiket Anda: ${ticket.subject}` });
        } else {
            sendTelegramNotification(`<b>💬 BALASAN TIKET</b>\n──────────────────────\n<b>User:</b> ${currentUser.name}\n<b>Subjek:</b> ${ticket.subject}\n<b>Pesan:</b>\n<i>${message}</i>`, 'admin');
        }

        res.json({ status: true, message: 'Balasan terkirim.' });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal membalas tiket.' });
    }
});

router.get('/admin/tickets', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const tickets = await dbAll("SELECT tickets.*, users.name as userName FROM tickets JOIN users ON tickets.userId = users.id ORDER BY tickets.updatedAt DESC");
        res.json({ status: true, data: tickets });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal mengambil semua tiket.' });
    }
});

router.put(['/admin/tickets/:id/status', '/admin/tickets/:id/close'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        const finalStatus = status || 'closed';
        await dbRun("UPDATE tickets SET status = ?, updatedAt = ? WHERE id = ?", [finalStatus, new Date().toISOString(), req.params.id]);
        res.json({ status: true, message: `Tiket berhasil diubah menjadi ${finalStatus}.` });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal mengubah status tiket.' });
    }
});

router.delete('/admin/tickets/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        await dbRun("DELETE FROM ticket_messages WHERE ticketId = ?", [req.params.id]);
        await dbRun("DELETE FROM tickets WHERE id = ?", [req.params.id]);
        res.json({ status: true, message: "Tiket berhasil dihapus." });
    } catch (e) {
        res.status(500).json({ status: false, message: "Gagal menghapus tiket." });
    }
});

// 22. Admin Auto Deploy Trigger & Log
router.post('/admin/deploy', isAuthenticated, isAdmin, async (req, res) => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const logPath = path.join(__dirname, '..', 'deploy.log');

    // Immediately respond so frontend opens the deployment console
    res.json({ status: true, message: "Proses deployment dimulai." });

    const appendLog = (text) => {
        try {
            fs.appendFileSync(logPath, text);
        } catch (e) {}
    };

    // Initialize clean log
    try {
        fs.writeFileSync(logPath, `[DEPLOY] ${new Date().toLocaleString('id-ID')}: Memulai auto-deploy cepat (Tanpa Rebuild)...\n`);
        appendLog(`[DEPLOY] Direktori Repo: ${repoRoot}\n\n`);
    } catch (e) {
        console.error("Failed to write deploy.log:", e);
    }

    // Execute commands sequentially
    const { spawn } = require('child_process');

    const runCmd = (fullCmd, cwd) => {
        return new Promise((resolve, reject) => {
            appendLog(`$ ${fullCmd}\n`);
            const proc = spawn(fullCmd, { cwd, shell: true });

            proc.stdout.on('data', (data) => {
                appendLog(data.toString());
            });

            proc.stderr.on('data', (data) => {
                appendLog(data.toString());
            });

            proc.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`Command '${fullCmd}' exited with code ${code}`));
            });

            proc.on('error', (err) => {
                appendLog(`Error: ${err.message}\n`);
                reject(err);
            });
        });
    };

    (async () => {
        try {
            appendLog("[DEPLOY] Langkah 1/3: Menarik commit terbaru & bundle produksi dari origin/main...\n");
            await runCmd('git fetch --all', repoRoot);
            await runCmd('git reset --hard origin/main', repoRoot);

            appendLog("\n[DEPLOY] Langkah 2/3: Memperbarui dependencies backend jika ada update...\n");
            await runCmd('npm --prefix tembak-paket-app/backend install --omit=dev --no-audit || npm --prefix backend install --omit=dev --no-audit || true', repoRoot);

            appendLog("\n[DEPLOY] Langkah 3/3: Memuat ulang runner service (PM2)...\n");
            await runCmd('pm2 restart all || pm2 restart frontend backend', repoRoot);

            appendLog("\n=========================================\n");
            appendLog("[DEPLOY] SELESAI DENGAN KODE 0: Deploy Berhasil Tanpa Rebuild!\n");
            appendLog("=========================================\n");
        } catch (err) {
            appendLog(`\n[DEPLOY] ERROR: ${err.message}\n`);
            appendLog("=========================================\n");
            appendLog("[DEPLOY] SELESAI DENGAN KODE 1: Proses gagal.\n");
            appendLog("=========================================\n");
        }
    })();
});

router.get('/admin/deploy-status', isAuthenticated, isAdmin, (req, res) => {
    const logPath = path.join(__dirname, '..', 'deploy.log');
    if (!fs.existsSync(logPath)) {
        return res.json({ status: false, log: 'Belum ada log deployment.' });
    }
    try {
        const logContent = fs.readFileSync(logPath, 'utf8');
        res.json({ status: true, log: logContent });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal membaca log.' });
    }
});


router.get(['/admin/baileys/logs', '/admin/wabot/logs', '/admin/whatsapp/logs'], isAuthenticated, isAdmin, (req, res) => {
    const logs = typeof waBot.getWALogs === 'function' ? waBot.getWALogs() : [];
    res.json({ status: true, success: true, logs });
});

// 23. WhatsApp Bot Status & Web-Based QR Code Endpoints (Universal Baileys / WABot Support)
router.get(['/admin/baileys/status', '/admin/wabot/status', '/admin/whatsapp/status'], isAuthenticated, isAdmin, (req, res) => {
    let waStatus = waBot.getWAStatus();
    // Auto-trigger initialization only if completely disconnected and not connecting/qr_ready
    if (!waStatus.connected && !waStatus.isConnected && waStatus.state === 'disconnected') {
        waBot.initWABot(false).catch(() => {});
        waStatus = waBot.getWAStatus();
    }
    const isConn = Boolean(waStatus.connected || waStatus.isConnected);
    const data = {
        connected: isConn,
        isConnected: isConn,
        status: isConn ? 'open' : waStatus.state,
        state: waStatus.state,
        connectedPhone: waStatus.connectedPhone,
        currentQrCode: waStatus.currentQrCode,
        qrCode: waStatus.qrCode,
        qr: waStatus.qrCode,
        statusText: waStatus.statusText,
        logs: waStatus.logs || []
    };
    res.json({
        status: true,
        success: true,
        data: data,
        ...data,
        status: true
    });
});

router.post(['/admin/baileys/init', '/admin/wabot/init', '/admin/whatsapp/init'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const forceNew = req.body?.forceNew === true;
        await waBot.initWABot(forceNew);
        res.json({ status: true, success: true, message: "Inisialisasi WhatsApp Bot berhasil dipicu. Kode QR akan muncul dalam beberapa detik." });
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: "Gagal inisialisasi WhatsApp: " + err.message });
    }
});

router.post(['/admin/baileys/upgrade', '/admin/wabot/upgrade'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const repoRoot = findRepoRoot();
        const cmd = "npm --prefix tembak-paket-app/backend install @whiskeysockets/baileys@6.7.24 --no-audit --ignore-scripts || npm install @whiskeysockets/baileys@6.7.24 --no-audit --ignore-scripts";
        exec(cmd, { cwd: repoRoot }, (err, stdout, stderr) => {
            if (err) {
                return res.status(500).json({ status: false, message: "Gagal upgrade: " + err.message });
            }
            exec("pm2 restart backend || pm2 restart all", { cwd: repoRoot });
            res.json({ status: true, message: "Baileys berhasil di-upgrade ke v6.7.24! Backend sedang dimuat ulang." });
        });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
});

router.post(['/admin/baileys/reset', '/admin/wabot/reset', '/admin/whatsapp/reset'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        await waBot.initWABot(true);
        res.json({
            status: true,
            success: true,
            message: "Sesi WhatsApp berhasil direset. Menghasilkan QR Code baru dalam beberapa detik..."
        });
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: "Gagal mereset sesi WhatsApp: " + err.message });
    }
});

router.post(['/admin/baileys/pairing-code', '/admin/wabot/pairing-code', '/admin/whatsapp/pairing-code'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const phone = req.body?.phone || req.body?.phoneNumber;
        if (!phone) {
            return res.status(400).json({ status: false, success: false, message: "Nomor WhatsApp wajib diisi." });
        }
        const result = await waBot.requestPairingCode(phone);
        if (result.status) {
            res.json({ status: true, success: true, code: result.code, phone: result.phone, message: "Kode pairing 8 digit berhasil dibuat." });
        } else {
            res.status(500).json({ status: false, success: false, message: result.message || "Gagal membuat kode pairing." });
        }
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: "Gagal membuat kode pairing: " + err.message });
    }
});

router.post(['/admin/baileys/fix-e2e', '/admin/wabot/fix-e2e', '/admin/whatsapp/fix-e2e', '/admin/whatsapp/refresh-sessions'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const count = typeof waBot.purgeStalePeerSessions === 'function' ? waBot.purgeStalePeerSessions() : 0;
        if (typeof waBot.sendTextMessage === 'function' && req.body?.testPhone) {
            await waBot.sendTextMessage(req.body.testPhone, "✅ Sesi enkripsi WhatsApp bot berhasil diperbarui.");
        }
        res.json({
            status: true,
            success: true,
            message: `Berhasil membersihkan ${count} cache sesi enkripsi kontak lama. Kunci Signal diperbarui tanpa logout.`
        });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

router.post(['/admin/baileys/logout', '/admin/wabot/logout', '/admin/whatsapp/logout'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const ok = await waBot.logoutWABot();
        res.json({ status: true, success: true, message: ok ? "Berhasil logout WhatsApp." : "Sesi WhatsApp telah dihapus." });
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: "Gagal logout: " + err.message });
    }
});

// 23b. POST /api/admin/test-warranty-claim-wa
router.post('/admin/test-warranty-claim-wa', (req, res, next) => {
    const providedKey = req.headers["x-internal-key"];
    // Fail-closed: if INTERNAL_API_KEY not configured, header path is completely disabled
    const validHeader = !!INTERNAL_API_KEY && safeSecretMatch(providedKey, INTERNAL_API_KEY);
    // Localhost check via socket address (not spoofable via headers)
    const socketAddr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
    const isLocalhost = socketAddr === "127.0.0.1" || socketAddr === "::1" || socketAddr === "::ffff:127.0.0.1";
    if (validHeader || isLocalhost) {
        return next();
    }
    return isAuthenticated(req, res, () => isAdmin(req, res, next));
}, async (req, res) => {
    try {
        const { notifyWarrantyClaim } = require('../services/waBot');
        const results = await notifyWarrantyClaim({
            imei: req.body?.imei || '356789123456789',
            packageName: req.body?.packageName || 'Add Roamer 3 Bulan (All Operator)',
            customerName: req.body?.customerName || 'Ryan (Uji Coba Klaim Garansi)',
            customerPhone: req.body?.customerPhone || '6287767287284',
            issueDescription: req.body?.issueDescription || 'Sinyal tiba-tiba hilang / No Service setelah 1 bulan pemakaian.',
            warrantyText: req.body?.warrantyText || 'Garansi Aktif 3 Bulan (Sisa 48 Hari)',
            ticketId: req.body?.ticketId || 'GRS-TEST-99',
            trxId: req.body?.trxId || 'TRX-SAMPLE-001'
        });
        res.json({ status: true, success: true, message: "Pesan klaim garansi uji coba berhasil dikirim ke nomor WhatsApp admin.", data: results });
    } catch (err) {
        res.status(500).json({ status: false, error: err.message });
    }
});

router.post(['/admin/baileys/test', '/admin/wabot/test', '/admin/whatsapp/test'], (req, res, next) => {
    const providedKey = req.headers['x-internal-key'];
    const socketAddr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
    const isLocalhost = socketAddr === '127.0.0.1' || socketAddr === '::1' || socketAddr === '::ffff:127.0.0.1';
    if (safeSecretMatch(providedKey, INTERNAL_API_KEY) || isLocalhost) {
        return next();
    }
    return isAuthenticated(req, res, () => isAdmin(req, res, next));
}, async (req, res) => {
    try {
        const phone = req.body?.targetPhone || req.body?.phone;
        if (phone) {
            const text = req.body?.message || "Halo! Ini adalah pesan tes notifikasi otomatis dari WhatsApp Bot (Ry-ITSolutions). Bot WhatsApp Toko berfungsi normal dan aktif!";
            const sent = await waBot.sendTextMessage(phone, text);
            return res.json({ status: true, success: true, message: "Pesan tes berhasil dikirim ke +" + phone, data: sent });
        }
        const results = await waBot.testAdminNotification(req.body?.message);
        res.json({ status: true, success: true, message: "Pesan tes berhasil dikirim ke nomor admin.", data: results });
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: "Error kirim pesan tes: " + err.message });
    }
});

router.post(['/admin/story/trigger-test', '/story/trigger-test'], (req, res, next) => {
    const providedKey = req.headers['x-internal-key'];
    const socketAddr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
    const isLocalhost = socketAddr === '127.0.0.1' || socketAddr === '::1' || socketAddr === '::ffff:127.0.0.1';
    if (safeSecretMatch(providedKey, INTERNAL_API_KEY) || isLocalhost) {
        return next();
    }
    return isAuthenticated(req, res, () => isAdmin(req, res, next));
}, async (req, res) => {
    try {
        const rawPhones = Array.isArray(req.body?.phones) ? req.body.phones : [];
        const jids = rawPhones.map(p => {
            let c = String(p).replace(/\D/g, '');
            if (c.startsWith('0')) c = '62' + c.substring(1);
            else if (!c.startsWith('62')) c = '62' + c;
            return `${c}@s.whatsapp.net`;
        }).filter(j => /^628\d{7,11}@s\.whatsapp\.net$/.test(j));
        if (jids.length === 0) {
            return res.status(400).json({ status: false, message: 'Daftar phones kosong / tidak valid' });
        }
        const sharp = require('sharp');
        const label = String(req.body?.label || 'TES STATUS').slice(0, 40).toUpperCase();
        const jam = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">` +
            `<rect width="1080" height="1920" fill="#0B1220"/>` +
            `<text x="540" y="880" font-family="Arial, sans-serif" font-size="92" font-weight="700" fill="#FFFFFF" text-anchor="middle">${label}</text>` +
            `<text x="540" y="1000" font-family="Arial, sans-serif" font-size="54" fill="#94A3B8" text-anchor="middle">${jam} WIB</text>` +
            `<text x="540" y="1120" font-family="Arial, sans-serif" font-size="44" fill="#60A5FA" text-anchor="middle">abaikan / uji jangkauan</text>` +
            `</svg>`;
        const imageFile = typeof req.body?.imageFile === 'string' ? req.body.imageFile : '';
        let buffer;
        if (imageFile && /^\/tmp\/[\w.\-]+$/.test(imageFile) && require('fs').existsSync(imageFile)) {
            buffer = require('fs').readFileSync(imageFile);
        } else {
            buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
        }
        const { publishWhatsAppStory } = require('../services/waBot');
        const caption = typeof req.body?.caption === 'string' ? req.body.caption : 'TES STATUS — abaikan';
        const result = await publishWhatsAppStory(buffer, caption, false, null, { audienceJidList: jids });
        return res.json({ status: true, jids, result });
    } catch (err) {
        return res.status(500).json({ status: false, message: err.message });
    }
});

router.post(['/admin/story/trigger-open', '/story/trigger-open'], (req, res, next) => {
    const providedKey = req.headers['x-internal-key'];
    const socketAddr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
    const isLocalhost = socketAddr === '127.0.0.1' || socketAddr === '::1' || socketAddr === '::ffff:127.0.0.1';
    if (safeSecretMatch(providedKey, INTERNAL_API_KEY) || isLocalhost) {
        return next();
    }
    return isAuthenticated(req, res, () => isAdmin(req, res, next));
}, async (req, res) => {
    try {
        const { publishOpenStory } = require('../services/igDirectService');
        const result = await publishOpenStory({ imageOnly: req.body?.imageOnly === true, openOnly: req.body?.openOnly === true });
        return res.json({ status: true, message: 'Story BUKA dipublikasikan ulang', result });
    } catch (err) {
        return res.status(500).json({ status: false, message: err.message });
    }
});

router.post(['/admin/story/trigger-update', '/story/trigger-update'], (req, res, next) => {
    const providedKey = req.headers['x-internal-key'];
    const socketAddr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
    const isLocalhost = socketAddr === '127.0.0.1' || socketAddr === '::1' || socketAddr === '::ffff:127.0.0.1';
    if (safeSecretMatch(providedKey, INTERNAL_API_KEY) || isLocalhost) {
        return next();
    }
    return isAuthenticated(req, res, () => isAdmin(req, res, next));
}, async (req, res) => {
    try {
        const { publishRiveraStory } = require('../services/igDirectService');
        const customPayload = req.body?.payload;
        const messageText = req.body?.messageText;
        if (messageText) {
            const { handleRiveraGroupMessage } = require('../services/waBot');
            const result = await handleRiveraGroupMessage(messageText, "Server Pusat", "Server Update");
            return res.json({ status: true, message: 'Story & status updated via message text', result });
        }
        const payload = customPayload || {
            type: 'PARTIAL_CLOSE',
            title: 'UPDATE SLOT',
            badge: 'UPDATE STATUS LAYANAN',
            services: [
                { name: '3B SF FAST', status: 'READY', desc: 'Prioritas Server Aktif' },
                { name: '3B SF SLOW', status: 'READY', desc: 'Done Malam • Sent s/d Sore' },
                { name: '3B IND EXE', status: 'CLOSED', desc: 'Full Slot / Ditutup Sementara' }
            ],
            note: '3B SF Fast & Slow Ready • Jalur EXE Ditutup Sementara'
        };
        const result = await publishRiveraStory(payload);
        return res.json({
            status: true,
            message: 'Story updated and published successfully',
            result: {
                instagram: result.instagram,
                whatsapp: result.whatsapp
            }
        });
    } catch (err) {
        return res.status(500).json({ status: false, message: err.message });
    }
});

router.post(['/admin/baileys/test-suite', '/admin/wabot/test-suite', '/admin/whatsapp/test-suite'], (req, res, next) => {
    const providedKey = req.headers['x-internal-key'];
    const socketAddr = req.socket?.remoteAddress || req.connection?.remoteAddress || "";
    const isLocalhost = socketAddr === '127.0.0.1' || socketAddr === '::1' || socketAddr === '::ffff:127.0.0.1';
    if (safeSecretMatch(providedKey, INTERNAL_API_KEY) || isLocalhost) {
        return next();
    }
    return isAuthenticated(req, res, () => isAdmin(req, res, next));
}, async (req, res) => {
    try {
        const targetCustomer = req.body?.customerPhone || "085156692166";
        const cleanCust = waBot.cleanPhone ? waBot.cleanPhone(targetCustomer) : targetCustomer;

        const rawAdmins = await waBot.getAdminPhoneNumbers();
        const testAdmins = (rawAdmins || []).filter(Boolean);

        // Purge stale contact sessions to force fresh Signal E2E prekey exchange with WhatsApp servers
        if (typeof waBot.purgeStalePeerSessions === 'function') {
            const purgedCount = waBot.purgeStalePeerSessions();
            console.log(`[WA Test Suite] Purged ${purgedCount} stale peer session files before running test suite.`);
        }

        const logs = [];

        // 1. General Test Message
        const timeStr = new Date().toLocaleTimeString("id-ID", { hour: '2-digit', minute: '2-digit' });
        const testMsg = `*TESTING KONEKSI WHATSAPP BOT RY-ITSOLUTIONS*\n\n` +
            `• *Waktu Pengujian:* ${timeStr} WIB\n` +
            `• *Status:* Socket Baileys Online & Terhubung Realtime.\n\n` +
            `Pesan pengujian ini dikirim untuk memastikan format pesan rapi, profesional, dan bebas dari kendala "Menunggu pesan ini".\n\n` +
            `🤖 _Pesan ini dikirim otomatis oleh Sistem Bot Ry-ITSolutions._`;

        if (cleanCust) {
            const resCust = await waBot.sendTextMessage(cleanCust, testMsg);
            logs.push({ target: `Customer (${cleanCust})`, test: "Test 1 Message", result: resCust });
        }

        for (const adminP of testAdmins) {
            const resAdmin = await waBot.sendTextMessage(adminP, testMsg);
            logs.push({ target: `Admin (${adminP})`, test: "Test 1 Message", result: resAdmin });
        }

        // 2. New Order Notification Test (Add Roamer)
        const dummyNum = Math.floor(1000 + Math.random() * 9000);
        const mockOrder = {
            id: `TEST-IMEI-${dummyNum}`,
            userName: "Budi (Testing Pelanggan)",
            packageName: "Add Roamer 3 Bulan Garansi (Star Seller)",
            serviceType: "imei",
            imei: "351234161234567",
            price: 250000,
            speedOption: "fast",
            customerPhone: cleanCust,
            targetPhone: cleanCust
        };

        try {
            await waBot.notifyNewOrder(mockOrder);
            logs.push({ target: "Admin & Customer", test: "Test 2 notifyNewOrder", status: "success" });
        } catch (e) {
            logs.push({ target: "Admin & Customer", test: "Test 2 notifyNewOrder", status: "error", error: e.message });
        }

        // 3. Notifikasi Pembayaran Sukses GoPay ke Admin & Telegram
        try {
            if (typeof waBot.notifyPaymentSuccessToAdmin === 'function') {
                const resPayGoPay = await waBot.notifyPaymentSuccessToAdmin({
                    userName: "Budi (Pelanggan GoPay)",
                    userContact: cleanCust || "085156692166",
                    amount: 250000,
                    trxId: `INV-GOPAY-${dummyNum}`,
                    refTag: `TEST-GP-${dummyNum}`,
                    gatewayUsed: 'gopay',
                    serviceOrItem: 'Add Roamer 3 Bulan Garansi',
                    nextGateway: 'ShopeePay Gateway'
                });
                logs.push({ target: "Admin WA & Telegram", test: "Test 3 Payment GoPay", status: "success", result: resPayGoPay });
            }
        } catch (e) {
            logs.push({ target: "Admin WA & Telegram", test: "Test 3 Payment GoPay", status: "error", error: e.message });
        }

        // 4. Notifikasi Pembayaran Sukses ShopeePay ke Admin & Telegram
        try {
            if (typeof waBot.notifyPaymentSuccessToAdmin === 'function') {
                const resPayShopee = await waBot.notifyPaymentSuccessToAdmin({
                    userName: "Siti (Pelanggan ShopeePay)",
                    userContact: cleanCust || "085156692166",
                    amount: 150000,
                    trxId: `INV-SHOPEE-${dummyNum}`,
                    refTag: `TEST-SP-${dummyNum}`,
                    gatewayUsed: 'shopeepay',
                    serviceOrItem: 'Cek Riwayat IMEI (CEIR GO)',
                    nextGateway: 'GoPay Gateway'
                });
                logs.push({ target: "Admin WA & Telegram", test: "Test 4 Payment ShopeePay", status: "success", result: resPayShopee });
            }
        } catch (e) {
            logs.push({ target: "Admin WA & Telegram", test: "Test 4 Payment ShopeePay", status: "error", error: e.message });
        }

        // 5. Notifikasi Klaim Garansi Sinyal ke Admin
        try {
            if (typeof waBot.notifyWarrantyClaim === 'function') {
                const resWarranty = await waBot.notifyWarrantyClaim({
                    imei: "351234161234567",
                    packageName: "Add Roamer 3 Bulan Garansi",
                    customerName: "Budi (Testing Klaim)",
                    customerPhone: cleanCust,
                    issueDescription: "Sinyal hilang setelah update iOS, butuh tembak ulang.",
                    warrantyText: "Garansi Aktif (Sisa 45 Hari)",
                    ticketId: `WRN-${dummyNum}`,
                    trxId: `TRX-${dummyNum}`
                });
                logs.push({ target: "Admin WhatsApp", test: "Test 5 Warranty Claim", status: "success", result: resWarranty });
            }
        } catch (e) {
            logs.push({ target: "Admin WhatsApp", test: "Test 5 Warranty Claim", status: "error", error: e.message });
        }

        // 6. Order Processing Notification Test ke Pelanggan
        const mockTrx = {
            id: mockOrder.id,
            userName: mockOrder.userName,
            packageName: mockOrder.packageName,
            imei: mockOrder.imei,
            targetPhone: cleanCust,
            customerPhone: cleanCust,
            userId: "user_test"
        };

        try {
            await waBot.notifyCustomerOnStatusChange(mockTrx, "processing", "Pesanan sedang dikerjakan server teknisi.");
            logs.push({ target: `Customer (${cleanCust})`, test: "Test 6 Processing Status", status: "success" });
        } catch (e) {
            logs.push({ target: `Customer (${cleanCust})`, test: "Test 6 Processing Status", status: "error", error: e.message });
        }

        // 7. Order Success Notification Test ke Pelanggan
        try {
            await waBot.notifyCustomerOnStatusChange({ ...mockTrx, platformFee: 250000 }, "success", "Sinyal telah aktif All Operator. Silakan restart HP Kakak!");
            logs.push({ target: `Customer (${cleanCust})`, test: "Test 7 Success Status", status: "success" });
        } catch (e) {
            logs.push({ target: `Customer (${cleanCust})`, test: "Test 7 Success Status", status: "error", error: e.message });
        }

        res.json({
            status: true,
            success: true,
            message: `Seluruh pengujian pesan WhatsApp Bot telah selesai dikirim ke pelanggan (${cleanCust}) dan seluruh admin.`,
            customerTarget: cleanCust,
            adminTargets: testAdmins,
            logs
        });
    } catch (err) {
        res.status(500).json({ status: false, success: false, message: "Error pengujian WA suite: " + err.message });
    }
});

// 24. GoPay Merchant Gateway Proxy Endpoints (Port 3002)
const GOPAY_GW_URL = process.env.GOPAY_GATEWAY_URL || 'http://127.0.0.1:3002';
const GOPAY_GW_KEY = requiredSecret('GOPAY_GATEWAY_API_KEY');

router.get('/admin/gopay/status', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const response = await axios.get(`${GOPAY_GW_URL}/token-status`, {
            headers: { 'x-api-key': GOPAY_GW_KEY },
            timeout: 5000
        });
        const d = response.data;
        const rawData = d?.data || d || {};
        const sessionInfo = rawData.session_info || {};

        const outletName = rawData.outlet_name || sessionInfo.outlet_name || null;
        const phoneNumber = rawData.phone_number || sessionInfo.phone_number || rawData.gopayPhone || null;
        const merchantId = rawData.merchant_id || sessionInfo.merchant_id || null;

        res.json({
            status: Boolean(d?.success),
            success: Boolean(d?.success),
            data: {
                ...rawData,
                outlet_name: outletName,
                phone_number: phoneNumber,
                merchant_id: merchantId
            }
        });
    } catch (err) {
        res.json({
            status: true,
            success: false,
            data: {
                token_status: 'invalid',
                connected: false,
                message: "GoPay Gateway Port 3002 tidak merespon. Pastikan service aktif."
            }
        });
    }
});

router.post(['/admin/gopay/send-otp', '/admin/gopay/request-otp'], isAuthenticated, isAdmin, async (req, res) => {
    const phone = req.body?.phone || req.body?.phone_number;
    if (!phone) {
        return res.status(400).json({ status: false, success: false, message: "Nomor HP GoBiz/GoFood wajib diisi." });
    }
    try {
        let response;
        try {
            response = await axios.post(`${GOPAY_GW_URL}/api/otp/request`, { phone }, {
                headers: { 'x-api-key': GOPAY_GW_KEY, 'Content-Type': 'application/json' },
                timeout: 30000
            });
        } catch (postErr) {
            if (postErr.response?.status === 404) {
                response = await axios.post(`${GOPAY_GW_URL}/send-otp`, { phone }, {
                    headers: { 'x-api-key': GOPAY_GW_KEY, 'Content-Type': 'application/json' },
                    timeout: 30000
                });
            } else {
                throw postErr;
            }
        }
        const d = response.data;
        res.json({
            status: Boolean(d?.success || d?.status),
            success: Boolean(d?.success || d?.status),
            message: d?.message || "Kode OTP berhasil dikirim via SMS."
        });
    } catch (err) {
        console.warn("[GOPAY_PROXY_ERROR] Send OTP failed:", err.message);
        const errorMsg = err.response?.data?.message || (err.code === 'ECONNREFUSED' || err.message.includes('timeout')
            ? "GoPay Gateway Port 3002 tidak merespon. Pastikan service aktif."
            : `Gagal mengirim OTP: ${err.message}`);
        res.status(200).json({
            status: false,
            success: false,
            message: errorMsg
        });
    }
});

router.post('/admin/gopay/verify-otp', isAuthenticated, isAdmin, async (req, res) => {
    const otp = req.body?.otp || req.body?.code;
    if (!otp) {
        return res.status(400).json({ status: false, success: false, message: "Kode OTP 4 digit wajib diisi." });
    }
    try {
        let response;
        try {
            response = await axios.post(`${GOPAY_GW_URL}/api/otp/verify`, { otp }, {
                headers: { 'x-api-key': GOPAY_GW_KEY, 'Content-Type': 'application/json' },
                timeout: 30000
            });
        } catch (postErr) {
            if (postErr.response?.status === 404) {
                response = await axios.post(`${GOPAY_GW_URL}/verify-otp`, { otp }, {
                    headers: { 'x-api-key': GOPAY_GW_KEY, 'Content-Type': 'application/json' },
                    timeout: 30000
                });
            } else {
                throw postErr;
            }
        }
        const d = response.data;
        res.json({
            status: Boolean(d?.success || d?.status),
            success: Boolean(d?.success || d?.status),
            message: d?.message || "Verifikasi OTP GoPay berhasil!",
            data: d?.data
        });
    } catch (err) {
        console.warn("[GOPAY_PROXY_ERROR] Verify OTP failed:", err.message);
        const errorMsg = err.response?.data?.message || (err.code === 'ECONNREFUSED' || err.message.includes('timeout')
            ? "GoPay Gateway Port 3002 tidak merespon. Pastikan service aktif."
            : `Gagal verifikasi OTP: ${err.message}`);
        res.status(200).json({
            status: false,
            success: false,
            message: errorMsg
        });
    }
});

router.post(['/admin/gopay/cancel-otp', '/admin/gopay/cancel'], isAuthenticated, isAdmin, async (req, res) => {
    try {
        const response = await axios.post(`${GOPAY_GW_URL}/api/otp/cancel`, {}, {
            headers: { 'x-api-key': GOPAY_GW_KEY },
            timeout: 8000
        });
        res.json({ status: true, success: true, message: response.data?.message || "Permintaan OTP dibatalkan." });
    } catch (err) {
        res.json({ status: true, success: true, message: "Permintaan OTP dibatalkan." });
    }
});

router.post('/admin/gopay/logout', isAuthenticated, isAdmin, async (req, res) => {
    try {
        await axios.post(`${GOPAY_GW_URL}/api/otp/logout`, {}, {
            headers: { 'x-api-key': GOPAY_GW_KEY },
            timeout: 4000
        }).catch(() => {});
    } catch (err) {}

    // Direct deletion of session files across possible paths
    const sessionCandidates = [
        path.join(__dirname, '../../gopay-gateway/.GOPAY_SESI_JANGAN_DIHAPUS.json'),
        path.join(__dirname, '../gopay-gateway/.GOPAY_SESI_JANGAN_DIHAPUS.json'),
        path.resolve(process.cwd(), 'gopay-gateway/.GOPAY_SESI_JANGAN_DIHAPUS.json'),
        path.resolve(process.cwd(), '../gopay-gateway/.GOPAY_SESI_JANGAN_DIHAPUS.json'),
        path.join(__dirname, '../../gopay-gateway/.gopay_cache.json'),
        path.join(__dirname, '../gopay-gateway/.gopay_cache.json'),
        path.resolve(process.cwd(), 'gopay-gateway/.gopay_cache.json'),
        path.resolve(process.cwd(), '../gopay-gateway/.gopay_cache.json')
    ];

    let removed = false;
    for (const p of sessionCandidates) {
        if (fs.existsSync(p)) {
            try {
                fs.unlinkSync(p);
                removed = true;
                console.log(`[GOPAY_LOGOUT] Removed session file: ${p}`);
            } catch (e) {
                console.error(`[GOPAY_LOGOUT] Failed to remove ${p}:`, e.message);
            }
        }
    }

    res.json({ 
        status: true, 
        success: true, 
        message: "Sesi GoPay Merchant Partner berhasil diputus (Logout)." 
    });
});

// 25. ShopeePay Merchant Gateway Proxy Endpoints (Port 3003)
const SHOPPEPAY_GW_URL = process.env.SHOPPEPAY_GATEWAY_URL || 'http://127.0.0.1:3003';
const SHOPPEPAY_GW_KEY = requiredSecret('SHOPPEPAY_GATEWAY_API_KEY');

router.get('/admin/shoppepay/status', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const response = await axios.get(`${SHOPPEPAY_GW_URL}/token-status`, {
            headers: { 'x-api-key': SHOPPEPAY_GW_KEY },
            timeout: 5000
        });
        res.json({
            status: true,
            success: true,
            data: response.data?.data || response.data || { token_status: 'valid' }
        });
    } catch (e) {
        res.json({
            status: true,
            success: true,
            data: {
                token_status: 'disconnected',
                message: 'ShopeePay gateway service unreachable: ' + e.message
            }
        });
    }
});

router.post('/admin/shoppepay/update-token', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { shoppepayToken, qrisStatic } = req.body;
        if (!shoppepayToken) {
            return res.status(400).json({ status: false, message: 'Token ShopeePay wajib diisi.' });
        }
        const response = await axios.post(`${SHOPPEPAY_GW_URL}/update-token`, {
            token: shoppepayToken
        }, {
            headers: { 'x-api-key': SHOPPEPAY_GW_KEY, 'content-type': 'application/json' },
            timeout: 10000
        });
        if (qrisStatic) {
            await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('shoppepay_qris_static', ?)", [qrisStatic]);
        }
        res.json({ status: true, message: 'Token ShopeePay Merchant berhasil diperbarui!', data: response.data });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal memperbarui token ShopeePay: ' + (e.response?.data?.message || e.message) });
    }
});


// ==============================================================================
// PAYMENT GATEWAY SAAS SUBSCRIPTION MANAGEMENT FOR ADMIN
// ==============================================================================

/**
 * GET /api/admin/gateway-keys
 * Fetch all customer gateway keys, metrics, and user profiles
 */
router.get('/admin/gateway-keys', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const keys = await dbAll(`
            SELECT k.*, u.name, u.email, u.verifiedPhone, u.savedPhones, u.balance, u.role FROM merchant_gateway_keys k LEFT JOIN users u ON k.userId = u.id ORDER BY k.createdAt DESC
        `);

        const now = Date.now();
        const totalKeys = keys.length;
        const activeKeys = keys.filter(k => k.status === 'active' && new Date(k.expiresAt).getTime() > now).length;
        const expiringSoonKeys = keys.filter(k => {
            const diff = new Date(k.expiresAt).getTime() - now;
            const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
            return k.status === 'active' && days >= 0 && days <= 3;
        }).length;
        const expiredKeys = keys.filter(k => k.status === 'expired' || new Date(k.expiresAt).getTime() <= now).length;
        const totalRevenue = totalKeys * 10000;

        // Augment each key with calculated fields for frontend compatibility
        const augmented = keys.map(k => {
            const diff = new Date(k.expiresAt).getTime() - now;
            const daysRemaining = Math.ceil(diff / (1000 * 60 * 60 * 24));
            const isActive = k.status === 'active';
            const apiKeyPrefix = k.apiKey ? k.apiKey.slice(0, 16) : '';
            const phone = k.verifiedPhone || k.gopayPhone || '';
            const username = k.name || (k.email ? k.email.split('@')[0] : 'user');
            const isGopayConnected = Boolean(k.merchantId && k.gopayPhone);

            return {
                ...k,
                username,
                phone,
                apiKeyPrefix,
                isActive,
                isGopayConnected,
                amountPaid: k.pricePerMonth || 10000,
                daysRemaining: daysRemaining < 0 ? 0 : daysRemaining,
                isExpired: new Date(k.expiresAt).getTime() <= now || k.status === 'expired',
                isExpiringSoon: daysRemaining >= 0 && daysRemaining <= 3 && isActive
            };
        });

        res.json({
            status: true,
            data: augmented,
            metrics: {
                totalKeys,
                activeKeys,
                expiringSoonKeys,
                expiredKeys,
                totalRevenue
            }
        });
    } catch (error) {
        console.error('[Admin Gateway Error]', error);
        res.status(500).json({ status: false, message: error.message });
    }
});

/**
 * POST /api/admin/gateway-keys/:id/renew
 * Admin manual extension (+30 days) for customer support / promo
 */
router.post('/admin/gateway-keys/:id/renew', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const keyId = req.params.id;
        const key = await dbGet("SELECT * FROM merchant_gateway_keys WHERE id = ?", [keyId]);
        if (!key) return res.status(404).json({ status: false, message: "Key tidak ditemukan" });

        const now = Date.now();
        const curExp = new Date(key.expiresAt).getTime();
        const base = curExp > now ? curExp : now;
        const days = parseInt(req.body?.days) || 30;
        const newExpiresAt = new Date(base + days * 24 * 60 * 60 * 1000);

        await dbRun("UPDATE merchant_gateway_keys SET expiresAt = ?, status = 'active' WHERE id = ?", [
            newExpiresAt.toISOString(),
            keyId
        ]);

        res.json({
            status: true,
            message: `Masa aktif key '${key.name}' berhasil diperpanjang ${days} hari secara manual oleh admin!`,
            newExpiresAt: newExpiresAt.toISOString()
        });
    } catch (error) {
        res.status(500).json({ status: false, message: error.message });
    }
});

/**
 * POST /api/admin/gateway-keys/:id/toggle
 * Toggle active / suspended
 */
router.post('/admin/gateway-keys/:id/toggle', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const keyId = req.params.id;
        const key = await dbGet("SELECT * FROM merchant_gateway_keys WHERE id = ?", [keyId]);
        if (!key) return res.status(404).json({ status: false, message: "Key tidak ditemukan" });

        const nextStatus = key.status === 'active' ? 'suspended' : 'active';
        await dbRun("UPDATE merchant_gateway_keys SET status = ? WHERE id = ?", [nextStatus, keyId]);

        res.json({
            status: true,
            message: `Status key '${key.name}' diubah menjadi '${nextStatus}'.`,
            statusValue: nextStatus
        });
    } catch (error) {
        res.status(500).json({ status: false, message: error.message });
    }
});

/**
 * POST /api/admin/gateway-keys/:id/remind-wa
 * Admin triggers instant WhatsApp renewal reminder to the user
 */
router.post('/admin/gateway-keys/:id/remind-wa', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const keyId = req.params.id;
        const key = await dbGet(`
            SELECT k.*, u.name, u.email, u.verifiedPhone, u.savedPhones FROM merchant_gateway_keys k LEFT JOIN users u ON k.userId = u.id WHERE k.id = ?
        `, [keyId]);

        if (!key) return res.status(404).json({ status: false, message: "Key tidak ditemukan" });

        const targetPhone = key.phone || key.verifiedPhone;
        if (!targetPhone) {
            return res.status(400).json({ status: false, message: "Pengguna tidak memiliki nomor WhatsApp tersimpan." });
        }

        const now = Date.now();
        const diff = new Date(key.expiresAt).getTime() - now;
        const daysLeft = Math.ceil(diff / (1000 * 60 * 60 * 24));
        const expDateFormatted = new Date(key.expiresAt).toLocaleDateString('id-ID', { dateStyle: 'long' });

        const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
        const reminderMsg = `⚠️ *PENGINGAT MASA AKTIF PAYMENT GATEWAY GOPAY* ⚡\n\n` +
            `Halo Kak *${key.username || key.name}*! 👋\n\n` +
            `Masa aktif API Key Payment Gateway Anda (*${key.name}*) tersisa *${daysLeft > 0 ? daysLeft + ' hari lagi' : 'sudah berakhir'}* (pada ${expDateFormatted}).\n\n` +
            `💰 Biaya perpanjangan: *Rp 10.000 / 30 hari*\n\n` +
            `Segera lakukan perpanjangan di dashboard agar sistem pembayaran QRIS toko / bot Anda tetap online:\n` +
            `👉 https://ry-itsolutionts.web.id/gateway\n\n` +
            `Salam,\n*Tim Ry-ITSolutions*`;

        const sent = await waBot.sendTextMessage(targetPhone, reminderMsg);
        res.json({
            status: true,
            message: `Pesan pengingat WhatsApp berhasil dikirim ke ${targetPhone}!`,
            waResult: sent
        });
    } catch (error) {
        res.status(500).json({ status: false, message: error.message });
    }
});


// ============================================================
// CRUD PAKET DURASI ADD ROAMER
// ============================================================

// 1. POST /api/admin/imei-packages
router.post('/admin/imei-packages', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { duration, price, allowed_speeds, speed_prices } = req.body;
        if (!duration || !duration.trim()) {
            return res.status(400).json({ status: false, message: "Durasi paket wajib diisi." });
        }

        let speedPricesObj = {};
        if (speed_prices && typeof speed_prices === 'object') {
            speedPricesObj = speed_prices;
        } else if (typeof speed_prices === 'string') {
            try { speedPricesObj = JSON.parse(speed_prices); } catch (e) {}
        }
        if (req.body.wholesale_enabled !== undefined) speedPricesObj.wholesale_enabled = Boolean(req.body.wholesale_enabled);
        if (req.body.wholesale_min_qty !== undefined) speedPricesObj.wholesale_min_qty = Number(req.body.wholesale_min_qty) || 2;
        if (req.body.wholesale_prices !== undefined) speedPricesObj.wholesale_prices = typeof req.body.wholesale_prices === 'object' ? req.body.wholesale_prices : {};
        if (req.body.wholesale_promo_note !== undefined) speedPricesObj.wholesale_promo_note = String(req.body.wholesale_promo_note || '').trim();

        let parsedSpeeds = ['fast', 'semi', 'slow'];
        if (Array.isArray(allowed_speeds) && allowed_speeds.length > 0) {
            parsedSpeeds = allowed_speeds;
        } else if (Object.keys(speedPricesObj).length > 0) {
            parsedSpeeds = Object.keys(speedPricesObj).filter(k => Number(speedPricesObj[k]) > 0);
        }

        const validPrices = Object.entries(speedPricesObj)
            .filter(([k, v]) => parsedSpeeds.includes(k) && Number(v) > 0)
            .map(([_, v]) => Number(v));

        let numPrice = Number(price);
        if (validPrices.length > 0) {
            numPrice = Math.min(...validPrices);
        }
        if (isNaN(numPrice) || numPrice <= 0) {
            return res.status(400).json({ status: false, message: "Harga jual paket harus ditentukan untuk minimal 1 opsi kecepatan." });
        }

        const id = `imei_${Date.now()}`;
        const speedsJson = JSON.stringify(parsedSpeeds);
        const speedPricesJson = JSON.stringify(speedPricesObj);
        const { open_hour, close_hour } = req.body;
        const parseHourVal = v => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 && n <= 23 ? n : null; };
        const oh = parseHourVal(open_hour);
        const ch = parseHourVal(close_hour);

        await dbRun(
            "INSERT INTO imei_packages (id, duration, price, isVisible, allowed_speeds, speed_prices, open_hour, close_hour) VALUES (?, ?, ?, 1, ?, ?, ?, ?)",
            [id, duration.trim(), numPrice, speedsJson, speedPricesJson, oh, ch]
        );

        if (req.body.notify_wa || req.body.send_notification) {
            const targetMode = req.body.notify_target === 'all' ? 'all' : 'admin_only';
            const waBot = require('../services/waBot');
const { getOnlineStats, isUserOnline } = require('../utils/presenceManager');
            if (typeof waBot.notifyNewProductBroadcast === 'function') {
                waBot.notifyNewProductBroadcast({
                    product: {
                        type: 'imei',
                        name: `Paket Add Roamer ${duration.trim()}`,
                        duration: duration.trim(),
                        price: numPrice,
                        speeds: parsedSpeeds,
                        description: req.body.description || 'Aktivasi sinyal resmi All Operator bergaransi anti begal sinyal.'
                    },
                    customMessage: req.body.custom_message || '',
                    targetMode
                }).catch(err => console.error('[Auto IMEI Product WA Broadcast Error]', err));
            }

            if (req.body.send_web_notification !== false) {
                const annId = `ann_prod_${Date.now()}`;
                const annMsg = `[PRODUK BARU] Paket Add Roamer ${duration.trim()} kini telah tersedia seharga Rp ${numPrice.toLocaleString('id-ID')}! Cek sekarang di menu Add Roamer.`;
                dbRun("INSERT INTO announcements (id, message, createdAt) VALUES (?, ?, ?)", [annId, annMsg, new Date().toISOString()]).catch(() => {});
                sseBroadcast('announcement', { message: annMsg, bgColor: '#059669' });
            }
        }

        // Web Push Notification to mobile status bar
        if (req.body.notify_push || req.body.send_push_notification) {
            try {
                const { broadcastPushNotification } = require('../services/webPushService');
                broadcastPushNotification({
                    title: `🔥 Layanan Baru: Paket IMEI ${duration.trim()}!`,
                    body: `Telah hadir paket baru seharga Rp ${numPrice.toLocaleString('id-ID')} (${parsedSpeeds.join(', ')}). Buka untuk detail!`,
                    url: '/add-roamer',
                    icon: '/logo.png',
                    tag: `new-imei-${id}`
                }).catch(pErr => console.error('[Auto WebPush Error]', pErr));
            } catch (pEx) {}
        }

        res.json({
            status: true,
            message: `Paket durasi '${duration.trim()}' berhasil ditambahkan!`,
            data: { id, duration: duration.trim(), price: numPrice, isVisible: 1, allowed_speeds: parsedSpeeds }
        });
    } catch (e) {
        console.error("Error adding imei package:", e);
        res.status(500).json({ status: false, message: e.message || "Gagal menambahkan paket IMEI." });
    }
});

// 2. PUT /api/admin/imei-packages/:id
router.put('/admin/imei-packages/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { duration, price, isVisible, allowed_speeds, speed_prices, send_wa } = req.body;

        const existing = await dbGet("SELECT * FROM imei_packages WHERE id = ?", [id]);
        if (!existing) {
            return res.status(404).json({ status: false, message: "Paket durasi tidak ditemukan." });
        }

        const updatedDuration = duration !== undefined ? duration.trim() : existing.duration;
        const updatedVisible = isVisible !== undefined ? (isVisible === 1 || isVisible === true ? 1 : 0) : existing.isVisible;

        let speedPricesObj = {};
        if (speed_prices !== undefined) {
            if (typeof speed_prices === 'object' && speed_prices !== null) {
                speedPricesObj = speed_prices;
            } else if (typeof speed_prices === 'string') {
                try { speedPricesObj = JSON.parse(speed_prices); } catch (e) {}
            }
        } else if (existing.speed_prices) {
            try { speedPricesObj = JSON.parse(existing.speed_prices); } catch (e) {}
        }
        if (req.body.wholesale_enabled !== undefined) speedPricesObj.wholesale_enabled = Boolean(req.body.wholesale_enabled);
        if (req.body.wholesale_min_qty !== undefined) speedPricesObj.wholesale_min_qty = Number(req.body.wholesale_min_qty) || 2;
        if (req.body.wholesale_prices !== undefined) speedPricesObj.wholesale_prices = typeof req.body.wholesale_prices === 'object' ? req.body.wholesale_prices : {};
        if (req.body.wholesale_promo_note !== undefined) speedPricesObj.wholesale_promo_note = String(req.body.wholesale_promo_note || '').trim();

        let parsedSpeeds = ['fast', 'semi', 'slow'];
        if (Array.isArray(allowed_speeds) && allowed_speeds.length > 0) {
            parsedSpeeds = allowed_speeds;
        } else if (existing.allowed_speeds) {
            try { parsedSpeeds = JSON.parse(existing.allowed_speeds); } catch (e) {}
        }

        const validPrices = Object.entries(speedPricesObj)
            .filter(([k, v]) => parsedSpeeds.includes(k) && Number(v) > 0)
            .map(([_, v]) => Number(v));

        let updatedPrice = price !== undefined && Number(price) > 0 ? Number(price) : existing.price;
        if (validPrices.length > 0) {
            updatedPrice = Math.min(...validPrices);
        }

        const speedsJson = JSON.stringify(parsedSpeeds);
        const speedPricesJson = JSON.stringify(speedPricesObj);

        // ponytail: jam buka/tutup per-paket (WIB). NULL keduanya = buka 24 jam.
        let updatedOpen = existing.open_hour === undefined || existing.open_hour === null ? null : Number(existing.open_hour);
        let updatedClose = existing.close_hour === undefined || existing.close_hour === null ? null : Number(existing.close_hour);
        if (req.body.open_hour !== undefined) {
            const n = parseInt(req.body.open_hour, 10);
            updatedOpen = Number.isFinite(n) && n >= 0 && n <= 23 ? n : null;
        }
        if (req.body.close_hour !== undefined) {
            const n = parseInt(req.body.close_hour, 10);
            updatedClose = Number.isFinite(n) && n >= 0 && n <= 23 ? n : null;
        }

        await dbRun(
            "UPDATE imei_packages SET duration = ?, price = ?, isVisible = ?, allowed_speeds = ?, speed_prices = ?, open_hour = ?, close_hour = ? WHERE id = ?",
            [updatedDuration, updatedPrice, updatedVisible, speedsJson, speedPricesJson, updatedOpen, updatedClose, id]
        );

        // 1. Audit Log in Website Database (user_activity_logs)
        try {
            const { logUserActivity } = require('../utils/activityLogger');
            await logUserActivity({
                userId: req.user?.id || req.session?.userId || 1,
                userName: req.user?.name || 'Admin',
                userEmail: req.user?.email || 'admin@ry-itsolutions.web.id',
                action: 'EDIT_IMEI_PACKAGE',
                description: `Pembaruan paket IMEI '${updatedDuration}' (Harga: Rp ${updatedPrice.toLocaleString('id-ID')})`,
                path: req.originalUrl,
                req
            });
        } catch (logErr) {
            console.error('[Admin Log Activity Error]', logErr);
        }

        // 2. In-App Website Notification & Announcement Banner
        try {
            const annId = `ann_pkg_upd_${Date.now()}`;
            const annMsg = `[UPDATE PAKET IMEI] Paket ${updatedDuration} telah diperbarui dengan harga mulai Rp ${updatedPrice.toLocaleString('id-ID')}! Cek di menu Add Roamer.`;
            await dbRun("INSERT OR REPLACE INTO announcements (id, message, createdAt, bgColor, is_active) VALUES (?, ?, ?, ?, 1)",
                [annId, annMsg, new Date().toISOString(), '#2563eb']
            );
            sseBroadcast('announcement', { message: annMsg, bgColor: '#2563eb' });
        } catch (annErr) {
            console.error('[Announcement Broadcast Error]', annErr);
        }

        // 3. Web Push Notification to Mobile Status Bar
        try {
            const { broadcastPushNotification } = require('../services/webPushService');
            broadcastPushNotification({
                title: `Update Paket IMEI: ${updatedDuration}`,
                body: `Harga & paket ${updatedDuration} baru saja diperbarui mulai Rp ${updatedPrice.toLocaleString('id-ID')}. Cek detail sekarang!`,
                url: '/add-roamer',
                icon: '/logo.png',
                tag: `update-imei-${id}`
            }).catch(pErr => console.error('[Auto WebPush Error]', pErr));
        } catch (pushErr) {
            console.error('[WebPush Error]', pushErr);
        }

        // 4. WhatsApp broadcast with banner image to all verified users (opt-in)
        if (send_wa === true || send_wa === 1 || send_wa === 'true') {
            try {
                const { notifyPriceChangeBroadcast } = require('../services/waBot');
                const allPackages = await dbAll("SELECT duration, price, allowed_speeds, speed_prices FROM imei_packages WHERE isVisible = 1 ORDER BY id");
                notifyPriceChangeBroadcast({
                    packages: allPackages,
                    updatedPackage: { duration: updatedDuration, price: updatedPrice },
                    targetMode: 'all',
                    onlyPhones: req.body.test_phone ? [req.body.test_phone] : undefined
                }).catch(waErr => console.error('[WABot PriceUpdate Broadcast Error]', waErr.message));
            } catch (waErr) {
                console.error('[WABot PriceUpdate Init Error]', waErr.message);
            }
        }

        res.json({
            status: true,
            message: `Paket '${updatedDuration}' berhasil diperbarui! Notifikasi pembaruan dan log website telah dikirimkan.`,
            data: { id, duration: updatedDuration, price: updatedPrice, isVisible: updatedVisible, allowed_speeds: parsedSpeeds }
        });
    } catch (e) {
        console.error("Error updating imei package:", e);
        res.status(500).json({ status: false, message: e.message || "Gagal memperbarui paket IMEI." });
    }
});

// 3. PUT /api/admin/imei-packages/:id/toggle
router.put('/admin/imei-packages/:id/toggle', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { isVisible } = req.body;
        const target = (isVisible === 1 || isVisible === true) ? 1 : 0;
        await dbRun("UPDATE imei_packages SET isVisible = ? WHERE id = ?", [target, id]);
        res.json({
            status: true,
            message: `Status paket berhasil diubah menjadi ${target === 1 ? 'Aktif' : 'Hidden'}.`
        });
    } catch (e) {
        console.error("Error toggling imei package:", e);
        res.status(500).json({ status: false, message: e.message || "Gagal mengubah status paket." });
    }
});

// 4. DELETE /api/admin/imei-packages/:id
router.delete('/admin/imei-packages/:id', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        await dbRun("DELETE FROM imei_packages WHERE id = ?", [id]);
        res.json({
            status: true,
            message: "Paket durasi berhasil dihapus!"
        });
    } catch (e) {
        console.error("Error deleting imei package:", e);
        res.status(500).json({ status: false, message: e.message || "Gagal menghapus paket IMEI." });
    }
});

// ======================================================================
// WHATSAPP LIVE CHAT ADMIN APIS
// ======================================================================

function normalizePhone(p) {
    if (!p) return '';
    let digits = String(p).replace(/\D/g, '');
    if (digits.startsWith('08')) {
        digits = '628' + digits.slice(2);
    } else if (digits.startsWith('8') && digits.length >= 10 && !digits.startsWith('628')) {
        digits = '628' + digits.slice(1);
    }
    return digits;
}

// GET /api/admin/whatsapp/conversations
router.get('/admin/whatsapp/conversations', isAuthenticated, isAdmin, async (req, res) => {
    try {

        const rows = await dbAll(`
            SELECT h1.*,
                   (SELECT COUNT(*) FROM wa_chat_history h2 WHERE h2.remoteJid = h1.remoteJid AND h2.isRead = 0 AND h2.fromMe = 0) as unreadCount
            FROM wa_chat_history h1
            INNER JOIN (
                SELECT remoteJid, MAX(timestamp) as maxTs
                FROM wa_chat_history
                GROUP BY remoteJid
            ) latest ON h1.remoteJid = latest.remoteJid AND h1.timestamp = latest.maxTs
            ORDER BY h1.timestamp DESC
        `).catch(() => []);

        // 1. Fetch saved phonebook contacts from wa_contacts table if available
        const contacts = await dbAll("SELECT phone, jid, name, notify FROM wa_contacts").catch(() => []);
        const users = await dbAll("SELECT name, verifiedPhone FROM users WHERE verifiedPhone IS NOT NULL AND verifiedPhone != ''").catch(() => []);
        const transactions = await dbAll("SELECT userName, targetPhone FROM transactions WHERE targetPhone IS NOT NULL AND targetPhone != '' GROUP BY targetPhone").catch(() => []);

        const nameMap = {};
        for (const c of contacts) {
            const title = c.name || c.notify;
            if (title) {
                const norm = normalizePhone(c.phone || c.jid);
                const raw = (c.phone || c.jid || '').replace(/\D/g, '');
                if (norm) nameMap[norm] = title;
                if (raw) nameMap[raw] = title;
            }
        }
        for (const t of transactions) {
            if (t.targetPhone && t.userName) {
                const norm = normalizePhone(t.targetPhone);
                const raw = t.targetPhone.replace(/\D/g, '');
                if (norm) nameMap[norm] = t.userName;
                if (raw) nameMap[raw] = t.userName;
            }
        }
        for (const u of users) {
            if (u.verifiedPhone && u.name) {
                const norm = normalizePhone(u.verifiedPhone);
                const raw = u.verifiedPhone.replace(/\D/g, '');
                if (norm) nameMap[norm] = u.name;
                if (raw) nameMap[raw] = u.name;
            }
        }

        const adminPhones = await waBot.getAdminPhoneNumbers().catch(() => []);
        const cleanAdminPhones = (adminPhones || []).map(p => normalizePhone(p)).filter(Boolean);

        const enriched = (rows || []).map(r => {
            const rawNum = r.senderPhone || (r.remoteJid ? r.remoteJid.replace('@s.whatsapp.net', '').replace(/\D/g, '') : '');
            const cleanPhone = normalizePhone(rawNum);
            const knownName = nameMap[cleanPhone] || nameMap[rawNum];
            const isPushNamePhone = !r.pushName || r.pushName === rawNum || r.pushName === cleanPhone || r.pushName.replace(/\D/g, '') === cleanPhone;
            
            let displayTitle = knownName || (!isPushNamePhone ? r.pushName : null);
            if (!displayTitle) {
                if (cleanAdminPhones.includes(cleanPhone)) {
                    displayTitle = "WhatsApp Admin (Bot)";
                } else if (rawNum) {
                    displayTitle = `+${rawNum}`;
                } else {
                    displayTitle = "Obrolan Pelanggan";
                }
            }

            return {
                ...r,
                pushName: displayTitle
            };
        });

        res.json({ status: true, data: enriched });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// GET /api/admin/whatsapp/messages/:jid
router.get('/admin/whatsapp/messages/:jid', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const rawJid = decodeURIComponent(req.params.jid || '');
        const cleanNumber = rawJid.replace('@s.whatsapp.net', '').replace(/\D/g, '');
        const fullJid = cleanNumber ? `${cleanNumber}@s.whatsapp.net` : rawJid;

        const messages = await dbAll(`
            SELECT * FROM wa_chat_history
            WHERE remoteJid = ? OR senderPhone = ?
            ORDER BY timestamp ASC
            LIMIT 200
        `, [fullJid, cleanNumber]).catch(() => []);

        // Mark as read
        await dbRun(`
            UPDATE wa_chat_history SET isRead = 1
            WHERE (remoteJid = ? OR senderPhone = ?) AND fromMe = 0
        `, [fullJid, cleanNumber]).catch(() => {});

        res.json({ status: true, data: messages, jid: fullJid, phone: cleanNumber });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// POST /api/admin/whatsapp/send
router.post('/admin/whatsapp/send', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { targetPhone, jid, message } = req.body;
        const phone = targetPhone || (jid ? jid.replace('@s.whatsapp.net', '').replace(/\D/g, '') : '');

        if (!phone || !message || !message.trim()) {
            return res.status(400).json({ status: false, message: "Nomor tujuan dan isi pesan wajib diisi." });
        }

        const waBot = require('../services/waBot');
        const result = await waBot.sendTextMessage(phone, message.trim());

        if (result && result.status) {
            res.json({ status: true, message: result.message || "Pesan WhatsApp berhasil dikirim!" });
        } else {
            res.status(400).json({ status: false, message: result?.message || "Gagal mengirim pesan WhatsApp." });
        }
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

// POST /api/admin/whatsapp/read
router.post('/admin/whatsapp/read', isAuthenticated, isAdmin, async (req, res) => {
    try {
        const { jid, phone } = req.body;
        const cleanNumber = (phone || jid || '').replace('@s.whatsapp.net', '').replace(/\D/g, '');
        const fullJid = cleanNumber ? `${cleanNumber}@s.whatsapp.net` : jid;

        await dbRun(`
            UPDATE wa_chat_history SET isRead = 1
            WHERE (remoteJid = ? OR senderPhone = ?) AND fromMe = 0
        `, [fullJid, cleanNumber]).catch(() => {});

        res.json({ status: true, message: "Pesan telah ditandai dibaca." });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
});

module.exports = router;

