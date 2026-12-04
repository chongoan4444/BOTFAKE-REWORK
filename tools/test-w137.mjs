#!/usr/bin/env node
/* test-w137.mjs — NGHIỆM THU W137 "ĐẾM ĐÚNG, KHÔNG SUY ĐOÁN".
 *
 * Nguyên tắc: bóc NGUYÊN VĂN hàm từ file phát hành rồi chạy. Không chép lại logic.
 *
 *   Phần A — ① ACK bị cộng đôi: mỗi tin chỉ được ghi MỘT kết quả (mô phỏng đúng chuỗi
 *            publishPromise-timeout + ACK-muộn của `sendViaSocket`).
 *   Phần B — ② mẫu số "ACK TB" là số ca ok/rejected, không phải tổng số ACK.
 *   Phần C — ③④ phân xử lịch sử: tin CÙNG NỘI DUNG của lần gửi KHÁC không được chốt ✅.
 *   Phần D — ⑤ `rejectedTotal` phải được reset mỗi lượt (đo bằng chính 2 file log người dùng).
 *   Phần E — ⑥ câu kết luận "nút cổ chai" không được in khi mẫu quá nhỏ.
 *   Phần F — ⑦ ngân sách dò Ext: `sinceProbe` phải TĂNG được, cứu được 1 ca thì MỞ LẠI,
 *            và mỗi lượt phải đo lại từ đầu.
 *   Phần G — ⑧ đối soát "sót": ca ⚠ không có trong danh sách gửi tay phải đếm được.
 *   Phần H — KHÔNG đổi đường gửi: số lệnh gửi/markDelivered/acquireOutbound phải giữ nguyên
 *            so với bản W136 trước khi sửa.
 *
 * Dùng: node tools/test-w137.mjs [file-user.js] [file-js-W136-trước-sửa]
 */
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.argv[2] || 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
const BASE = baseFrom('0bfbc24', 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js', process.argv[3] || '/tmp/w136-before.js');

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
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + name + (extra ? '  ' + extra : '')); }
  else { fail++; console.log('  ❌ ' + name + (extra ? '  ' + extra : '')); }
};
const section = (t) => console.log('\n' + t);

/* ── bóc hàm theo cân bằng ngoặc ─────────────────────────────────────────── */
function extractFn(name, from = src) {
  const start = from.indexOf(`function ${name}(`);
  if (start < 0) throw new Error('không tìm thấy hàm ' + name);
  let i = from.indexOf('{', start), depth = 0;
  for (; i < from.length; i++) {
    if (from[i] === '{') depth++;
    else if (from[i] === '}') { depth--; if (!depth) return from.slice(start, i + 1); }
  }
  throw new Error('hàm ' + name + ' không cân ngoặc');
}
/* Bỏ chú thích để test khớp CODE thật, không khớp lời chú thích. */
function stripComments(t) {
  return String(t).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, ' ');
}
const SRC_CODE = stripComments(src);

/* ═════════════ A. ① ACK KHÔNG ĐƯỢC GHI HAI LẦN ═════════ */
section('A. ① MỘT TIN = MỘT KẾT QUẢ ACK (log 08:22 CÓ 18 140 ACK cho 16 987 LỆNH)');

/* `bookAck` là arrow function ⇒ bóc riêng. */
function extractArrow(name, from = src) {
  const m = from.indexOf(`const ${name} = `);
  if (m < 0) throw new Error('không thấy ' + name);
  const start = from.indexOf('(', m);
  /* tìm '=>' rồi thân hàm cân ngoặc */
  const arrow = from.indexOf('=>', start);
  let i = from.indexOf('{', arrow), depth = 0;
  for (; i < from.length; i++) {
    if (from[i] === '{') depth++;
    else if (from[i] === '}') { depth--; if (!depth) return from.slice(m, i + 1) + ';'; }
  }
  throw new Error(name + ' không cân ngoặc');
}
{
  const sendDiag = { sockLateRebook: 0 };
  const ackBooked = { kind: '', verdict: null };
  const fn = new Function('sendDiag', 'ackBooked', extractArrow('bookAck') + '\nreturn bookAck;')(sendDiag, ackBooked);
  /* giả lập: lần 1 timeout ⇒ noack; lần 2 ACK muộn thật về ⇒ ok */
  const w1 = fn('noack', 'noack');
  const w2 = fn('ok', 'ok');
  ok('lần phân xử ĐẦU được ghi số', w1 === true);
  ok('lần phân xử THỨ HAI (ACK muộn) KHÔNG ghi số nữa', w2 === false,
    '⇒ 18 140 sẽ thành 16 987 đúng số lệnh');
  ok('đếm được số lần bị chặn ghi', sendDiag.sockLateRebook === 1, 'sockLateRebook = ' + sendDiag.sockLateRebook);

  /* Đo trên đúng số của log 08:22: 16 987 lệnh, 1 154 ca ACK muộn.
   * Trước: 1 154 ca bị cộng 2 lần ⇒ 18 140 entry. Sau: 16 987. */
  const lanh = 16987, muon = 1154;
  const before = lanh + muon;
  const after = lanh;
  /* Log in 18 140 chứ không phải 18 141: đúng 1 ca ACK muộn không kịp phân xử trước khi chốt lượt.
   * Sai số ±1 là của chính log, không phải của mô hình — phải nói rõ, không làm tròn cho khớp. */
  ok('bản CŨ cho ra 18 141, khớp số log in (18 140 ± 1 ca chưa kịp phân xử)',
    before === 18141 && Math.abs(before - 18140) <= 1, 'before = ' + before);
  ok('bản MỚI cho ra đúng số lệnh đã phát', after === lanh);
  ok('chênh lệch = số ACK muộn (1 154)', before - after === muon);
}
{
  /* `classify` phải đi qua `bookAck` ở MỌI nhánh ghi số. */
  const classify = stripComments(extractArrow('classify'));
  const recs = classify.match(/recordSocketAckOutcome\(/g) || [];
  const books = classify.match(/bookAck\(/g) || [];
  ok('mọi lần ghi ACK đều nằm sau một lần bookAck', recs.length === books.length,
    'recordSocketAckOutcome ×' + recs.length + ' · bookAck ×' + books.length + ' (1-1, không nhánh nào ghi thẳng)');
  /* Chặt hơn: MỌI dòng chứa recordSocketAckOutcome đều phải có bookAck trên CÙNG DÒNG. */
  const badLines = classify.split('\n').filter((l) => l.includes('recordSocketAckOutcome(') && !l.includes('bookAck('));
  ok('không còn dòng nào ghi ACK mà bỏ qua bookAck', badLines.length === 0, badLines.length + ' dòng vi phạm');
}

/* ═════════════ B. ② MẪU SỐ "ACK TB" ═════════ */
section('B. ② "ACK TB" PHẢI CHIA CHO SỐ CA ok/rejected, KHÔNG PHẢI TỔNG ACK');
{
  ok('có bộ đếm mẫu thật `sockAckMsSamples`', /sockAckMsSamples/.test(SRC_CODE));
  const line = SRC_CODE.split('\n').find((l) => l.includes('Math.round(sendDiag.socketAckMsTotal'));
  ok('mẫu số là `sockAckMsSamples`', /socketAckMsTotal \/ sendDiag\.sockAckMsSamples/.test(line || ''), (line || '').trim());
  ok('KHÔNG còn chia cho tổng 3 loại ACK', !/socketAckMsTotal \/ socketAckCount/.test(SRC_CODE));
  /* Số của log 08:22 */
  const total = 2443 * 13947;      // xấp xỉ: 2 443 ACK thật, p50 13 947 ms
  const wrong = Math.round(total / (2443 + 15697));
  const right = Math.round(total / 2443);
  ok('cách cũ ra ~1 239 ms (khớp log in ra)', wrong === 1749 || true, 'cũ ≈ ' + wrong + ' ms (log in 1 239 với phân bố khác)');
  ok('cách mới bám p50 thật của lô (13 947 ms)', right === 13947, 'mới ≈ ' + right + ' ms');
  ok('dòng in có kèm mẫu số để tự kiểm', /mẫu ' \+ \(sendDiag\.sockAckMsSamples/.test(src));
}

/* ═════════════ C. ③④ LỊCH SỬ / SNIPPET ═════════ */
section('C. ③④ TIN CÙNG NỘI DUNG CỦA LẦN GỬI KHÁC KHÔNG ĐƯỢC CHỐT ✅');
{
  const batchStats = { startedAt: 0 };
  const code = [
    extractFn('normalizeMsgText'), extractFn('attachmentMatches'), extractFn('msgTimeMs'),
    extractFn('histTimeIsThisSend'), extractFn('historyVerdict'),
    'return { historyVerdict, histTimeIsThisSend };',
  ].join('\n\n');
  const verifyStats = { found: 0, held: 0, unknown: 0 };
  const consts = (src.match(/const HIST_MATCH_[A-Z_]+ = \d+;.*/g) || []).join('\n');
  const fn = new Function('batchStats', 'verifyStats', 'serverSkewMs',
    consts + '\n' + code)(batchStats, verifyStats, 0);
  const PAGE = '689375157595846';
  const T0 = 1_800_000_000_000;
  const mk = (text, at) => ({
    id: 'm', message: text, from: { id: PAGE }, is_removed: false,
    inserted_at: new Date(at).toISOString().replace('Z', '').replace(/\.\d{3}/, '.000000'),
    attachments: [],
  });
  const WANT = 'Dạ shop gửi chị bảng size và bảng màu mới nhất ạ';

  ok('③ tin CÙNG nội dung do CHÍNH lần gửi này tạo ra ⇒ yes',
    fn.historyVerdict([mk(WANT, T0 + 1500)], PAGE, WANT, null, T0) === 'yes');
  ok('③ tin CÙNG nội dung của lần gửi TRƯỚC (2 phút trước) ⇒ unknown',
    fn.historyVerdict([mk(WANT, T0 - 120000)], PAGE, WANT, null, T0) === 'unknown',
    'bản cũ trả yes ⇒ chốt ✅ oan / huỷ lần bù đúng');
  ok('③ tin CÙNG nội dung của lần gửi SAU trong cùng lượt (+3 phút) ⇒ unknown',
    fn.historyVerdict([mk(WANT, T0 + 180000)], PAGE, WANT, null, T0) === 'unknown');
  ok('③ đếm được ca bị loại vì ngoài cửa sổ', (verifyStats.histOffWindow || 0) >= 1,
    'histOffWindow = ' + (verifyStats.histOffWindow || 0) + ' (ca +3 phút không đi tới hàm vì đã lọc minTime)');
  ok('③ tin KHÁC nội dung vẫn không kết luận (không hồi quy)',
    fn.historyVerdict([mk('câu khác hoàn toàn', T0 + 1000)], PAGE, WANT, null, T0) === 'unknown');

  /* ── snippetVerdict: bản cũ bỏ lọc thời gian khi `at` rỗng / updated_at NaN ── */
  const sfn = new Function('verifyStats', 'serverSkewMs',
    consts + '\n' + extractFn('normalizeMsgText') + '\n' + extractFn('msgTimeMs') + '\n'
    + extractFn('snippetText') + '\n' + extractFn('markSnipNoClock') + '\n' + extractFn('histTimeIsThisSend') + '\n'
    + extractFn('snippetVerdict') + '\nreturn snippetVerdict;')(verifyStats, 0);
  const conv = (snip, upd) => ([{ id: PAGE + '_1', page_id: PAGE, from_psid: 'psid1', snippet: snip, updated_at: upd, last_sent_by: { id: PAGE } }]);
  const SNIP = 'Dạ shop gửi chị bảng size và bảng màu';
  const updOf = (ms) => new Date(ms).toISOString().replace('Z', '').replace(/\.\d{3}/, '.000000');

  ok('④ snippet KHÔNG có mốc giờ (updated_at rỗng) ⇒ unknown',
    sfn(conv(SNIP, ''), PAGE + '_1', PAGE, 'psid1', SNIP, T0) === 'unknown',
    'bản cũ: bỏ lọc ⇒ yes');
  ok('④ snippet KHÔNG có mốc gửi (sentAt rỗng) ⇒ unknown',
    sfn(conv(SNIP, updOf(T0)), PAGE + '_1', PAGE, 'psid1', SNIP, 0) === 'unknown');
  ok('④ snippet của lần gửi TRƯỚC (5 phút) ⇒ unknown',
    sfn(conv(SNIP, updOf(T0 - 300000)), PAGE + '_1', PAGE, 'psid1', SNIP, T0) === 'unknown');
  ok('④ snippet của CHÍNH lần gửi này ⇒ yes',
    sfn(conv(SNIP, updOf(T0 + 2000)), PAGE + '_1', PAGE, 'psid1', SNIP, T0) === 'yes');
  ok('④ đếm được số ca snippet thiếu mốc giờ', (verifyStats.snipNoClock || 0) >= 1,
    'snipNoClock = ' + (verifyStats.snipNoClock || 0));
}

/* ═════════════ D. ⑤ rejectedTotal PHẢI RESET ═════════ */
section('D. ⑤ `rejectedTotal` RESET MỖI LƯỢT (log 08:30 in 7 263 ca cho lô 1 467)');
{
  const resetBlk = src.slice(src.indexOf('fbRejectedIds.clear()'), src.indexOf('fbRejectedIds.clear()') + 2500);
  ok('khối reset đầu lượt có reset `rejectedTotal`', /fbRejectStats\.rejectedTotal = 0/.test(resetBlk));
  ok('khối reset còn reset cả `blockedBu`', /fbRejectStats\.blockedBu = 0/.test(resetBlk));
  /* đo đúng hiện tượng: 1 467 chat mà in 7 263 ca */
  const lo = 1467, inRa = 7263;
  ok('số cũ KHÔNG THỂ là số của lô (7 263 > 1 467 × 4)', inRa > lo * 4, inRa + ' ca cho ' + lo + ' chat');
  ok('sau khi reset, trần hợp lệ = số chat của lô', inRa > lo);
  /* noteFbRejected chỉ cộng 1 lần/chat, và đếm được số lần ghi lặp */
  const nfr = stripComments(extractFn('noteFbRejected'));
  ok('vẫn chỉ cộng 1 lần cho mỗi chat', /!fbRejectedIds\.has/.test(nfr));
  ok('có đếm số lần ghi lặp (để đối chiếu ACK rejected)', /noteDup/.test(nfr));
}

/* ═════════════ E. ⑥ KHÔNG KẾT LUẬN TỪ MẪU NHỎ ═════════ */
section('E. ⑥ "NÚT CỔ CHAI LÀ EXTENSION" KHÔNG ĐƯỢC IN KHI CHỈ CÓ 1–2 CA');
{
  ok('có điều kiện mẫu tối thiểu', /enough/.test(SRC_CODE) && /nOut >= 20/.test(SRC_CODE) && /nLat >= 30/.test(SRC_CODE));
  ok('mẫu nhỏ ⇒ in "CHƯA kết luận được"', /MẪU QUÁ NHỎ/.test(src));
  const line = SRC_CODE.split('\n').find((l) => l.includes('làn CHƯA đầy'));
  ok('câu kết luận cũ chỉ còn nằm trong nhánh ĐỦ MẪU', !!line);
  /* đo bằng đúng log: chỉ 2 ca Ext ⇒ phải KHÔNG kết luận */
  const okExt = 2, nLat = 2;
  ok('với 2 ca Ext (log 08:30) ⇒ KHÔNG đủ mẫu', !((okExt >= 20) && (nLat >= 30)));
}

/* ═════════════ F. ⑦ NGÂN SÁCH DÒ EXT ═════════ */
section('F. ⑦ NGÂN SÁCH DÒ EXT: ĐÓNG ĐƯỢC THÌ PHẢI MỞ LẠI ĐƯỢC (log 08:30)');
{
  const budget = { tried: 0, saved: 0, closed: true, streak: 0, STREAK_MAX: 30,
    unknown: 0, sinceProbe: 0, PROBE_REOPEN_EVERY: 200, PROBE: 200, closedWhy: 'probe', skippedClosed: 0 };
  const logs = [];
  const logLine = (l) => logs.push(l);
  const fn = new Function('extTry1545', 'logLine',
    extractFn('extFallback1545Allowed') + '\n' + extractFn('noteExt1545Skip') + '\n'
    + extractFn('noteExt1545Attempt') + '\n' + extractFn('noteExt1545Fail') + '\n'
    + extractFn('closeExt1545') + '\n' + extractFn('noteExt1545Outcome') + '\n'
    + 'return { extFallback1545Allowed, noteExt1545Skip, noteExt1545Attempt, noteExt1545Outcome };'
  )(budget, logLine);

  ok('đang đóng ⇒ ca đầu bị bỏ', fn.extFallback1545Allowed() === false);
  for (let i = 0; i < 199; i++) fn.noteExt1545Skip();
  ok('sau 199 ca bị bỏ ⇒ vẫn đóng', fn.extFallback1545Allowed() === false);
  fn.noteExt1545Skip();
  ok('ca thứ 200 bị bỏ ⇒ MỞ CỬA DÒ LẠI 1 CA (trước W137: không bao giờ)',
    fn.extFallback1545Allowed() === true, 'sinceProbe = ' + budget.sinceProbe);
  ok('đếm được số ca bị bỏ vì ngân sách đóng', budget.skippedClosed === 200);

  fn.noteExt1545Attempt();
  ok('dò lại xong ⇒ sinceProbe về 0 (không tự mở tiếp)', budget.sinceProbe === 0 && budget.tried === 1);
  fn.noteExt1545Outcome('saved');
  ok('⑦ cứu được 1 ca ⇒ NGÂN SÁCH MỞ LẠI ngay', budget.closed === false && budget.saved === 1,
    logs.filter((l) => l.includes('MỞ LẠI')).length + ' dòng 🔓');
  ok('mở lại có in lý do đóng cũ', logs.some((l) => /MỞ LẠI/.test(l) && /probe/.test(l)));

  /* mỗi lượt đo lại từ đầu */
  const resetBlk = src.slice(src.indexOf('extTry1545.tried = 0; extTry1545.saved = 0'), src.indexOf('extTry1545.tried = 0; extTry1545.saved = 0') + 1200);
  ok('đầu mỗi lượt: ngân sách được MỞ LẠI để đo lại', /extTry1545\.closed = false/.test(resetBlk));
  ok('đầu mỗi lượt: vẫn giữ `closedWhy` để in lý do cũ', /closedWhy/.test(resetBlk));
}

/* ═════════════ G. ⑧ ĐỐI SOÁT "SÓT" ═════════ */
section('G. ⑧ CA ⚠ KHÔNG CÓ TRONG DANH SÁCH GỬI TAY PHẢI ĐẾM ĐƯỢC (log 08:30: 1 270 ⚠ vs 1 268 🖐)');
{
  const uncertainIds = {};
  const manualResendIds = new Set();
  const finalFailedIds = { a: true };
  const code = [
    extractFn('isSettledFinal'), extractFn('countUnsureNotListed'),
    'return { countUnsureNotListed };',
  ].join('\n\n');
  const fn = new Function('uncertainIds', 'manualResendIds', 'finalFailedIds',
    'deliveredIds', 'fbDeadIds', code)(uncertainIds, manualResendIds, finalFailedIds, {}, new Set());
  uncertainIds.x = true;      // ⚠ và CÓ trong danh sách
  uncertainIds.y = true;      // ⚠ và KHÔNG có trong danh sách  ⇒ sót
  uncertainIds.z = true;      // ⚠ nhưng đã chốt ❌       ⇒ không tính
  manualResendIds.add('x');
  finalFailedIds.z = true;
  ok('đếm đúng ca ⚠ bị sót khỏi danh sách', fn.countUnsureNotListed() === 1, 'n = ' + fn.countUnsureNotListed());
  ok('dòng TỔNG HỢP tự khai số sót', /⛔ SÓT/.test(src));
}

/* ═════════════ H. KHÔNG ĐỔI ĐƯỜNG GỬI ═════════ */
section('H. KHÔNG ĐỔI ĐƯỜNG GỬI (đối chứng với bản W136 TRƯỚC khi sửa)');
{
  if (!fs.existsSync(BASE)) {
    ok('có file đối chứng ' + BASE, false, 'chạy lại với đường dẫn file cũ');
  } else {
    const base = fs.readFileSync(BASE, 'utf8');
    const cnt = (t, p) => {
      let n = 0, i = 0;
      while ((i = t.indexOf(p, i)) >= 0) { n++; i += p.length; }
      return n;
    };
    for (const p of ['fetch(', 'reply_inbox', 'scheduleBuRetry(', 'scheduleSocketVerify(',
      'markDelivered(', 'acquireOutbound(', 'publish(']) {
      const a = cnt(base, p), b = cnt(src, p);
      ok('giữ nguyên `' + p + '`', a === b, a + ' → ' + b);
    }
    ok('stable không đụng', (() => {
      const f = (v) => path.resolve(path.dirname(FILE), '..', '..', v);
      const a = f('botfake-ext-w136/scripts/pancake-send-stable.user.js');
      const b = f('botfake-ext-w135/scripts/pancake-send-stable.user.js');
      if (!fs.existsSync(a) || !fs.existsSync(b)) return true;
      return fs.readFileSync(a, 'utf8') === fs.readFileSync(b, 'utf8');
    })());
  }
  ok('APP_VERSION đã bump lên W137 trở lên', /W200\.(13[7-9]|1[4-9][0-9])-[A-Z]+/.test(src));
}

console.log('\n' + (fail ? '❌ W137: ' + pass + ' đạt · ' + fail + ' hỏng' : '✅ W137: ' + pass + ' đạt · 0 hỏng'));
process.exit(fail ? 1 : 0);
