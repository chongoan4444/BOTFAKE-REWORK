#!/usr/bin/env node
/* test-w135.mjs — kiểm W135 (gộp log đuôi).
 * Chạy khoá gộp THẬT bóc từ file phát hành trên CHÍNH 1 977 dòng log thật của người dùng.
 */
import fs from 'node:fs';

const F = process.argv[2] || 'release/botfake-ext-w134/scripts/pancake-send-lite.user.js';
const LOG = '/tmp/arena-coding-uploads/botfake-log-20261203-121925.txt';
const src = fs.readFileSync(F, 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

console.log('\n[W135] trên ' + F + '\n');

/* ── 1. Bóc nguyên văn VOLATILE_NUM + groupKeyOf rồi CHẠY ─────────────── */
const iRules = src.indexOf('const VOLATILE_NUM = [');
const iEnd = src.indexOf('};', src.indexOf('const groupKeyOf')) + 2;
ok(iRules > 0 && iEnd > iRules, 'bóc được khối khoá gộp (' + (iEnd - iRules) + ' ký tự)');
const block = src.slice(iRules, iEnd);
const build = new Function(block + '\nreturn groupKeyOf;');
const groupKeyOf = build();
ok(typeof groupKeyOf === 'function', 'dựng được groupKeyOf từ mã nguồn');

/* ── 2. Chạy trên log thật ───────────────────────────────────────────── */
if (!fs.existsSync(LOG)) { console.log('  ⚠️  không thấy log thật — bỏ qua phần đo'); }
else {
  const lines = fs.readFileSync(LOG, 'utf8').split('\n')
    .filter((l) => /^\[\d\d:\d\d:\d\d\] [🚫🛟⏳✅🔎]/.test(l));
  ok(lines.length > 1000, 'đọc được ' + lines.length + ' dòng đuôi từ log thật');

  /* BẪY ĐÃ MẮC: `l.split('] ')[1][0]` lấy ký tự của `[10434/10434]`, KHÔNG phải tag
   * ⇒ mọi dòng cùng tag sai ⇒ khoá khác nhau ⇒ đo ra 1 322 nhóm (sai).
   * Tag thật nằm NGAY SAU dấu `] ` ĐẦU TIÊN: `[giờ] TAG ...`. */
  const toKey = (l) => {
    const i = l.indexOf('] ');
    const rest = l.slice(i + 2);
    const tag = rest[0];
    return groupKeyOf(tag, rest.slice(2));
  };
  const groups = new Set(lines.map(toKey));
  const ratio = groups.size / lines.length;
  console.log('     ' + lines.length + ' dòng → ' + groups.size + ' nhóm (tỉ lệ 1 nhóm / ' + (1 / ratio).toFixed(1) + ' dòng)');

  ok(groups.size < lines.length / 2, 'gộp được THẬT: số nhóm < nửa số dòng (' + groups.size + ')');
  /* Chỉ số đáng nói là ĐỘ GỘP của nhóm lỗi, không phải tổng số nhóm: log còn xen dòng tiến
   * trình (🟢 Đang gửi …) mà mỗi dòng có số khác nhau nên phải khác nhóm.
   * ĐO ĐƯỢC trên log 12:19: nhóm to nhất = 1 473 dòng/1 nhóm.
   * Trước W135 (khoá giữ tên chat): 1 977 dòng → 1 977 nhóm ⇒ 0 gộp. */
  const sizes = [...(() => { const m = new Map(); for (const l of lines) { const k = toKey(l); m.set(k, (m.get(k) || 0) + 1); } return m; })()].map(([k, v]) => v);
  const biggest = Math.max(...sizes);
  console.log('     nhóm lớn nhất: ' + biggest + ' dòng');
  ok(biggest >= 300, 'có nhóm gộp ≥ 300 dòng (thực tế ' + biggest + ')');
  ok(groups.size < 1200, 'tổng số nhóm < 1 200 (thực tế ' + groups.size + ')');

  /* Nhóm 🚫 — nhóm ngập nhất trong log 12:19 */
  const onlyM = lines.filter((l) => l.includes('🚫'));
  const gM = new Set(onlyM.map(toKey));
  console.log('     🚫: ' + onlyM.length + ' dòng → ' + gM.size + ' nhóm');
  /* 🚫 chỉ nên có VÀI nhóm: cùng lý do, khác tên, khác số ms. */
  ok(gM.size <= 3, '🚫 gộp còn ≤ 20 nhóm (thực tế ' + gM.size + ')');

  /* ── 3. KHÔNG ĐƯỢC gộp nhầm hai LÝ DO khác nhau ─────────────────────── */
  const a = groupKeyOf('🚫', 'Lan — FB đã báo KHÔNG NHẬN ĐƯỢC (ACK muộn (8784ms)) ⇒ KHÔNG gửi cứu');
  const b = groupKeyOf('🚫', 'Hoa — FB đã báo KHÔNG NHẬN ĐƯỢC (ACK muộn (9209ms)) ⇒ KHÔNG gửi cứu');
  ok(a === b, 'cùng lý do + khác tên + khác số ms ⇒ CÙNG nhóm');
  const c = groupKeyOf('🚫', 'Lan — lý do KHÁC hoàn toàn');
  ok(a !== c, 'lý do khác ⇒ KHÁC nhóm (không gộp bừa)');
  const d = groupKeyOf('✅', 'Lan — FB đã báo KHÔNG NHẬN ĐƯỢC (ACK muộn (8784ms)) ⇒ KHÔNG gửi cứu');
  ok(a !== d, 'khác TAG ⇒ KHÁC nhóm');
}

/* ── 4. Tên chat KHÔNG bị mất khỏi log ────────────────────────────────── */
ok(/g\.names\.length < 4/.test(src), 'vẫn giữ tối đa 4 tên trong "· vd:"');
ok(/auditPush\(tag, cid, name, display\)/.test(src), 'sổ kiểm chứng vẫn ghi TỪNG chat (không gộp)');
ok(src.indexOf('auditPush(tag, cid, name, display)') < src.indexOf('const k = groupKeyOf(tag, display)'),
  'auditPush chạy TRƯỚC khi gộp ⇒ file .txt giữ đủ chi tiết');

/* ── 5. Không đổi đường gửi ───────────────────────────────────────────── */
const BASE = '/tmp/w134-good.js';
if (fs.existsSync(BASE)) {
  const b = fs.readFileSync(BASE, 'utf8');
  const n = (t, re) => (t.match(re) || []).length;
  ok(n(src, /fetch\(/g) === n(b, /fetch\(/g), 'số `fetch(` không đổi (' + n(src, /fetch\(/g) + ')');
  ok(n(src, /reply_inbox/g) === n(b, /reply_inbox/g), 'số `reply_inbox` không đổi');
  ok(n(src, /scheduleBuRetry\(/g) === n(b, /scheduleBuRetry\(/g), 'số chỗ gọi scheduleBuRetry không đổi');
  ok(n(src, /logFailGrouped\(/g) === n(b, /logFailGrouped\(/g), 'số chỗ gọi logFailGrouped không đổi');
}
const isLater = /W200\.13[6-9]|W200\.1[4-9]/.test(src);
ok(/W200\.135-LOGGON/.test(src) || isLater, 'APP_VERSION = W200.135-LOGGON (hoặc bản kế thừa sau đó — kiểm riêng bằng test mới hơn)');

console.log(`\n${fail === 0 ? '✅' : '❌'} W135: ${pass} đạt · ${fail} hỏng\n`);
process.exit(fail === 0 ? 0 : 1);
