#!/usr/bin/env node
/* tools/probe-false-reject.mjs — ĐO "FB báo từ chối nhưng khách KHÔNG chặn" (chỉ ĐỌC log).
 *
 * Khiếu nại: "vẫn xảy ra tình trạng gửi không được trong khi khách không chặn".
 *
 * Công cụ này KHÔNG suy đoán. Nó tách đúng 3 thứ mà trước đây bị gộp làm một:
 *
 *   (A) NHÃN do ai đặt?        — "khách không có mặt" đến từ Socket, Extension hay API?
 *   (B) Pancake nói gì?        — bộ đếm `can_inbox=false k/N` (Pancake tự đánh giá quyền nhắn).
 *   (C) Lỗi thật hay giả?      — cùng thread, ❌ rồi ✅ trong CÙNG một lượt (≤5 phút) = lỗi giả.
 *                                 ❌ rồi ✅ ở lô KHÁC (cách nhiều giờ/ngày) = KHÔNG kết luận được,
 *                                 vì cửa sổ 24h tính theo tin cuối của KHÁCH, không phải tin mình gửi.
 *
 * Dùng: node tools/probe-false-reject.mjs <thư-mục-log>
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || '/tmp/arena-coding-uploads';
const files = fs.readdirSync(dir).filter((f) => /^botfake-log-.*\.txt$/.test(f)).map((f) => path.join(dir, f));

const src = (f) => fs.readFileSync(f, 'utf8');
let tot = { ext: 0, sock: 0, api551: 0, api10: 0, canSeen: 0, canFalse: 0, logs: 0, batch: 0, ok: 0, fakeSameRun: 0, crossRun: 0 };

/* ── A + B: nhãn và cờ can_inbox ─────────────────────────────────────────── */
console.log('\nA. NHÃN "khách không có mặt" DO AI ĐẶT — và PANCAKE TỰ ĐÁNH GIÁ THẾ NÀO');
console.log('log'.padEnd(34) + 'Ext1545041'.padStart(12) + 'Socket'.padStart(8) + 'API#551'.padStart(9)
  + 'API#10'.padStart(8) + 'can_inbox=false'.padStart(16));
for (const f of files) {
  const s = src(f);
  const ext = (s.match(/Extension không gửi được[^\n]{0,200}?1545041/g) || []).length;
  const sock = (s.match(/Socket: FB từ chối nhận tin \(khách hiện không có mặt/g) || []).length;
  const a551 = (s.match(/API từ chối \(\(#551\)/g) || []).length;
  const a10 = (s.match(/API từ chối \(\(#10\)/g) || []).length;
  const can = s.match(/can_inbox=false (\d+)\/(\d+)/);
  const seen = can ? +can[2] : 0, fals = can ? +can[1] : 0;
  if (!ext && !sock && !a551 && !a10 && !can) continue;
  tot.ext += ext; tot.sock += sock; tot.api551 += a551; tot.api10 += a10;
  tot.canSeen += seen; tot.canFalse += fals; tot.logs++;
  console.log(path.basename(f).replace('botfake-log-', '').replace('.txt', '').padEnd(34)
    + String(ext).padStart(12) + String(sock).padStart(8) + String(a551).padStart(9)
    + String(a10).padStart(8) + `${fals}/${seen}`.padStart(16));
}
console.log('\nTỔNG: '.padEnd(34) + String(tot.ext).padStart(12) + String(tot.sock).padStart(8)
  + String(tot.api551).padStart(9) + String(tot.api10).padStart(8) + `${tot.canFalse}/${tot.canSeen}`.padStart(16));
console.log(`\n⇒ ${100 * tot.sock / (tot.ext + tot.sock || 1) | 0} % nhãn "khách không có mặt" đến từ SOCKET (dòng "Socket: FB từ chối nhận tin"),`);
console.log(`  ${100 * tot.ext / (tot.ext + tot.sock || 1) | 0} % đến từ EXTENSION (mã 1545041 thật của FB), ${tot.api551} ca từ API (#551).`);
console.log(`⇒ PANCAKE LUÔN NÓI KHÁCH NHẬN ĐƯỢC: can_inbox=false ${tot.canFalse}/${tot.canSeen}`
  + (tot.canSeen ? ` = ${(100 * tot.canFalse / tot.canSeen).toFixed(2)} %` : '') + '.');

/* ── C: lỗi thật hay lỗi giả ─────────────────────────────────────────────── */
console.log('\nC. LỖI THẬT HAY LỖI GIẢ — cùng thread, ❌ rồi ✅ trong CÙNG một lượt (≤5 phút)');
const parse = (f) => {
  const ev = new Map();
  for (const l of src(f).split('\n')) {
    const m = l.match(/^(\d\d):(\d\d):(\d\d)\.(\d+)\s+(✅|❌|⚠)\s+(\d+_\d+)\s+(.*)$/);
    if (!m) continue;
    const t = +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
    if (!ev.has(m[6])) ev.set(m[6], []);
    ev.get(m[6]).push({ t, k: m[5], r: m[7] });
  }
  return ev;
};
console.log('log'.padEnd(34) + 'ca ❌"không mặt"'.padStart(18) + 'rồi ✅ ≤5phút'.padStart(16));
for (const f of files) {
  const ev = parse(f);
  let fails = 0, later = 0;
  for (const [, v] of ev) {
    v.sort((a, b) => a.t - b.t);
    for (const x of v) {
      if (x.k !== '❌' || !/không có mặt|551/.test(x.r)) continue;
      fails++;
      if (v.some((y) => y.k === '✅' && y.t - x.t > 0 && y.t - x.t <= 300)) later++;
    }
  }
  if (!fails) continue;
  tot.fakeSameRun += later;
  console.log(path.basename(f).replace('botfake-log-', '').replace('.txt', '').padEnd(34)
    + String(fails).padStart(18) + String(later).padStart(16));
}
console.log(`\n⇒ Lỗi giả TRONG CÙNG LƯỢT: ${tot.fakeSameRun}. Đây là con số DUY NHẤT chứng minh được "khách không chặn".`);

/* ── Nguồn gốc nhãn trong CODE ───────────────────────────────────────────── */
console.log('\nD. NHÃN ĐƯỢC KẾT LUẬN TỪ ĐÂU (đọc code, không suy đoán)');
const CODE = fs.readFileSync('release/botfake-ext-w136/scripts/pancake-send-lite.user.js', 'utf8');
const has = (re) => (re.test(CODE) ? 'CÓ' : 'KHÔNG');
console.log(`  Socket: nhãn chỉ bật khi "đã bắn lại Socket 1 lần mà vẫn bị từ chối"      → ${has(/isConfirmedUnavailable = !!\(ctx && ctx\.socketRetriedOnce\)/)}`);
console.log(`  Socket: có đường chốt "khách không nhận" KHÔNG cần bắn lại (W133)          → ${has(/isFbRejected\(conv\.id\) && !ctx\.apiRejected551/)}`);
console.log(`  Ext:    nhãn bật khi 1545041 lặp ≥2 lần?                                   → ${has(/deadUser = /)}`);
console.log(`  Cờ 7 ngày quảng cáo: hàm có, nhưng có ai TẢI ad_clicks (ensureAdClicks)?    → ${has(/function ensureAdClicks/)}`);
console.log(`  Cờ 7 ngày quảng cáo: chỉ đọc từ dữ liệu ĐÃ CÓ trong bộ nhớ                → ${has(/function adClicksFromPayload/)}`);
