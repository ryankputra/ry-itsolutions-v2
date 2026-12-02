const express = require('express');
const ceirgoClient = require('./ceirgoClient');
const ceirMaintenanceService = require('./services/ceirMaintenanceService');

const ceirgoRoutes = express.Router();

let dbGet, dbAll, dbRun, isAuthenticated, isAdmin;

function setDependencies(deps) {
    ({ dbGet, dbAll, dbRun, isAuthenticated, isAdmin } = deps);
    if (dbGet || dbRun || dbAll) {
        ceirMaintenanceService.setDatabase({ dbGet, dbRun, dbAll });
    }
}

function readModalPrice(detail, svc) {
    const candidates = [
        detail?.data?.rule?.unit_price,
        detail?.data?.rule?.unitPrice,
        detail?.data?.price,
        detail?.data?.unit_price,
        detail?.data?.modalPrice,
        detail?.rule?.unit_price,
        detail?.rule?.unitPrice,
        detail?.price,
        detail?.unit_price,
        detail?.modalPrice,
        svc?.rule?.unit_price,
        svc?.rule?.unitPrice,
        svc?.unit_price,
        svc?.unitPrice,
        svc?.price,
        svc?.modalPrice,
    ];
    return candidates.map(v => Number(v)).find(n => Number.isFinite(n) && n > 0) || 0;
}

// Harga jual yang diatur admin (settings: ceirgo_price_<code>).
// Dipakai agar data publik tidak perlu membawa harga modal dari supplier.
async function loadSellPrices() {
    if (!dbAll) return {};
    const rows = await dbAll("SELECT key, value FROM settings WHERE key LIKE 'ceirgo_price_%'");
    return (rows || []).reduce((acc, row) => {
        const normalizedKey = String(row.key)
            .replace(/^ceirgo_price_ceirgo_price_/, 'ceirgo_price_')
            .replace('ceirgo_price_', '');
        acc[normalizedKey] = parseInt(row.value) || 0;
        return acc;
    }, {});
}

// Bentuk data yang boleh keluar ke publik. Objek mentah CeirGO memuat
// service_type (kode supplier), input/result schema internal, dan rule.unit_price
// (harga modal) — jangan pernah dikirim ke tanpa login.
function toPublicService(svc, customNames, sellPrices) {
    const code = svc.code;
    const name = customNames[code] || svc.customName || svc.name || code;
    return {
        id: svc.id,
        code,
        name,
        customName: name,
        description: svc.description || '',
        is_active: svc.is_active !== false,
        open_time: svc.open_time ?? null,
        close_time: svc.close_time ?? null,
        price: Number(sellPrices[code]) || 0
    };
}

function normalizeServices(payload) {
    return payload?.data?.page?.items || payload?.data?.items || payload?.data || [];
}

const DEFAULT_FALLBACK_SERVICES = [
    { code: 'cek_history_imei', name: 'Cek Riwayat Database CEIR', modalPrice: 5100 },
    { code: 'cek_imei_beacukai', name: 'Cek IMEI Bea Cukai', modalPrice: 1500 },
    { code: 'cek_validity', name: 'Cek Masa Aktif Sinyal', modalPrice: 1000 },
    { code: 'cek_icloud', name: 'Cek iCloud & FMI (Clean / Lost)', modalPrice: 1500 },
    { code: 'cek_simlock', name: 'Cek Carrier Simlock (Operator Asal)', modalPrice: 2000 },
    { code: 'cek_digi', name: 'Cek DIGI', modalPrice: 1000 },
    { code: 'cek_sf', name: 'Cek Smartfren', modalPrice: 1000 },
    { code: 'cek_imei', name: 'Cek Status IMEI', modalPrice: 2000 },
    { code: 'create_barcode', name: 'Generator Barcode Universal', modalPrice: 3000 },
    { code: 'create_barcode_samsung', name: 'Generator Barcode Samsung', modalPrice: 3000 },
    { code: 'create_barcode_redmi', name: 'Generator Barcode Redmi / Xiaomi', modalPrice: 3000 },
    { code: 'create_barcode_ios26', name: 'Generator Barcode iOS (iPhone)', modalPrice: 3500 }
];

function initCeirgoRoutes() {
    // Public list for user pages (filtered client-side by display settings)
    ceirgoRoutes.get('/ceirgo-services', async (req, res) => {
        try {
            let customNames = {};
            if (dbGet) {
                try {
                    const cnRow = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_custom_names'");
                    if (cnRow?.value) customNames = JSON.parse(cnRow.value);
                } catch (e) {}
            }

            const [ceirgoRes, budget, sellPrices] = await Promise.all([
                ceirgoClient.getServices({ limit: 50 }),
                ceirMaintenanceService.getPublicServiceBudget().catch(() => null),
                loadSellPrices().catch(() => ({}))
            ]);
            const rawServices = !ceirgoRes.status ? DEFAULT_FALLBACK_SERVICES : normalizeServices(ceirgoRes);
            const finalRaw = Array.isArray(rawServices) && rawServices.length > 0 ? rawServices : DEFAULT_FALLBACK_SERVICES;

            const mapped = finalRaw.map(svc => ({
                ...svc,
                name: customNames[svc.code] || svc.customName || svc.name,
                customName: customNames[svc.code] || svc.customName || svc.name
            }));

            // Filter by admin CeirGO budget: hanya layanan dengan harga modal asli <= saldo yang tampil
            const services = budget && !budget.allowAll
                ? mapped.filter(svc => {
                    const modal = readModalPrice(null, svc);
                    return !modal || modal <= budget.balance;
                })
                : mapped;

            const maintenance = {
                isMaintenance: Boolean(budget?.isMaintenance) || services.length === 0,
                mode: budget?.mode || 'auto',
                reason: budget?.publicReason || 'Layanan beroperasi normal.',
                publicReason: budget?.publicReason || 'Layanan beroperasi normal.'
            };

            const publicServices = services.map(svc => toPublicService(svc, customNames, sellPrices));

            res.json({
                status: true,
                data: publicServices,
                services: publicServices,
                customNames,
                fallback: !ceirgoRes.status,
                maintenance,
                isMaintenance: maintenance.isMaintenance
            });
        } catch (error) {
            console.warn("[API Warning] CeirGO live server offline/timed out. Using fallback diagnostic catalog:", error.message);
            let customNames = {};
            if (dbGet) {
                try {
                    const cnRow = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_custom_names'");
                    if (cnRow?.value) customNames = JSON.parse(cnRow.value);
                } catch (e) {}
            }
            const fallbackSellPrices = await loadSellPrices().catch(() => ({}));
            const fallbackSvcs = DEFAULT_FALLBACK_SERVICES.map(svc =>
                toPublicService(svc, customNames, fallbackSellPrices)
            );
            const maintStatus = await ceirMaintenanceService.getCeirSystemStatus(false).catch(() => ({
                isMaintenance: false,
                mode: 'auto',
                reason: 'Layanan beroperasi normal.',
                publicReason: 'Layanan beroperasi normal.'
            }));
            res.json({
                status: true,
                data: fallbackSvcs,
                services: fallbackSvcs,
                customNames,
                fallback: true,
                maintenance: maintStatus,
                isMaintenance: maintStatus.isMaintenance
            });
        }
    });

    // Public endpoint for custom names
    ceirgoRoutes.get('/ceirgo-custom-names', async (req, res) => {
        try {
            let customNames = {};
            if (dbGet) {
                const row = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_custom_names'");
                if (row && row.value) {
                    try { customNames = JSON.parse(row.value); } catch (e) {}
                }
            }
            res.json({ status: true, data: customNames, customNames });
        } catch (e) {
            res.status(500).json({ status: false, message: e.message });
        }
    });

    // Return admin-set prices from DB (not modal prices from API)
    ceirgoRoutes.get('/ceirgo-pricing', async (req, res) => {
        try {
            const rows = await dbAll("SELECT key, value FROM settings WHERE key LIKE 'ceirgo_price_%'");
            const pricing = rows.reduce((acc, row) => {
                const normalizedKey = row.key.replace(/^ceirgo_price_ceirgo_price_/, 'ceirgo_price_').replace('ceirgo_price_', '');
                acc[normalizedKey] = parseInt(row.value) || 0;
                return acc;
            }, {});
            res.json({ status: true, data: pricing, pricing });
        } catch (error) {
            console.error("[API] Error fetching CeirGO pricing:", error.message);
            res.status(500).json({ status: false, message: 'Gagal mengambil harga layanan CeirGO.' });
        }
    });

    // Admin endpoint with full service details (input_schema, result_schema, unit_price, min_items, max_items)
    ceirgoRoutes.get('/admin/ceirgo-services', isAuthenticated, isAdmin, async (req, res) => {
        try {
            const ceirgoRes = await ceirgoClient.getServices({ limit: 50 });
            if (!ceirgoRes.status) {
                return res.json({ status: true, data: DEFAULT_FALLBACK_SERVICES, fallback: true });
            }

            const services = normalizeServices(ceirgoRes);
            if (!Array.isArray(services) || services.length === 0) {
                let customNames = {};
                try {
                    const cnRow = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_custom_names'");
                    if (cnRow?.value) customNames = JSON.parse(cnRow.value);
                } catch (cnErr) {}
                const svcsWithCustom = DEFAULT_FALLBACK_SERVICES.map(s => ({ ...s, customName: customNames[s.code] || s.name }));
                return res.json({ status: true, data: svcsWithCustom, services: svcsWithCustom, customNames, fallback: true });
            }

            let customNames = {};
            try {
                const cnRow = await dbGet("SELECT value FROM settings WHERE key = 'ceirgo_custom_names'");
                if (cnRow?.value) customNames = JSON.parse(cnRow.value);
            } catch (cnErr) {}

            const detailedServices = await Promise.all(
                services.map(async (svc) => {
                    if (!svc?.code) return null;
                    try {
                        const detailRes = await ceirgoClient.getServiceDetail(svc.code);
                        let detail = detailRes.status ? detailRes.data : null;
                        const modalPrice = readModalPrice(detail, svc);

                        return {
                            code: svc.code,
                            name: svc.name,
                            customName: customNames[svc.code] || svc.name,
                            description: svc.description || detail?.description || '',
                            modalPrice,
                            unit_price: modalPrice,
                            input_schema: detail?.input_schema || svc.input_schema || null,
                            result_schema: detail?.result_schema || svc.result_schema || null,
                            min_items: detail?.min_items || svc.min_items || 1,
                            max_items: detail?.max_items || svc.max_items || 1
                        };
                    } catch (e) {
                        return {
                            code: svc.code,
                            name: svc.name,
                            customName: customNames[svc.code] || svc.name,
                            modalPrice: readModalPrice(null, svc),
                            unit_price: readModalPrice(null, svc)
                        };
                    }
                })
            );

            const filteredServices = detailedServices.filter(Boolean);
            res.json({ status: true, data: filteredServices, services: filteredServices, customNames });
        } catch (error) {
            console.warn("[API Warning] CeirGO admin server offline/timed out. Serving fallback catalog:", error.message);
            res.json({ status: true, data: DEFAULT_FALLBACK_SERVICES, fallback: true });
        }
    });

    // Public endpoint for CEIR system maintenance status (sanitized professional message, NO balance figures)
    ceirgoRoutes.get(['/ceir-system-status', '/ceir-maintenance-status', '/ceir/status'], async (req, res) => {
        try {
            const status = await ceirMaintenanceService.getCeirSystemStatus(false);
            res.json({
                status: true,
                success: true,
                data: status,
                ...status
            });
        } catch (e) {
            res.status(500).json({
                status: false,
                success: false,
                message: e.message || 'Gagal memeriksa status maintenance CEIR.'
            });
        }
    });

    // Admin endpoint to get & update CEIR maintenance mode (includes nominal balance and adminReason)
    ceirgoRoutes.get('/admin/ceir-maintenance-mode', isAuthenticated, isAdmin, async (req, res) => {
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

    ceirgoRoutes.post('/admin/ceir-maintenance-mode', isAuthenticated, isAdmin, async (req, res) => {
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
}

module.exports = { ceirgoRoutes, setDependencies, initCeirgoRoutes };
