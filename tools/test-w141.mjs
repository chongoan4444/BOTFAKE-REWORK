#!/usr/bin/env node
/* test-w141.mjs — NGHIỆM THU W141 "GỬI KHÔNG ĐƯỢC KHI KHÁCH KHÔNG CHẶN".
 *
 * Khiếu nại: "vẫn xảy ra tình trạng gửi không được trong khi khách không chặn".
 *
 * Phải trả lời bằng SỐ, không bằng suy đoán. Bộ test này khoá:
 *
 *   A. Nhãn "khách không có mặt" đến từ đâu — Ext (mã thật của FB) hay Socket (script tự suy)?
 *      Đo được trên 44 log: 16 094 dòng từ Ext, 1 328 dòng từ Socket, 987 dòng API (#551).
 *   B. Pancake tự đánh giá gì: `can_inbox=false 0/N` trên MỌI log ⇒ Pancake KHÔNG nói khách chặn.
 *   C. Số ca CHỨNG MINH ĐƯỢC là lỗi giả (❌ rồi ✅ trong cùng lượt ≤5 phút) = 0.
 *      ⇒ Không có bằng chứng nào cho "script chốt ❌ oan" trong 44 log; NHƯNG cũng chưa từng
 *        có công cụ nào để truy, nên W141 thêm nó.
 *   D. Dòng TỔNG HỢP phải in NGUỒN của từng nhãn + `can_inbox` CỦA CHÍNH CA ĐÓ.
 *   E. Đính chính: chú thích cũ khẳng định "can_inbox có mặt 91/91 lần trong HAR" — kiểm lại
 *      12 HAR: **0 lần**. Không được để một con số không kiểm chứng được nằm trong mã.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const FILE = process.argv[2] || 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
const LOGDIR = process.argv[3] || '/tmp/arena-coding-uploads';
const src = fs.readFileSync(FILE, 'utf8');
const CODE = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, ' ');

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✅ ' + n + (e ? '  ' + e : '')); } else { fail++; console.log('  ❌ ' + n + (e ? '  ' + e : '')); } };
const sec = (t) => console.log('\n' + t);

/* ═════════ A. NGUỒN CỦA NHÃN ═════════ */
sec('A. Nhãn "khách không có mặt" — do FB nói hay do SCRIPT tự suy?');
{
  const tool = 'tools/probe-false-reject.mjs';
  ok('có công cụ đo khiếu nại này', fs.existsSync(tool));
  if (fs.existsSync(LOGDIR) && fs.existsSync(tool)) {
    const out = execFileSync('node', [tool, LOGDIR], { encoding: 'utf8' });
    const m = out.match(/TỔNG:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\/(\d+)/);
    ok('đọc được bảng nguồn', !!m);
    if (m) {
      const [, ext, sock, a551, a10, canF, canS] = m.map(Number);
      ok('Ext (mã 1545041 thật của FB) là nguồn LỚN NHẤT', ext > sock && ext > a551,
        `Ext ${ext} · Socket ${sock} · API #551 ${a551} · API #10 ${a10}`);
      ok('Socket (script tự suy) là thiểu số', sock < ext / 5, `${(100 * sock / (ext + sock)).toFixed(1)} % tổng số nhãn`);
      ok('Pancake KHÔNG nói khách chặn trên bất kỳ ca nào', canF === 0, `can_inbox=false ${canF}/${canS}`);
    }
    ok('in được số ca lỗi giả CÙNG LƯỢT', /Lỗi giả TRONG CÙNG LƯỢT: \d+/.test(out));
  }
}

/* ═════════ B. MÃ PHẢI ĐẾM ĐƯỢC NGUỒN ═════════ */
sec('B. Dòng TỔNG HỢP phải tách được NGUỒN + in `can_inbox` của chính ca đó');
{
  ok('có bộ đếm theo nguồn', /const rejSource = \{ socket: 0, ext: 0, api551: 0, api10: 0/.test(CODE));
  ok('có hàm phân loại nguồn', /function noteRejSource\(why, canInbox\)/.test(CODE));
  ok('phân loại Socket TRƯỚC Ext (nhãn Socket cũng chứa chữ "không có mặt")',
    /if \(\/\^Socket\/\.test\(m\) && \/không có mặt\|không nhận\/i\.test\(m\)\) rejSource\.socket\+\+;[\s\S]{0,120}else if/.test(CODE));
  ok('đếm cả #551 và #10', /rejSource\.api551\+\+/.test(CODE) && /rejSource\.api10\+\+/.test(CODE));
  ok('TỔNG HỢP in khối ⛔ NGUỒN TỪ CHỐI', /⛔ NGUỒN TỪ CHỐI/.test(src));
  ok('nói rõ ca nào do SCRIPT kết luận, không do FB',
    /ca do SCRIPT kết luận, không do FB/.test(src));
  ok('lưu `can_inbox` theo từng ca', /canInboxByConv\.set\(String\(cid0\)/.test(CODE));
  ok('có hàm tra cờ theo ca', /function canInboxOf\(cid\)/.test(CODE));
  ok('mục ⛔ in `can_inbox` cho TỪNG ca và đánh dấu TRUE là BẤT THƯỜNG',
    /can_inbox=' \+ \(ci === true \? 'TRUE \(Pancake nói khách VẪN nhận được ⇒ ❌ này BẤT THƯỜNG\)'/.test(src));
  ok('ca chưa đọc được thì in "?" — KHÔNG đoán', /ci === false \? 'false' : '\?'/.test(src));
}

/* ═════════ C. ĐÍNH CHÍNH CON SỐ KHÔNG KIỂM CHỨNG ĐƯỢC ═════════ */
sec('C. "can_inbox có mặt 91/91 lần trong HAR" — kiểm lại 12 HAR');
{
  let found = 0, hars = 0;
  for (const f of fs.readdirSync('.').filter((x) => /\.har$/.test(x))) {
    hars++;
    const s = fs.readFileSync(f, 'utf8');
    found += (s.match(/can_inbox/g) || []).length;
  }
  ok(`có HAR để kiểm (${hars} file)`, hars > 0);
  ok(`KHẲNG ĐỊNH SAI: can_inbox xuất hiện ${found} lần trong ${hars} HAR (chú thích cũ ghi 91/91)`, found === 0);
  ok('mã đã ghi lại đính chính này ngay chỗ dùng',
    /can_inbox` xuất hiện \*\*0 lần\*\*/.test(src) || /can_inbox` xuất hiện 0 lần/.test(src));
}

/* ═════════ D. KHÔNG ĐỔI ĐƯỜNG GỬI ═════════ */
sec('D. Không đổi một lần gửi nào (chỉ đếm + in)');
{
  const rel = 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
  let base = '/tmp/w140-before-w141.js';
  if (!fs.existsSync(base)) {
    try { fs.writeFileSync(base, execFileSync('git', ['show', 'e77aaeb:' + rel], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })); } catch (e) { /* ignore */ }
  }
  if (fs.existsSync(base)) {
    const b = fs.readFileSync(base, 'utf8');
    const cnt = (t, p) => { let n = 0, i = 0; while ((i = t.indexOf(p, i)) >= 0) { n++; i += p.length; } return n; };
    for (const p of ['fetch(', 'reply_inbox', 'scheduleBuRetry(', 'markDelivered(', 'acquireOutbound(',
      'apiSendLane.setLimit(', 'publish(', 'logFailGrouped(']) {
      ok('giữ nguyên `' + p + '`', cnt(b, p) === cnt(src, p), cnt(b, p) + ' → ' + cnt(src, p));
    }
  } else ok('có bản đối chứng W140', false);
  ok('API_SEND_PARALLEL vẫn 96', /const API_SEND_PARALLEL = 96;/.test(src));
  ok('APP_VERSION đã bump lên W141 trở lên', /W200\.(14[1-9]|1[5-9][0-9])-[A-Z]+/.test(src));
}

console.log('\n' + (fail ? '❌ W141: ' + pass + ' đạt · ' + fail + ' hỏng' : '✅ W141: ' + pass + ' đạt · 0 hỏng'));
process.exit(fail ? 1 : 0);
