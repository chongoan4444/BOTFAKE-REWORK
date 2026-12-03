#!/usr/bin/env node
/* har-slim.mjs — RÚT GỌN file HAR lớn thành JSONL gọn, **đọc theo luồng** (streaming).
 *
 * Vì sao viết lại: HAR thật có thể tới **300 MB** (Chrome "Save all as HAR with content").
 * Bản đầu đọc cả file vào RAM rồi giữ toàn bộ entry đã parse ⇒ chết vì hết bộ nhớ.
 * Bản này đọc từng khối 4 MB, xử lý từng entry ngay, ghi ra ngay ⇒ RAM gần như cố định
 * (vài chục MB) bất kể file lớn bao nhiêu.
 *
 * Cách dùng:
 *   node tools/har-slim.mjs <file.har> [--only messages] [--max N] [--out f.jsonl]
 *   node tools/har-slim.mjs <file.har> --stat          # chỉ đếm, không ghi
 *
 * Xuất: JSONL 1 dòng/request (host, giao thức qua pseudo-header, blocked/wait/receive,
 * status, body đã lọc). Đọc được HAR bị CẮT giữa file.
 *
 * ⚠️ KHÔNG dùng số trong file này để kết luận tốc độ — việc đó là của har-latency.mjs.
 */
import fs from 'node:fs';

const argv = process.argv.slice(2);
const pick = (flag) => { const i = argv.indexOf(flag); return i > -1 ? argv[i + 1] : null; };
const file = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
if (!file) { console.error('dùng: node tools/har-slim.mjs <file.har> [--only messages] [--max N] [--out f.jsonl] [--stat]'); process.exit(2); }
const only = pick('--only');
const maxN = Number(pick('--max') || 0) || 0;
const out = pick('--out');
const statOnly = argv.includes('--stat');

const CHUNK = 4 * 1024 * 1024;   // 4 MB mỗi lần đọc
const ms = (e, k) => { const v = (e.timings || {})[k]; return (typeof v === 'number' && v >= 0) ? Math.round(v) : null; };
const proto = (e) => ((e.request || {}).headers || []).some((h) => String(h.name).startsWith(':')) ? 'h2' : 'h1.1';
const slimUrl = (u) => String(u).replace(/\/\d{6,}/g, '/<id>').replace(/[?&](access_token|token|fb_dtsg|__spin_t)=[^&]*/g, '$1=<hidden>');
function slimBody(e) {
  const pd = (e.request || {}).postData || {};
  const t = String(pd.text || '');
  if (!t) return null;
  const grab = (re) => { const m = t.match(re); return m ? m[1] : null; };
  return {
    action: grab(/(?:name|"action")["']?\s*[:=]\s*["']?([a-z_]+)/i),
    hasReplyInbox: /reply_inbox/.test(t),
    hasMessage: /"message"|name="message"/.test(t),
    batchName: grab(/batch_name=([A-Za-z]+)/),
    docId: grab(/"doc_id"%3A%22(\d+)/),
    len: t.length,
  };
}

/* ── Bộ quét entry ở mức 0 trong mảng "entries", chạy trên LUỒNG ────────────
 * Giữ `buf` chỉ chứa phần chưa xử lý xong (1 entry); không bao giờ giữ cả file. */
const fd = fs.openSync(file, 'r');
const size = fs.fstatSync(fd).size;
let buf = '';
let pos = 0;
let inEntries = false;
let depth = 0;
let start = -1;
let inStr = false;
let esc = false;

/* Gom số liệu tóm tắt theo host+giao thức — chỉ giữ mảng SỐ, không giữ entry. */
const byKey = new Map();
const addAgg = (r) => {
  const k = r.host + ' ' + r.p;
  let a = byKey.get(k);
  if (!a) { a = { n: 0, blk: [], wht: [], rcv: [], err: 0, send: 0, sh2: 0, sh11: 0, sblk: [], swht: [] }; byKey.set(k, a); }
  a.n++;
  if (r.blk !== null) a.blk.push(r.blk);
  if (r.wht !== null) a.wht.push(r.wht);
  if (r.rcv !== null) a.rcv.push(r.rcv);
  if (r.s >= 400) a.err++;
  if (r.body && r.body.hasReplyInbox) {
    a.send++;
    if (r.p === 'h2') a.sh2++; else a.sh11++;
    if (r.blk !== null) a.sblk.push(r.blk);
    if (r.wht !== null) a.swht.push(r.wht);
  }
};

let total = 0, kept = 0;
const ostream = out ? fs.createWriteStream(out) : null;

function emit(r) {
  if (statOnly) return;
  if (ostream) ostream.write(JSON.stringify(r) + '\n');
}

function tryParseSlice(str) {
  // str là 1 object entry ở mức 0 (đã đủ ngoặc)
  total++;
  let e;
  try { e = JSON.parse(str); } catch { return; }   // entry hỏng: bỏ qua, không chết
  const url = String((e.request || {}).url || '');
  if (only && !url.includes(only)) return;
  if (maxN && kept >= maxN) return;
  const r = {
    t: e.startedDateTime || '',
    m: (e.request || {}).method || '',
    u: slimUrl(url),
    host: url.split('/')[2] || '',
    p: proto(e),
    s: (e.response || {}).status || 0,
    conn: e.connection || '',
    blk: ms(e, 'blocked'), wht: ms(e, 'wait'), rcv: ms(e, 'receive'),
    tot: Math.round(e.time || 0),
    body: slimBody(e),
  };
  kept++;
  addAgg(r);
  emit(r);
}

function scanChunk(text, isLast) {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inEntries) {
      // tìm '"entries"' rồi '[' đầu tiên sau nó
      if (ch === '"' && text.startsWith('"entries"', i)) { inEntries = 'seek'; i += 8; }
      continue;
    }
    if (inEntries === 'seek') {
      if (ch === '[') { inEntries = true; }
      continue;
    }
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        tryParseSlice(text.slice(start, i + 1));
        start = -1;
        if (maxN && kept >= maxN) return 'done';
      }
    } else if (ch === ']' && depth === 0) {
      return 'done';
    }
  }
  return null;
}

/* Vòng đọc: giữ lại phần đuôi chưa xử lý xong (từ `start` nếu đang giữa 1 entry). */
let carry = '';
while (pos < size) {
  const len = Math.min(CHUNK, size - pos);
  const b = Buffer.allocUnsafe(len);
  fs.readSync(fd, b, 0, len, pos);
  pos += len;
  const text = carry + b.toString('utf8');
  // tìm vị trí cắt an toàn: nếu đang ở giữa 1 entry thì cắt tại `start`
  const cut = start;           // start tính theo `text` hiện tại
  if (cut > 0 && depth > 0) {
    carry = text.slice(cut);
    start = 0;                  // entry bắt đầu lại ở 0 trong carry
  } else {
    carry = '';
    start = -1;
  }
  const res = scanChunk(text, pos >= size);
  if (res === 'done') break;
  // nếu đã cắt carry thì `start` phải trỏ đúng trong carry
  if (carry) start = 0;
  else start = -1;
}
fs.closeSync(fd);
if (ostream) ostream.end();

/* `Math.max(...arr)` TRÀN STACK khi mảng > ~100 000 phần tử (HAR 300 MB có thể có
 * 200 000 entry) ⇒ phải dùng vòng lặp. Đã mắc đúng lỗi này khi test file 147 MB. */
const maxOf = (a) => { let m = 0; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
console.log(`\n📄 ${file}  (${(size / 1024 / 1024).toFixed(1)} MB)`);
console.log(`   ${total} entry đọc được${only ? ` · ${kept} khớp --only ${only}` : ` · ${kept} giữ lại`}`);
console.log('   host/giao thức                    n   blocked p50/max   wait p50   receive p50   lỗi');
for (const [k, a] of [...byKey.entries()].sort((x, y) => y[1].n - x[1].n)) {
  console.log('   ' + k.padEnd(32) + String(a.n).padStart(5)
    + String(q(a.blk, 0.5) ?? '-').padStart(12) + '/' + String(maxOf(a.blk)).padStart(6)
    + String(q(a.wht, 0.5) ?? '-').padStart(11) + String(q(a.rcv, 0.5) ?? '-').padStart(13)
    + String(a.err).padStart(6));
}
for (const [k, a] of byKey.entries()) {
  if (!a.send) continue;
  console.log(`\n✉️  ${k}: ${a.send} lệnh gửi tin thật (body có reply_inbox) · h2 ${a.sh2} · h1.1 ${a.sh11}`);
  console.log(`   blocked p50/max ${q(a.sblk, 0.5) ?? '-'}/${maxOf(a.sblk)} ms · wait p50 ${q(a.swht, 0.5) ?? '-'} ms`);
}
if (out) console.log(`\n📝 đã ghi ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
