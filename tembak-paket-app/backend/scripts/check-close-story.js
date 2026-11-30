// Cek cepat: (1) anti-dobel story close, (2) render preview desain CLOSED.
// Jalankan: node scripts/check-close-story.js [outPng]
const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { riveraStoryKey, generateRiveraUpdateGraphic } = require('../services/igDirectService');

// Kalimat grup Rivera vs caption Story WA Rivera untuk kejadian yang sama.
const fromGroup = { type: 'FULL_CLOSE', services: [
    { name: '3B SF FAST', status: 'CLOSED' },
    { name: '1B FAST', status: 'CLOSED' }
] };
const fromWaStory = { type: 'FULL_CLOSE', services: [
    { name: '3B SF FAST', status: 'CLOSED', desc: 'Ditutup' }
] };
assert.strictEqual(riveraStoryKey(fromGroup), riveraStoryKey(fromWaStory), 'anti-dobel gagal: dua sumber dianggap beda');
assert.notStrictEqual(
    riveraStoryKey(fromGroup),
    riveraStoryKey({ type: 'PARTIAL_CLOSE', services: fromGroup.services }),
    'anti-dobel terlalu luas: partial close ikut terblokir'
);

(async () => {
    const out = process.argv[2] || path.join(os.tmpdir(), 'story-close-preview.png');
    const buf = await generateRiveraUpdateGraphic(fromGroup);
    fs.writeFileSync(out, buf);
    console.log(`OK anti-dobel; preview: ${out} (${buf.length} bytes)`);
    process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
