#!/usr/bin/env node
/* har-latency.mjs — đo tốc độ GỬI TIN từ file HAR, bằng số tái lập được.
 *
 * Vì sao có file này: docs/GIAI-PHONG-LUOT.md §7 đã nhắc nó nhưng file không tồn tại,
 * nên mọi con số "tin/s" trước đây phải đọc bằng mắt ⇒ đã 3 lần sai (xem §9.5).
 *
 * Cách dùng:
 *   node tools/har-latency.mjs <file.har> [--only messages] [--top 5]
 *
 * Đo cái gì (tất cả từ HAR, không suy đoán):
 *   - n lệnh gửi thật (POST .../conversations/<id>/messages, body KHÔNG phải fill_admin_name)
 *   - wall phát / wall chốt / tin/s
 *   - ĐỒNG THỜI THẬT TRÊN DÂY: bỏ thời gian xếp hàng (blocked) ⇒ số request đang chiếm ống
 *   - blocked / wait / receive: p50, p90, max
 *   - tách 96 lệnh đầu (lấp đầy làn mặc định) so với phần còn lại
 *   - TRẦN dự đoán: 6 ống ÷ wait TB  →  lệnh/s
 */
import fs from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('dùng: node tools/har-latency.mjs <file.har>'); process.exit(2); }
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;

/* HAR cụt (bị cắt giữa file) vẫn phải đọc được ⇒ raw_decode từng object. */
function entries(fn) {
  const txt = fs.readFileSync(fn, 'utf8');
  const key = '"entries"';
  const i = txt.indexOf(key);
  if (i < 0) return JSON.parse(txt).log.entries || [];
  let j = txt.indexOf('[', i);
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let k = j; k < txt.length; k++) {
    const ch = txt[k];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = k; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try { out.push(JSON.parse(txt.slice(start, k + 1))); } catch { /* bỏ entry hỏng */ }
        start = -1;
      }
    } else if (ch === ']' && depth === 0) break;
  }
  return out;
}

const RE_SEND = /\/conversations\/[^/]+\/messages(\?|$)/;
const isSend = (e) => {
  const r = e.request || {};
  if (r.method !== 'POST') return false;
  if (!RE_SEND.test(r.url || '')) return false;
  if (only && !(r.url || '').includes(only)) return false;
  const pd = r.postData || {};
  /* Loại lệnh KHÔNG gửi tin: fill_admin_name / load_shop_page_customers (đuôi khác /messages) */
  if (/fill_admin_name|load_shop/.test(r.url || '')) return false;
  if (pd.text && !/reply_inbox|action=|message/.test(pd.text)) return false;
  return true;
};

const es = entries(file);
const sends = es.filter(isSend).sort((a, b) => a.startedDateTime.localeCompare(b.startedDateTime));
if (!sends.length) { console.log('không có lệnh gửi nào trong', file); process.exit(0); }

const T = (s) => new Date(s).getTime();
const tim = (e, k, dflt = 0) => { const v = (e.timings || {})[k]; return (typeof v === 'number' && v >= 0) ? v : dflt; };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const f = (x) => (Math.round(x * 10) / 10).toLocaleString('vi-VN');

const t0 = T(sends[0].startedDateTime);
const startRel = sends.map((e) => (T(e.startedDateTime) - t0) / 1000);
const endRel = sends.map((e) => (T(e.startedDateTime) - t0) / 1000 + e.time / 1000);
const wallFire = Math.max(...startRel);
const wallDone = Math.max(...endRel);

console.log('📄 ' + file + '  (' + sends.length + ' lệnh gửi)');
console.log('⏱ phát xong ' + f(wallFire) + 's · chốt hết ' + f(wallDone) + 's · ' + (sends.length / wallDone).toFixed(2) + ' tin/s');

/* ĐỒNG THỜI THẬT TRÊN DÂY: bỏ blocked (thời gian nằm trong hàng đợi của trình duyệt).
 * Đây là con số duy nhất cho biết Chrome đang mở bao nhiêu ống — 6 với HTTP/1.1. */
const onWire = sends.map((e) => {
  const s = T(e.startedDateTime) + tim(e, 'blocked');
  return [s, T(e.startedDateTime) + e.time];
});
const step = 100;
let maxWire = 0;
for (let t = Math.min(...onWire.map((x) => x[0])); t < Math.max(...onWire.map((x) => x[1])); t += step) {
  const n = onWire.reduce((acc, [a, b]) => acc + (a <= t && t < b ? 1 : 0), 0);
  if (n > maxWire) maxWire = n;
}
const blocked = sends.map((e) => tim(e, 'blocked'));
const wait = sends.map((e) => tim(e, 'wait'));
const recv = sends.map((e) => tim(e, 'receive'));
const total = sends.map((e) => e.time);
const line = (name, a) => console.log('   ' + name.padEnd(9) + ' p50 ' + f(q(a, .5)) + 'ms · p90 ' + f(q(a, .9)) + 'ms · max ' + f(Math.max(...a)) + 'ms');

console.log('\n🔌 ĐỒNG THỜI THẬT TRÊN DÂY (đã trừ xếp hàng): ' + maxWire + ' request');
line('blocked', blocked);   // xếp hàng trong trình duyệt
line('wait', wait);         // server xử lý
line('receive', recv);
line('total', total);

/* Tách 96 lệnh đầu: lấp đầy làn 96 ⇒ blocked ≈ (96 ÷ 6 ống) × wait. Đây là bằng chứng
 * "làn 96 trên HTTP/1.1 chỉ xếp hàng", không phải server chậm. */
const firstN = Math.min(96, sends.length);
if (sends.length > firstN) {
  const head = sends.slice(0, firstN), tail = sends.slice(firstN);
  console.log('\n🧮 ' + firstN + ' lệnh đầu (lấp đầy làn 96) vs ' + tail.length + ' lệnh sau:');
  console.log('   đầu  blocked TB ' + f(head.reduce((s, e) => s + tim(e, 'blocked'), 0) / head.length)
    + 'ms · wait TB ' + f(head.reduce((s, e) => s + tim(e, 'wait'), 0) / head.length) + 'ms');
  console.log('   sau  blocked TB ' + f(tail.reduce((s, e) => s + tim(e, 'blocked'), 0) / tail.length)
    + 'ms · wait TB ' + f(tail.reduce((s, e) => s + tim(e, 'wait'), 0) / tail.length) + 'ms');
  const waitHead = head.reduce((s, e) => s + tim(e, 'wait'), 0) / head.length;
  console.log('   ⇒ nếu đúng 6 ống: (96 ÷ 6) × wait ' + f(waitHead) + 'ms = ' + f(96 / 6 * waitHead) + 'ms xếp hàng (so với blocked TB ở trên)');
}

const waitAvg = wait.reduce((a, b) => a + b, 0) / wait.length;
console.log('\n📈 TRẦN theo wait: 6 ống ÷ ' + f(waitAvg) + 'ms = ' + (6 / (waitAvg / 1000)).toFixed(2) + ' lệnh/s'
  + '  (thực đo ' + (sends.length / wallDone).toFixed(2) + ')');
const proto = sends.filter((e) => (e.request.headers || []).some((h) => h.name.startsWith(':'))).length;
console.log('🌐 giao thức: h2 ' + proto + ' · http/1.1 ' + (sends.length - proto));
