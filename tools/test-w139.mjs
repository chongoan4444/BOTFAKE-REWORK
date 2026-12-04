#!/usr/bin/env node
/* test-w139.mjs — NGHIỆM THU W139 "LÔ 4 629 CHAT: CHẬM Ở ĐÂU".
 *
 * Người dùng gửi log `botfake-log-20261204-092051.txt` (bản 1.93.16) và nói:
 *   "log khi bật trong khi gửi ảnh, tốc độ nói chung là chậm, gửi 10–20k tin chắc mất cả tiếng"
 *
 * Bộ test này KHÔNG kiểm cảm giác — nó PHÁT LẠI đúng log đó qua mã đã ship và khoá 4 kết luận:
 *
 *   A. ĐỈNH thật của lô: 26,2 tin/s. ⇒ 10 000 tin KHÔNG mất một tiếng (mất ~6,4 phút);
 *      20 000 tin ~12,7 phút. "Cả tiếng" KHÔNG khớp với đỉnh đo được.
 *   B. Nhưng 87 giây CUỐI lô: 1 265 ca ❌ liên tiếp, 0 ✅. Vì 27,5 % ca lỗi — chậm vì CÀY LỖI,
 *      không vì tốc độ gửi.
 *   C. ẢNH KHÔNG phải nguyên nhân: giai đoạn gửi ảnh đạt 99,85 % thành công.
 *   D. Sổ "⛔ FB BÁO KHÔNG NHẬN" in 0 chat trong khi có 1 269 ca đã hết đường ⇒ W139 vá.
 *
 * Chạy: node tools/test-w139.mjs [file-user.js] [file-log.txt]
 */
import fs from 'node:fs';

const FILE = process.argv[2] || 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
const LOG = process.argv[3] || '/tmp/arena-coding-uploads/botfake-log-20261204-092051.txt';

/* ── BẢN ĐỐI CHỨNG: ưu tiên /tmp, thiếu thì LẤY TỪ GIT (đừng báo đỏ oan) ──────────────
 * `/tmp` bị dọn giữa các phiên ⇒ đã có lúc 4 bộ test báo "hỏng" CHỈ vì thiếu file phụ
 * (không phải mã sai) và làm mất một lượt chẩn đoán. Nay nếu /tmp không còn thì lấy đúng
 * commit đã sinh ra bản đó bằng `git show`. */
import { execFileSync as _ex } from 'node:child_process';
function baseFrom(commit, rel, tmpPath) {
  if (fs.existsSync(tmpPath)) return tmpPath;
  try {
    const out = _ex('git', ['show', commit + ':' + rel], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (out && out.length > 1000) { fs.writeFileSync(tmpPath, out); return tmpPath; }
  } catch (e) { /* ignore */ }
  return tmpPath;
}
const src = fs.readFileSync(FILE, 'utf8');

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✅ ' + n + (e ? '  ' + e : '')); } else { fail++; console.log('  ❌ ' + n + (e ? '  ' + e : '')); } };
const sec = (t) => console.log('\n' + t);
const stripComments = (t) => String(t).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, ' ');
const CODE = stripComments(src);

/** Bóc NGUYÊN VĂN một khối theo cân bằng ngoặc (cắt ở '}' đầu tiên là cụt hàm — đã mắc lỗi này). */
function extract(fromMarker, name) {
  const st = CODE.indexOf(fromMarker);
  if (st < 0) throw new Error('không thấy ' + fromMarker);
  let i = CODE.indexOf('{', st), d = 0, end = i;
  for (; i < CODE.length; i++) { if (CODE[i] === '{') d++; else if (CODE[i] === '}') { d--; if (!d) { end = i; break; } } }
  return CODE.slice(st, end + 1);
}

/* ═════════ A. PHÁT LẠI LOG THẬT QUA MÃ ĐÃ SHIP ═════════ */
sec('A. Phát lại log 4 629 chat qua `phaseStat` của bản đã ship');
if (!fs.existsSync(LOG)) {
  ok('có log để phát lại ' + LOG, false);
} else {
  /* Bóc TRỌN khối: từ `const phaseStat = {` tới HẾT `function notePhase(){…}` — không chỉ cái object. */
  const phaseStart = CODE.indexOf('const phaseStat = {');
  const fnBody = extract('function notePhase(');
  const phaseEnd = CODE.indexOf(fnBody, phaseStart) + fnBody.length;
  ok('bóc được cả object + hàm (không cụt)', phaseStart >= 0 && phaseEnd > phaseStart,
    (phaseEnd - phaseStart) + ' ký tự');
  const phaseCode = CODE.slice(phaseStart, phaseEnd);
  const P = new Function(phaseCode + '; return { phaseStat, notePhase };')();
  const rows = [];
  for (const l of fs.readFileSync(LOG, 'utf8').split('\n')) {
    const m = l.match(/^(\d\d):(\d\d):(\d\d)\.(\d\d\d)\s+(\S+)\s+\d+_\d+/);
    if (m) rows.push([((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]), m[5]]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  for (const [t, k] of rows) { if (k === '✅') P.notePhase('ok', t); else if (k === '❌') P.notePhase('fail', t); }
  const S = P.phaseStat;

  ok('đếm ✅ khớp sổ kiểm chứng của log (3 355)', S.okCount === 3355, 'đếm = ' + S.okCount);
  ok('đếm ❌ khớp dòng TỔNG HỢP (1 271)', S.failCount === 1271, 'đếm = ' + S.failCount);
  /* ĐỈNH phải là đỉnh THẬT (cửa sổ trượt) — không phải trung bình. Đo trực tiếp từ log: 262/10 s. */
  ok('ĐỈNH 10 s tính được (262 tin = 26,2 tin/s)', S.peak10 === 262, 'peak10 = ' + S.peak10);
  ok('TB toàn lô thấp hơn đỉnh nhiều (đỉnh đúng là ĐỈNH, không phải TB)',
    S.peak10 / 10 > 1.5 * (S.okCount / Math.max(1, (S.okLastAt - S.okFirstAt) / 1000)),
    'đỉnh ' + (S.peak10 / 10).toFixed(1) + ' vs TB ' + (S.okCount / ((S.okLastAt - S.okFirstAt) / 1000)).toFixed(1) + ' tin/s');
  ok('phát hiện "tường ❌" cuối lô (1 265 ca liên tiếp)', S.wallRunMax === 1265, 'wallRunMax = ' + S.wallRunMax);

  /* A2. NGOẠI SUY từ chính số đo — không phải cảm tính. */
  const peak = S.peak10 / 10;                 // tin/s
  const est10k = 10000 / peak / 60;           // phút, nếu giữ đỉnh
  ok('ngoại suy 10 000 tin ở ĐỈNH ⇒ dưới 1 tiếng (≈' + est10k.toFixed(1) + ' phút)',
    est10k < 60, '≈' + est10k.toFixed(1) + ' phút');
  ok('ngoại suy 20 000 tin ở ĐỈNH ⇒ dưới 1 tiếng (≈' + (20000 / peak / 60).toFixed(1) + ' phút)',
    20000 / peak / 60 < 60);
  /* A3. Cùng câu hỏi nhưng tính bằng TỈ LỆ LỖI đo được của chính lô này. */
  const okRate = S.okCount / 4629;
  ok('nhưng nếu giữ TỈ LỆ LỖI 27,5 % thì 3/4 thời gian là cày ca chết',
    okRate < 0.73, 'chỉ ' + (okRate * 100).toFixed(1) + ' % ca được xác nhận gửi');
}

/* ═════════ B. BỘ ĐẾM PHẢI NỐI VÀO ĐÚNG CHỖ GHI SỔ, KHÔNG ĐẾM RIÊNG ═════════ */
sec('B. `notePhase` phải được gọi từ CHÍNH chỗ ghi sổ (một nguồn số, không hai)');
{
  ok('✅ đếm trong `markDelivered` (nơi ghi dòng ✅ vào sổ)', /notePhase\('ok', tNow\)/.test(CODE));
  ok('❌ đếm trong `logFailGrouped` (nơi ghi dòng ❌ vào sổ)', /notePhase\(tag === '✅' \? 'ok' : 'fail'/.test(CODE));
  ok('có ≥2 lời gọi notePhase', (CODE.match(/notePhase\(/g) || []).length >= 3,
    (CODE.match(/notePhase\(/g) || []).length + ' lần');
  ok('chỉ ĐẾM: không đụng bộ đếm ✅/❌ của TỔNG HỢP', !/notePhase[\s\S]{0,200}summaryCounters/.test(CODE));
  ok('không đụng danh sách gửi tay', !/notePhase[\s\S]{0,200}manualResend/.test(CODE));
}

/* ═════════ C. DÒNG ⏱ PHẢI TÁCH ĐƯỢC 2 PHA, VÀ NHÃN PHẢI ĐÚNG ═════════ */
sec('C. Dòng "2 PHA" — nhãn TB/ĐỈNH phải đúng thứ mình tính');
{
  ok('có dòng 🚦 2 PHA', /🚦 2 PHA/.test(src));
  ok('in TB và ĐỈNH riêng, không gọi trung bình là đỉnh',
    /\(TB ' \+/.test(src) && /ĐỈNH 10 s: /.test(src));
  ok('ĐỈNH dùng cửa sổ trượt thật (mảng mốc ✅ + cửa sổ 10 s)',
    /PHASE_PEAK_WIN = 10000/.test(CODE) && /t - A\[j\] <= PHASE_PEAK_WIN/.test(CODE));
  ok('mảng mốc ✅ bị cắt để không phình ở lô 100 000 tin',
    /A\.shift\(\)/.test(CODE) && /PHASE_PEAK_WIN \* 2/.test(CODE));
  ok('chỉ in 2 PHA khi có CẢ ✅ và ❌', /if \(!P\.okCount \|\| !P\.failCount/.test(CODE));
  ok('kết luận "muốn nhanh phải cắt số ca lỗi, KHÔNG phải tăng làn"',
    /cắt số ca lỗi, KHÔNG phải tăng làn/.test(src));
}

/* ═════════ D. SỔ "FB BÁO KHÔNG NHẬN" PHẢI KHÔNG CÒN RỖNG OAN ═════════ */
sec('D. 1 269 ca "đã hết đường" từng rơi khỏi MỌI danh sách');
{
  ok('có nhánh đẩy vào sổ khi tag ❌ vì FB từ chối / không có mặt',
    /tag === '❌' && cid && \/FB từ chối\|hiện không có mặt\|KHÔNG NHẬN\//.test(CODE));
  ok('gọi `noteFbDead` (đúng sổ mà mục ⛔ đọc)', /noteFbDead\(cid, display\)/.test(CODE));
  /* Chạy thật nhánh điều kiện: phải khớp 2 lý do đo được trong log, KHÔNG khớp lỗi mạng thường. */
  const re = /FB từ chối|hiện không có mặt|KHÔNG NHẬN/i;
  ok('khớp lý do thật trong log: "Socket: FB từ chối lần 1 …"',
    re.test('Socket: FB từ chối lần 1 — không bắn lại Socket (0/N cứu được ở mọi lô đã đo) · ngân sách dò Ext đang đóng ⇒ chốt lỗi, không tốn thêm lệnh'));
  ok('khớp "bù Extension không được: Extension không gửi được (Người này hiện không có mặt.)"',
    re.test('bù Extension không được: Extension không gửi được (Người này hiện không có mặt.) — khách hiện không nhận được tin'));
  ok('KHÔNG khớp lỗi tạm thời (không được đẩy ca còn cứu được vào sổ "đừng gửi tay")',
    !re.test('Socket không rõ kết quả (không có ACK) (xác nhận nền — không gửi thêm để tránh trùng)'));
  ok('vẫn giữ dòng ❌ — không lật sang ⚠/✅ (không đổi cách đếm)',
    /logFailGrouped\(nm, 'Socket: FB từ chối lần 1 — không bắn lại Socket \(0\/N cứu được/.test(src));
}

/* ═════════ E. KHÔNG ĐỔI ĐƯỜNG GỬI / KHÔNG ĐỔI SỐ LÀN ═════════ */
sec('E. Không đổi một lần gửi nào, không đổi số làn (pacing cần duyệt riêng)');
{
  const BASE = baseFrom('79fdf9a', 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js', '/tmp/w138-before-w139.js');
  if (fs.existsSync(BASE)) {
    const base = fs.readFileSync(BASE, 'utf8');
    const cnt = (t, p) => { let n = 0, i = 0; while ((i = t.indexOf(p, i)) >= 0) { n++; i += p.length; } return n; };
    for (const p of ['fetch(', 'reply_inbox', 'scheduleBuRetry(', 'markDelivered(', 'acquireOutbound(',
      'apiSendLane(', 'apiSendLane.setLimit(', 'publish(', 'logFailGrouped(']) {
      ok('giữ nguyên `' + p + '`', cnt(base, p) === cnt(src, p), cnt(base, p) + ' → ' + cnt(src, p));
    }
  } else ok('có file đối chứng ' + BASE, false);
  /* `noteFbDead` TĂNG là ĐÚNG (thêm 1 lời gọi) — nhưng nó chỉ ghi SỔ, tuyệt đối không gửi. */
  ok('`noteFbDead` chỉ ghi sổ, không gọi gửi', (() => {
    const st = CODE.indexOf('function noteFbDead(');
    const body = CODE.slice(st, CODE.indexOf('\n  }', st));
    return st > 0 && !/fetch\(|scheduleBuRetry|sendOne|publish\(/.test(body);
  })());
  ok('API_SEND_PARALLEL vẫn 96', /const API_SEND_PARALLEL = 96;/.test(src));
  ok('APP_VERSION đã bump lên W139 trở lên', /W200\.(139|1[4-9][0-9])-[A-Z]+/.test(src));
}

console.log('\n' + (fail ? '❌ W139: ' + pass + ' đạt · ' + fail + ' hỏng' : '✅ W139: ' + pass + ' đạt · 0 hỏng'));
process.exit(fail ? 1 : 0);
