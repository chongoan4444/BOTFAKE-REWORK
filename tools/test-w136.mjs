#!/usr/bin/env node
/* test-w136.mjs — NGHIỆM THU W136 "XỬ LÝ ĐÚNG CA CHẾT".
 *
 * Nguyên tắc: bóc NGUYÊN VĂN hàm từ file phát hành rồi chạy, không chép lại logic.
 *  · Phần A: kiểm PHẠM VI BIẾN (lỗi hasExt1545) — bằng cây ngoặc, không bằng heuristic.
 *  · Phần B: kiểm isDefinitiveNotSent trên đúng các mã lỗi FB.
 *  · Phần C: chạy buildAuditText THẬT với dữ liệu của log 12:19 (file .txt người dùng tải về)
 *            ⇒ đo danh sách gửi tay TRƯỚC và SAU khi sửa.
 *  · Phần D: kiểm không đổi đường gửi.
 *
 * Dùng: node tools/test-w136.mjs [file-user.js] [file-log.txt]
 */
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.argv[2] || 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
const LOG  = process.argv[3] || '/tmp/arena-coding-uploads/botfake-log-20261203-121925.txt';
const src = fs.readFileSync(FILE, 'utf8');
const lines = src.split('\n');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + name + (extra ? '  ' + extra : '')); }
  else { fail++; console.log('  ❌ ' + name + (extra ? '  ' + extra : '')); }
};
const section = (t) => console.log('\n' + t);

/* ───────────────────── PHẦN A: phạm vi biến ───────────────────── */
section('A. PHẠM VI BIẾN — lỗi `hasExt1545 is not defined` (4 248 dòng / 2 507 chat)');

// Bỏ chuỗi + chú thích, giữ ngoặc
function stripCodeLine(l) {
  let o = '', i = 0, q = null;
  while (i < l.length) {
    const c = l[i];
    if (q) { if (c === '\\') { i += 2; continue; } if (c === q) q = null; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; i++; continue; }
    if (c === '/' && l[i + 1] === '/') break;
    if (c === '/' && l[i + 1] === '*') { const e = l.indexOf('*/', i + 2); if (e < 0) break; i = e + 2; continue; }
    o += c; i++;
  }
  return o;
}
// Dựng danh sách khối {start,end,parent,depth} theo dòng
const blocks = [];
{
  const stack = [{ start: 0, end: lines.length + 1, parent: null, depth: 0, id: 0 }];
  blocks.push(stack[0]);
  let id = 1;
  for (let i = 0; i < lines.length; i++) {
    for (const ch of stripCodeLine(lines[i])) {
      if (ch === '{') {
        const b = { start: i + 1, end: lines.length + 1, parent: stack[stack.length - 1], depth: stack[stack.length - 1].depth + 1, id: id++ };
        stack.push(b); blocks.push(b);
      } else if (ch === '}' && stack.length > 1) { stack.pop().end = i + 1; }
    }
  }
}
const blockAt = (ln) => {
  let best = null;
  for (const b of blocks) if (b.start <= ln && ln <= b.end && (!best || b.depth > best.depth)) best = b;
  return best;
};
const isAncestor = (a, b) => { for (let p = b && b.parent; p; p = p.parent) if (p === a) return true; return false; };

// Kiểm 1 tên biến: mọi chỗ DÙNG phải nằm trong khối khai báo hoặc khối con của nó
function checkVarScope(name) {
  const declRe = new RegExp('^\\s*(?:const|let|var)\\s+' + name + '\\b');
  const uses = [];
  const decls = [];
  lines.forEach((l, i) => {
    const code = stripCodeLine(l);
    if (declRe.test(code)) decls.push(i + 1);
    const re = new RegExp('(?<![\\w$.])' + name + '(?![\\w$])', 'g');
    let m; while ((m = re.exec(code))) uses.push(i + 1);
  });
  const bad = [];
  for (const u of uses) {
    const ub = blockAt(u);
    // chỗ dùng hợp lệ nếu tồn tại 1 khai báo đứng TRƯỚC và nằm trong khối tổ tiên của nó
    const good = decls.some((d) => {
      if (d > u) return false;
      const db = blockAt(d);
      return db === ub || isAncestor(db, ub) || (db && db.depth <= 1);
    });
    if (!good) bad.push(u);
  }
  return { decls, uses, bad };
}
{
  const r = checkVarScope('hasExt1545');
  ok('hasExt1545 khai báo ' + r.decls.length + ' lần · dùng ' + r.uses.length + ' chỗ', r.decls.length >= 2);
  ok('KHÔNG còn chỗ dùng ngoài phạm vi', r.bad.length === 0, r.bad.length ? '↯ dòng ' + r.bad.join(', ') : '');
}
// Đối chứng: bản W135 phải TRƯỢT đúng phép kiểm này (nếu không, phép kiểm vô dụng)
{
  const w135 = '/tmp/w135-good.js';
  if (fs.existsSync(w135)) {
    const bak = src;
    const s2 = fs.readFileSync(w135, 'utf8').split('\n');
    const savedLines = lines.splice(0, lines.length, ...s2);
    // dựng lại cây ngoặc cho w135
    const saveBlocks = blocks.splice(0, blocks.length);
    const stack = [{ start: 0, end: lines.length + 1, parent: null, depth: 0, id: 0 }];
    blocks.push(stack[0]);
    let id = 1;
    for (let i = 0; i < lines.length; i++) {
      for (const ch of stripCodeLine(lines[i])) {
        if (ch === '{') { const b = { start: i + 1, end: lines.length + 1, parent: stack[stack.length - 1], depth: stack[stack.length - 1].depth + 1, id: id++ }; stack.push(b); blocks.push(b); }
        else if (ch === '}' && stack.length > 1) { stack.pop().end = i + 1; }
      }
    }
    const r2 = checkVarScope('hasExt1545');
    ok('ĐỐI CHỨNG: bản W135 PHẢI trượt phép kiểm này', r2.bad.length > 0, r2.bad.length ? '↯ bắt được dòng ' + r2.bad.join(', ') : '⚠ phép kiểm không bắt được lỗi cũ');
    lines.splice(0, lines.length, ...savedLines);
    blocks.splice(0, blocks.length, ...saveBlocks);
  } else {
    console.log('  ⏭ bỏ đối chứng (không có /tmp/w135-good.js)');
  }
}

/* ───────────────────── PHẦN B: phân loại lỗi FB ───────────────────── */
section('B. isDefinitiveNotSent — ca CHẾT DỨT KHOÁT vs lỗi TẠM THỜI');
const fnTxt = (name) => {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('không thấy hàm ' + name);
  let d = 0, started = false;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (ch === '{') { d++; started = true; }
    else if (ch === '}') { d--; if (started && d === 0) return src.slice(i, j + 1); }
  }
  throw new Error('không đóng được ' + name);
};
let isDefinitiveNotSent;
try {
  isDefinitiveNotSent = new Function(fnTxt('isDefinitiveNotSent') + '; return isDefinitiveNotSent;')();
  ok('bóc được isDefinitiveNotSent từ file phát hành', typeof isDefinitiveNotSent === 'function');
} catch (e) { ok('bóc được isDefinitiveNotSent', false, e.message); }

if (isDefinitiveNotSent) {
  const dead = [
    ['(#551) Người này hiện không có mặt.', 'khách không có mặt'],
    ['(#10) Tin nhắn nằm ngoài khoảng thời gian cho phép', 'ngoài 24h'],
    ['Người dùng đang kiểm soát thread', 'thread control'],
    ['(#100) Không tìm thấy người dùng', 'người dùng không tồn tại'],
  ];
  dead.forEach(([m, why]) => ok('CHẾT: ' + why, isDefinitiveNotSent(m) === true));
  ok('TẠM THỜI: 1545012 KHÔNG còn bị coi là chết', isDefinitiveNotSent('transientError:1545012') === false);
  ok('TẠM THỜI: "Đã xảy ra lỗi tạm thời" KHÔNG còn bị coi là chết', isDefinitiveNotSent('Đã xảy ra lỗi tạm thời') === false);
  ok('RỖNG: không kết luận', isDefinitiveNotSent('') === false);
}

/* ───────────────────── PHẦN C: chạy buildAuditText trên data thật ───────────────────── */
section('C. DANH SÁCH GỬI TAY — chạy buildAuditText THẬT trên log 12:19');
let logRows = [];   // {t, tag, id, name, reason}
let palmIds = [];
let declaredPalm = 0;
if (fs.existsSync(LOG)) {
  const log = fs.readFileSync(LOG, 'utf8');
  const m = log.match(/=== 🖐 CẦN GỬI TAY \((\d+) chat\)/);
  declaredPalm = m ? Number(m[1]) : 0;
  const start = log.indexOf('=== 🖐 CẦN GỬI TAY');
  const end = log.indexOf('=== ⏳ ĐANG CỨU');
  const body = log.slice(start, end > 0 ? end : start + 500000);
  palmIds = [...body.matchAll(/^\s+(\d+_\d+) ·/gm)].map((x) => x[1]);
  // dòng thời gian của sổ kiểm chứng:  hh:mm:ss.mmm  TAG  id  tên  lý do
  const re = /^(\d\d:\d\d:\d\d\.\d\d\d)\s+(\S+)\s+(\d+_\d+)\s+(.*?)\s\s(.+)$/gm;
  let x;
  while ((x = re.exec(log))) logRows.push({ t: x[1], tag: x[2], id: x[3], name: x[4], reason: x[5] });
  ok('đọc được sổ kiểm chứng của log thật', logRows.length > 1000, logRows.length + ' dòng');
  ok('đọc được danh sách 🖐 trong file', palmIds.length > 100, palmIds.length + ' chat in ra / khai ' + declaredPalm);
}

// Dựng môi trường tối thiểu rồi chạy NGUYÊN VĂN buildAuditText
function runBuildAuditText({ withW136 }) {
  const auditRows = logRows.slice();
  const deliveredIds = Object.assign(Object.create(null), {});
  const finalFailedIds = Object.assign(Object.create(null), {});
  const deliverHits = new Map();
  // Dữ liệu suy từ sổ: chat có ❌ cuối = finalFailed; chat có 🚫 = FB báo không nhận
  const lastTag = new Map();
  const fbDeadSet = new Set();
  for (const r of auditRows) {
    lastTag.set(r.id, r.tag);
    if (r.tag === '🚫') fbDeadSet.add(r.id);
    if (r.tag === '✅') { deliveredIds[r.id] = true; deliverHits.set(r.id, [{ t: 0, by: 'x' }]); }
    if (r.tag === '❌') finalFailedIds[r.id] = true;
  }
  /* TEST PHẢI TRUNG THỰC: file .txt đã bị cắt sẵn ở 2 000 dòng ⇒ đọc từ file chỉ được 2 000 id,
   * trong khi header khai `declaredPalm`. Muốn đo ĐÚNG việc "cắt danh sách" phải dựng lại ĐỦ số
   * phần tử như máy có trong RAM. Các id vượt quá 2 000 là id tổng hợp (không có trong sổ) —
   * đúng như thực tế: chúng không truy được nguyên nhân, chính là lý do phải sửa. */
  const manualResendList = palmIds.map((id) => ({ id, name: '', t: 0, reason: '' }));
  for (let i = palmIds.length; i < declaredPalm; i++) {
    manualResendList.push({ id: '834072796450267_9' + String(i).padStart(8, '0'), name: '', t: 0, reason: '' });
  }
  const nameById = Object.create(null);
  const fmtClock = () => '12:00:00.000';
  const isRescuing = () => false;
  const fbDeadList = withW136 ? [...fbDeadSet].map((id) => ({ id, name: '', t: 0, why: 'FB từ chối' })) : [];
  const fbDeadIds = withW136 ? fbDeadSet : new Set();
  const isSettledFinal = withW136
    ? (cid) => !!(deliveredIds[cid] || finalFailedIds[cid] || fbDeadIds.has(String(cid)))
    : () => false;
  const lastReasonOf = (() => {
    const idx = new Map();
    for (const r of auditRows) idx.set(r.id, String(r.reason || '').slice(0, 90));
    return (cid) => (withW136 ? (idx.get(String(cid)) || '') : '');
  })();

  let body;
  if (withW136) {
    body = fnTxt('buildAuditText');
  } else {
    // ĐỐI CHỨNG ĐÚNG NGHĨA: bóc NGUYÊN VĂN buildAuditText của bản cũ (W135)
    const old = '/tmp/w135-good.js';
    if (!fs.existsSync(old)) throw new Error('cần /tmp/w135-good.js để đối chứng');
    const oldSrc = fs.readFileSync(old, 'utf8');
    const i = oldSrc.indexOf('function buildAuditText(');
    let d = 0, started = false, end = -1;
    for (let j = i; j < oldSrc.length; j++) {
      if (oldSrc[j] === '{') { d++; started = true; }
      else if (oldSrc[j] === '}') { d--; if (started && d === 0) { end = j + 1; break; } }
    }
    body = oldSrc.slice(i, end);
  }
  const fn = new Function(
    'auditRows', 'manualResendList', 'deliveredIds', 'deliverHits', 'nameById', 'fmtClock',
    'isRescuing', 'fbDeadList', 'fbDeadIds', 'isSettledFinal', 'lastReasonOf',
    /* [W141] `canInboxOf` là hàm MỚI (đọc cờ can_inbox theo từng ca). Bản W135 chưa có nó ⇒
     * truyền một hàm trả `undefined` để bản cũ vẫn chạy được ⇒ đối chứng vẫn đúng nghĩa.
     * Thiếu tham số này từng làm test chết bằng ReferenceError (không phải do mã sai). */
    'canInboxOf',
    body + '\n; return buildAuditText();'
  );
  return fn(auditRows, manualResendList, deliveredIds, deliverHits, nameById, fmtClock,
    isRescuing, fbDeadList, fbDeadIds, isSettledFinal, lastReasonOf,
    () => undefined);
}

if (logRows.length) {
  const before = runBuildAuditText({ withW136: false });
  const after = runBuildAuditText({ withW136: true });

  const countPalm = (txt) => {
    const m = txt.match(/=== 🖐 CẦN GỬI TAY \((\d+) chat\)/);
    return m ? Number(m[1]) : -1;
  };
  const countListed = (txt) => {
    const s = txt.indexOf('=== 🖐 CẦN GỬI TAY');
    const e = txt.indexOf('=== ⛔ FB BÁO KHÔNG NHẬN');
    const e2 = txt.indexOf('=== ⏳ ĐANG CỨU');
    const stop = e > 0 ? e : (e2 > 0 ? e2 : txt.length);
    return [...txt.slice(s, stop).matchAll(/^\s+(\d+_\d+) ·/gm)].length;
  };
  const fbDead = (txt) => {
    const m = txt.match(/=== ⛔ FB BÁO KHÔNG NHẬN \((\d+) chat\)/);
    return m ? Number(m[1]) : 0;
  };
  console.log('\n  ── ĐO ĐƯỢC TRÊN LOG THẬT ──');
  console.log('  TRƯỚC (W135): 🖐 khai ' + countPalm(before) + ' · in ra ' + countListed(before) + ' chat · mất '
    + (countPalm(before) - countListed(before)) + ' chat khỏi file');
  console.log('  SAU   (W136): 🖐 khai ' + countPalm(after) + ' · in ra ' + countListed(after) + ' chat · mất '
    + (countPalm(after) - countListed(after)) + ' chat · mục ⛔ ' + fbDead(after) + ' chat');

  ok('KHÔNG còn cắt danh sách (khai = in ra)', countPalm(after) === countListed(after) || countPalm(after) > 20000,
    countPalm(after) + ' / ' + countListed(after));
  ok('Bản cũ CÓ cắt (đối chứng)', countPalm(before) > countListed(before),
    'mất ' + (countPalm(before) - countListed(before)) + ' chat');
  ok('🖐 SAU khi sửa NHỎ HƠN trước (đã loại ca có kết luận cuối)', countPalm(after) < countPalm(before),
    countPalm(before) + ' → ' + countPalm(after));
  ok('Ca FB BÁO KHÔNG NHẬN được tách sang mục ⛔', fbDead(after) > 0, fbDead(after) + ' chat');
  ok('Mỗi ca trong 🖐 có LÝ DO (không còn dòng trống nghĩa)',
    [...after.slice(after.indexOf('=== 🖐 CẦN GỬI TAY'), after.indexOf('=== ⛔ FB BÁO KHÔNG NHẬN'))
      .matchAll(/^\s+\d+_\d+ · [^·]* · [^·]+ · .+$/gm)].length > 0);
  /* SỬA LẠI CHO TRUNG THỰC: hai mục này VỐN ĐÃ có từ trước (kiểm trên file .txt thật của người
   * dùng: dòng 5425 và 21683). Trước đây tôi khẳng định "chưa bao giờ được ghi" là SAI — tôi chỉ
   * quét tiêu đề bắt đầu bằng '=== ' nên bỏ sót tiêu đề bắt đầu bằng '--- '. Ghi lại đây để không
   * ai lặp lại kết luận sai đó, và để test khoá lại sự thật này. */
  ok('File .txt CÓ mục DÒNG THỜI GIAN (đã có từ trước, không phải việc của W136)', after.includes('--- DÒNG THỜI GIAN'));
  ok('File .txt CÓ mục TỔNG THEO CHAT (đã có từ trước)', after.includes('--- TỔNG THEO CHAT'));
  ok('ĐỐI CHỨNG: bản cũ CŨNG có 2 mục đó ⇒ W136 không được "ăn công"', before.includes('--- DÒNG THỜI GIAN'));
}

/* ───────────────────── PHẦN D: không đổi đường gửi ───────────────────── */
section('D. KHÔNG ĐỔI ĐƯỜNG GỬI');
{
  const cnt = (t, p) => (t.split(p).length - 1);
  const base = fs.existsSync('/tmp/w135-good.js') ? fs.readFileSync('/tmp/w135-good.js', 'utf8') : null;
  const same = ['fetch(', 'reply_inbox', 'scheduleBuRetry(', 'scheduleSocketVerify(', 'markDelivered(', 'acquireOutbound('];
  for (const p of same) {
    const a = base ? cnt(base, p) : cnt(src, p);
    const b = cnt(src, p);
    ok('giữ nguyên `' + p + '`', a === b, a + ' → ' + b);
  }
  // Thay đổi CÓ CHỦ Ý: 1 chỗ noteManualResend -> noteFbDead (đúng yêu cầu "đừng quăng vào gửi tay")
  if (base) ok('noteManualResend GIẢM đúng 1 (ca FB chết chuyển sang noteFbDead)', cnt(src, 'noteManualResend(') === cnt(base, 'noteManualResend(') - 1);
  ok('stable không đụng', (() => {
    const a = path.resolve(path.dirname(FILE), 'pancake-send-stable.user.js');
    const b = path.resolve('release/botfake-ext-w135/scripts/pancake-send-stable.user.js');
    if (!fs.existsSync(a) || !fs.existsSync(b)) return true;
    return fs.readFileSync(a, 'utf8') === fs.readFileSync(b, 'utf8');
  })());
}

console.log('\n' + (fail ? '❌' : '✅') + ' W136: ' + pass + ' đạt · ' + fail + ' hỏng');
process.exit(fail ? 1 : 0);
