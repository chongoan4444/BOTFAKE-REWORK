#!/usr/bin/env node
/* test-w133.mjs — kiểm W133 trên CHÍNH file phát hành.
 * Nguyên tắc (bài học W126): bóc NGUYÊN VĂN điều kiện từ file rồi CHẠY, không viết lại tay.
 */
import fs from 'node:fs';

const F = process.argv[2] || 'release/botfake-ext-w133/scripts/pancake-send-lite.user.js';
const src = fs.readFileSync(F, 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

console.log('\n[W133] trên ' + F + '\n');

/* ══ 1. NHÁNH "THỬ EXT ĐÚNG 1 LẦN" — bóc điều kiện thật ══ */
/* Neo cuối phải nằm SAU nhánh thứ hai. Lần đầu tôi neo vào `/* [v1.92.41]` — khối đó
 * nằm TRƯỚC nhánh 2 ⇒ slice = 0 ký tự ⇒ nhánh 2 rỗng ⇒ test báo đỏ OAN. */
const END = '/* [v1.92.41] "NGƯỜI NÀY HIỆN KHÔNG CÓ MẶT"';
const blk = src.slice(src.indexOf('[W133] ═══ DẤU TỪ CHỐI CỦA SOCKET/API'), src.indexOf(END, src.indexOf('if (isFbRejected(conv.id) && !conv.__extFallback1545)')));
ok(blk.length > 300, 'tìm được khối W133 (' + blk.length + ' ký tự)');

/* Điều kiện TRẢI 2 DÒNG ⇒ phải dùng [\s\S], `.+?` không khớp xuống dòng.
 * (Đã mắc đúng lỗi này ở lần chạy đầu: mCond = null ⇒ test CRASH thay vì báo đỏ.) */
const mCond = blk.match(/if \(isFbRejected\(conv\.id\) && ([\s\S]+?)\) \{\n          conv\.__extFallback1545 = true;/);
ok(!!mCond, 'bóc được điều kiện nhánh thử Ext');
const cond = mCond[1];

/* Chạy điều kiện thật bằng new Function, dựng đúng các biến nó dùng. */
/* Lưu ý: `cond` là phần SAU `isFbRejected(conv.id) &&` ⇒ phải AND tay, nếu không ca
 * "chưa từ chối" sẽ pass oan (đã mắc ở lần chạy đầu). */
/* Code gọi `isFbRejected(conv.id)` như HÀM ⇒ phải truyền hàm, không truyền boolean.
 * (Lỗi test lần 2: "isFbRejected is not a function".) */
const decide = new Function('rejected', 'conv', '_extReady133', 'ch', 'extFallback1545Allowed',
  `const isFbRejected = () => rejected; return !!(isFbRejected(conv.id) && (${cond}));`);

const noExt = { __extFallback1545: false }, tried = { __extFallback1545: true };
ok(decide(true, noExt, true, 'socket', () => true) === true,
  'ĐÚNG CA SÓT (Hoa Hồng Nhỏ/Chuyen Nong): FB từ chối ở Socket + Ext sẵn có + ngân sách mở ⇒ THỬ EXT');
ok(decide(true, noExt, true, 'api', () => true) === true, 'FB từ chối ở API ⇒ cũng thử Ext 1 lần');
ok(decide(true, tried, true, 'socket', () => true) === false, 'đã thử Ext rồi ⇒ KHÔNG thử lần 2 (chống lặp)');
ok(decide(true, noExt, false, 'socket', () => true) === false, 'KHÔNG có extension ⇒ không thử (giữ nguyên)');
ok(decide(false, noExt, true, 'socket', () => true) === false, 'FB chưa từ chối ⇒ không vào nhánh này');
ok(decide(true, noExt, true, 'ext', () => true) === false, 'lỗi đến từ chính Ext ⇒ không gọi Ext nữa');
ok(decide(true, noExt, true, 'socket', () => false) === false,
  'ngân sách dò Ext ĐÓNG (đã đo 200 ca cứu 0) ⇒ TÔN TRỌNG, không thử');

/* ══ 2. NHÁNH SAU ĐÓ PHẢI GIỮ ⚠, KHÔNG chốt ❌ ══ */
/* Nhánh thứ hai phải bóc bằng regex — `indexOf` với chuỗi có xuống dòng sẽ trả -1
 * ⇒ `slice(-1)` chỉ còn 1 ký tự ⇒ test báo đỏ OAN (đã mắc ở lần chạy đầu). */
/* Kết thúc nhánh là `\n        }` — 8 dấu cách. Lần đầu tôi đếm 9 ⇒ regex không khớp
 * ⇒ tail rỗng ⇒ 3 test báo đỏ OAN. Đếm bằng awk chứ không đoán. */
const mTail = blk.match(/if \(isFbRejected\(conv\.id\) && !conv\.__extFallback1545\)\{?[\s\S]*?\n {8}\}/);
const tail = mTail ? mTail[0] : '';
ok(tail.length > 150, 'bóc được nhánh chặn thứ hai (' + tail.length + ' ký tự)');
ok(/uncertain: true/.test(tail), 'nhánh chặn còn lại trả `uncertain: true` (⚠) — KHÔNG phải ❌');
ok(!/recipientUnavailable: true/.test(tail), 'nhánh này KHÔNG còn `recipientUnavailable` (thứ làm chốt ❌ + rút khỏi gửi tay)');
ok(/GIỮ ⚠/.test(tail), 'lý do in ra nói rõ "GIỮ ⚠ (vào danh sách gửi tay)"');

/* ══ 3. ĐẾM ĐÚNG: noteFbRejected tăng rejectedTotal, chỉ ca MỚI ══ */
const mNote = src.match(/function noteFbRejected\(convId, why\) \{([\s\S]*?)\n  \}/);
ok(!!mNote, 'bóc được thân noteFbRejected');
const body = mNote[1];
ok(/rejectedTotal\+\+/.test(body), 'noteFbRejected có tăng rejectedTotal');

/* Chạy thân hàm thật với Map giả — kiểm "chỉ đếm ca MỚI". */
const mkNote = new Function('fbRejectedIds', 'fbRejectStats', 'Date',
  `return function (convId, why) { ${body} };`);
const map = new Map(), stats = { blockedBu: 0, rejectedTotal: 0 };
const note = mkNote(map, stats, Date);
note('1_aaa', 'ACK rejected'); note('1_aaa', 'ACK rejected lại'); note('1_bbb', 'API #551');
ok(stats.rejectedTotal === 2, 'ghi 3 lần nhưng chỉ 2 chat ⇒ rejectedTotal = ' + stats.rejectedTotal + ' (không đếm trùng)');
note('', 'x');
ok(stats.rejectedTotal === 2, 'convId rỗng không đếm');

/* ══ 4. DÒNG 🛟 KHÔNG ĐƯỢC NÓI SAI ══ */
/* Bóc ĐÚNG biểu thức ternary của dòng 🛟 — dừng ở literal cuối đã biết để ngoặc cân.
 * (Ba lần trước tôi cắt bằng indexOf/regex lỏng ⇒ cụt hoặc dư ngoặc ⇒ SyntaxError.) */
const RE717 = /\+ \(fbRejectStats\.rejectedTotal[\s\S]*?: ' \(không có ca nào bị FB từ chối\)'\)/;
const mSum = src.match(RE717);
ok(!!mSum, 'bóc được biểu thức dòng 🛟 (ngoặc cân)');
const render = new Function('fbRejectStats', 'extTry1545', `return '' ${mSum[0]};`);

const r1 = render({ rejectedTotal: 2 }, { closed: false });
ok(/CÓ 2 ca FB đã từ chối/.test(r1), 'có 2 ca từ chối ⇒ in "CÓ 2 ca"');
const r2 = render({ rejectedTotal: 0 }, { closed: false });
ok(/không có ca nào bị FB từ chối/.test(r2), 'thật sự 0 ca ⇒ mới được nói "không có"');
const r3 = render({ rejectedTotal: 2 }, { closed: true });
ok(/ngân sách dò Ext ĐANG ĐÓNG/.test(r3), 'ngân sách đóng ⇒ nói rõ vào gửi tay');
/* Câu sai cũ ("KHÔNG có ca nào (không có lỗi 1545041)") còn trong CHÚ THÍCH là đúng —
 * đó là dẫn chứng log. Chỉ kiểm DÒNG CODE render. */
const codeLine = src.split('\n').find((l) => l.includes("' | 🛟 Dò Ext cho ca FB từ chối"));
ok(!!codeLine, 'tìm được DÒNG CODE render 🛟');
ok(!/KHÔNG có ca nào/.test(codeLine || ''), 'dòng CODE 🛟 không còn câu sai');
ok(!/chốt ❌, vào gửi tay/.test(src), 'dòng 🚫 không còn nói "chốt ❌" (nay là GIỮ ⚠)');

/* ══ 5. KHÔNG THÊM LỆNH GỬI ══ */
const cnt = (t, re) => (t.match(re) || []).length;
const BASE = '/tmp/w132-good.js';
if (fs.existsSync(BASE)) {
  const b = fs.readFileSync(BASE, 'utf8');
  ok(cnt(src, /fetch\(/g) === cnt(b, /fetch\(/g), 'số `fetch(` KHÔNG đổi (' + cnt(src, /fetch\(/g) + ')');
  ok(cnt(src, /reply_inbox/g) === cnt(b, /reply_inbox/g), 'số `reply_inbox` KHÔNG đổi');
  /* W133 CỐ Ý thêm ĐÚNG 1 chỗ gọi scheduleBuRetry (nhánh "thử Ext đúng 1 lần").
   * Đó KHÔNG phải lệnh gửi tin — nó chỉ xếp hàng bù cho ca CHƯA gửi byte nào.
   * Kỳ vọng đúng là +1, không phải 0. (Lần đầu tôi đặt kỳ vọng 0 ⇒ test báo đỏ OAN.) */
  const dRetry = cnt(src, /scheduleBuRetry\(/g) - cnt(b, /scheduleBuRetry\(/g);
  ok(dRetry === 1, 'thêm ĐÚNG 1 chỗ gọi scheduleBuRetry (nhánh thử Ext 1 lần): +' + dRetry);
}
/* W134 kế thừa toàn bộ W133 (chỉ thêm cờ doc_id + đổi version) ⇒ khi chạy test này trên
 * bản W134, CHỈ dòng version được phép khác. Ghi rõ để không ai tưởng bản vá hỏng. */
const isLater = /W200\.13[4-9]|W200\.1[4-9]/.test(src);
ok(/1\.93\.14-W200\.133-EXTTRIAL/.test(src) || isLater,
  'APP_VERSION = W200.133-EXTTRIAL (hoặc bản kế thừa sau đó, đã kiểm riêng bằng test-w134)');

console.log(`\n${fail === 0 ? '✅' : '❌'} W133: ${pass} đạt · ${fail} hỏng\n`);
process.exit(fail === 0 ? 0 : 1);
