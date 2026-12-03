#!/usr/bin/env node
/* test-w134.mjs — kiểm W134 (tắt đường doc_id) trên CHÍNH file phát hành.
 * Nguyên tắc: CHẠY hàm thật, không chỉ tìm chuỗi.
 */
import fs from 'node:fs';

const F = process.argv[2] || 'release/botfake-ext-w133/scripts/pancake-send-lite.user.js';
const src = fs.readFileSync(F, 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

console.log('\n[W134] trên ' + F + '\n');

/* ── 1. Cờ tồn tại và = false ─────────────────────────────────────────── */
const mFlag = src.match(/const DOCID_PRELOAD_ENABLED = (true|false);/);
ok(!!mFlag, 'có cờ DOCID_PRELOAD_ENABLED');
ok(mFlag && mFlag[1] === 'false', 'cờ đang TẮT (= false) — phương án C');

/* ── 2. CHẠY hàm thật: tắt cờ ⇒ KHÔNG gửi message nào sang extension ── */
/* Bóc nguyên văn thân tryPreloadDocIdsViaExt, cắt tại nhánh tắt, rồi chạy với adapter GIẢ
 * đếm số lần bị gọi. Nếu cờ tắt mà adapter vẫn bị gọi ⇒ test ĐỎ. */
const iFn = src.indexOf('function tryPreloadDocIdsViaExt(pid) {');
ok(iFn > 0, 'tìm được tryPreloadDocIdsViaExt');
const head = src.slice(iFn, src.indexOf('const adapter = window.__ExtensionAdapter__;', iFn));
ok(/if \(!DOCID_PRELOAD_ENABLED\)/.test(head), 'nhánh chặn cờ nằm TRƯỚC mọi lần gọi adapter');

const mk = new Function('DOCID_PRELOAD_ENABLED', 'docIdStats', `
  return function () {
    ${head.slice(head.indexOf('{') + 1)}
    return 'DA-GOI-ADAPTER';
  };`);
const stats = { viaExtSkipped: 0 };
ok(mk(false, stats)() !== 'DA-GOI-ADAPTER', 'cờ TẮT ⇒ hàm DỪNG trước khi chạm adapter');
ok(stats.viaExtSkipped === 1, 'có đếm viaExtSkipped = ' + stats.viaExtSkipped);
ok(mk(true, { viaExtSkipped: 0 })() === 'DA-GOI-ADAPTER', 'cờ BẬT ⇒ đi tiếp tới adapter (mã còn nguyên)');

/* ── 3. Mã cũ KHÔNG bị xoá — bật cờ là chạy lại ───────────────────────── */
ok(src.includes("type: 'PRELOAD_DOC_IDS'"), 'mã gửi PRELOAD_DOC_IDS vẫn còn (không xoá)');
ok(src.includes('waitDocIdReady'), 'hàm chờ doc_id vẫn còn');
ok(src.includes('tryBridgeDocIdsFromExt'), 'cầu nối đọc doc_id vẫn còn');

/* ── 4. Log nói ĐÚNG nguyên nhân, không đổ oan ───────────────────────── */
ok(/e\.matchAll is not a function/.test(src), 'log nêu đúng lỗi thật của extension');
ok(/makeResourceMap/.test(src), 'log nêu đúng hàm crash');
ok(/KHÔNG mất tin/.test(src), 'log khẳng định đúng: thiếu doc_id KHÔNG làm mất tin');
const isLater = /W200\.13[5-9]|W200\.1[4-9]/.test(src);
ok(/W200\.134-DOCIDOFF/.test(src) || isLater, 'APP_VERSION = W200.134-DOCIDOFF (hoặc bản kế thừa sau đó — kiểm riêng bằng test mới hơn)');

/* ── 5. Không đổi đường gửi ───────────────────────────────────────────── */
const BASE = '/tmp/w133-good.js';
if (fs.existsSync(BASE)) {
  const b = fs.readFileSync(BASE, 'utf8');
  const n = (t, re) => (t.match(re) || []).length;
  ok(n(src, /fetch\(/g) === n(b, /fetch\(/g), 'số `fetch(` không đổi (' + n(src, /fetch\(/g) + ')');
  ok(n(src, /reply_inbox/g) === n(b, /reply_inbox/g), 'số `reply_inbox` không đổi');
  ok(n(src, /scheduleBuRetry\(/g) === n(b, /scheduleBuRetry\(/g), 'số chỗ gọi scheduleBuRetry không đổi');
}

console.log(`\n${fail === 0 ? '✅' : '❌'} W134: ${pass} đạt · ${fail} hỏng\n`);
process.exit(fail === 0 ? 0 : 1);
