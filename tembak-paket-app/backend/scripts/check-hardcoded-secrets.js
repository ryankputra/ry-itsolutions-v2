#!/usr/bin/env node
/**
 * Guard regresi: gagal bila ada kredensial literal di file yang di-track git.
 * Tidak butuh dependency. Nilai rahasia tidak pernah dicetak, hanya lokasinya.
 *
 * Pakai: node backend/scripts/check-hardcoded-secrets.js
 * Exit 0 = bersih, 1 = ada temuan.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ALLOWLIST = new Set([
    'backend/.env.example',
    'backend/scripts/check-hardcoded-secrets.js',
]);

const RULES = [
    {
        name: 'token bot Telegram',
        re: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/,
        hint: 'pindahkan ke env (mis. TELEGRAM_TOKEN_<NAMA>)',
    },
    {
        name: 'password literal di sshpass',
        re: /sshpass\s+-p\s*(['"])[^'"$\s][^'"]*\1/,
        hint: 'pakai STB_SSH_KEY atau variabel env',
    },
    {
        name: 'passkey/dev passkey literal',
        re: /(dev_mode_passkey|DEV_MODE_PASSKEY)['"]?\s*[:=,]\s*['"][^'"]{8,}['"]/i,
        hint: 'wajib dari env DEV_MODE_PASSKEY',
    },
];

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8',
}).trim();

// Tanpa argumen: semua file tracked. Dengan argumen: file/path tertentu (mis. dari pre-commit).
const explicit = process.argv.slice(2);
const files = (explicit.length
    ? explicit
    : execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' }).split('\0')
)
    .filter(Boolean)
    .filter((f) => explicit.length || /\.(js|cjs|mjs|ts|tsx|py|sh|json|yml|yaml|env|md)$/.test(f) || f.endsWith('.env.example'))
    .filter((f) => !f.includes('node_modules/') && !ALLOWLIST.has(f));

const findings = [];
for (const rel of files) {
    let text;
    try {
        text = fs.readFileSync(path.isAbsolute(rel) ? rel : path.join(repoRoot, rel), 'utf8');
    } catch {
        continue;
    }
    if (text.length > 2 * 1024 * 1024) continue;
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
        for (const rule of RULES) {
            if (rule.re.test(line)) findings.push({ rel, line: i + 1, rule: rule.name, hint: rule.hint });
        }
    });
}

if (findings.length) {
    console.error(`[GAGAL] ${findings.length} kredensial literal ditemukan:`);
    for (const f of findings) console.error(`  ${f.rel}:${f.line}  -> ${f.rule} (${f.hint})`);
    process.exit(1);
}

console.log(`[OK] ${files.length} file di-track diperiksa, tidak ada kredensial literal.`);
