#!/usr/bin/env node
/* har-slim.mjs — RÚT GỌN file HAR thành bản gọn đọc được / gửi được.
 *
 * Vì sao có file này: HAR thật rất nặng (send400.har 18 MB, send600.har 6,1 MB) nên
 * không ai gửi qua lại được. Cần một bản chỉ giữ ĐÚNG những trường dùng để đo:
 * giao thức, thời gian 4 khúc, status, host, và thân request (đã lọc).
 *
 * Cách dùng:
 *   node tools/har-slim.mjs <file.har> [--only messages] [--max N] [--out file.jsonl]
 *
 * Xuất ra: mỗi request 1 dòng JSON (JSONL) + in bảng tóm tắt ra màn hình.
 *
 * Đọc được HAR bị CẮT giữa file (raw_decode từng entry) — hay gặp khi lưu vội.
 */
import fs from 'node:fs';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--') && !['messages'].includes(a) && !/^\d+$/.test(a));
if (!file) { console.error('dùng: node tools/har-slim.mjs <file.har> [--only messages] [--max N] [--out f.jsonl]'); process.exit(2); }
const pick = (flag) => { const i = argv.indexOf(flag); return i > -1 ? argv[i + 1] : null; };
const only = pick('--only');
const maxN = Number(pick('--max') || 0) || 0;
const out = pick('--out');

/* HAR cụt: quét từng object ở mức 0 trong mảng "entries". */
function entries(fn) {
  const txt = fs.readFileSync(fn, 'utf8');
  const i = txt.indexOf('"entries"');
  if (i < 0) { try { return JSON.parse(txt).log.entries || []; } catch { return []; } }
  let depth = 0, start = -1, inStr = false, esc = false;
  const res = [];
  for (let k = txt.indexOf('[', i); k < txt.length; k++) {
    const ch = txt[k];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = k; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try { res.push(JSON.parse(txt.slice(start, k + 1))); } catch { /* bỏ entry hỏng */ }
        start = -1;
      }
    } else if (ch === ']' && depth === 0) break;
  }
  return res;
}

const ms = (e, k) => { const v = (e.timings || {})[k]; return (typeof v === 'number' && v >= 0) ? Math.round(v) : null; };
const proto = (e) => ((e.request || {}).headers || []).some((h) => String(h.name).startsWith(':')) ? 'h2' : 'h1.1';
/* Che ID dài trong URL để file gọn mà vẫn so được cùng endpoint. */
const slimUrl = (u) => String(u).replace(/\/\d{6,}/g, '/<id>').replace(/[?&](access_token|token|fb_dtsg)=[^&]*/g, '$1=<hidden>');
/* Thân request: chỉ giữ các trường quyết định "có phải lệnh gửi tin" + vài cờ. */
function slimBody(e) {
  const pd = (e.request || {}).postData || {};
  const t = String(pd.text || '');
  if (!t) return null;
  const keep = {};
  const grab = (re) => { const m = t.match(re); return m ? m[1] : null; };
  keep.action = grab(/(?:name|"action")["']?\s*[:=]\s*["']?([a-z_]+)/i);
  keep.hasReplyInbox = /reply_inbox/.test(t);
  keep.hasMessage = /"message"|name="message"/.test(t);
  keep.batchName = grab(/batch_name=([A-Za-z]+)/);
  keep.docId = grab(/"doc_id"%3A%22(\d+)/);
  keep.len = t.length;
  return keep;
}

let es = entries(file);
const before = es.length;
if (only) es = es.filter((e) => String((e.request || {}).url || '').includes(only));
if (maxN) es = es.slice(0, maxN);

const rows = es.map((e, idx) => ({
  i: idx,
  t: (e.startedDateTime || ''),
  m: (e.request || {}).method || '',
  u: slimUrl((e.request || {}).url || ''),
  host: String((e.request || {}).url || '').split('/')[2] || '',
  p: proto(e),
  s: (e.response || {}).status || 0,
  conn: e.connection || '',
  ip: e.serverIPAddress || '',
  blk: ms(e, 'blocked'), wht: ms(e, 'wait'), rcv: ms(e, 'receive'),
  tot: Math.round(e.time || 0),
  body: slimBody(e),
}));

if (out) {
  fs.writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const kb = (fs.statSync(out).size / 1024).toFixed(0);
  console.log(`📝 ${out} — ${rows.length} dòng, ${kb} KB (từ ${(fs.statSync(file).size / 1024 / 1024).toFixed(1)} MB)`);
}

/* Tóm tắt: gom theo host + giao thức, và vài phân vị thời gian. */
const byKey = new Map();
for (const r of rows) {
  const k = r.host + ' ' + r.p;
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push(r);
}
const q = (a, p) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
console.log(`\n📄 ${file}: ${before} entry → ${rows.length} sau lọc${only ? ` (--only ${only})` : ''}`);
console.log('   host/giao thức                    n   blocked p50/max   wait p50   receive p50   lỗi');
for (const [k, a] of [...byKey.entries()].sort((x, y) => y[1].length - x[1].length)) {
  const errs = a.filter((r) => r.s >= 400).length;
  console.log('   ' + k.padEnd(32) + String(a.length).padStart(5)
    + String(q(a.map((r) => r.blk), 0.5)).padStart(12) + '/' + String(Math.max(...a.map((r) => r.blk ?? 0))).padStart(6)
    + String(q(a.map((r) => r.wht), 0.5)).padStart(11) + String(q(a.map((r) => r.rcv), 0.5)).padStart(13)
    + String(errs).padStart(6));
}
const sends = rows.filter((r) => r.body && r.body.hasReplyInbox);
if (sends.length) {
  console.log(`\n✉️  ${sends.length} lệnh gửi tin thật (body có reply_inbox)`);
  const p = sends.map((r) => r.p);
  console.log(`   giao thức: h2 ${p.filter((x) => x === 'h2').length} · h1.1 ${p.filter((x) => x === 'h1.1').length}`);
  console.log(`   blocked p50/max ${q(sends.map((r) => r.blk), 0.5)}/${Math.max(...sends.map((r) => r.blk ?? 0))} ms · wait p50 ${q(sends.map((r) => r.wht), 0.5)} ms`);
}
