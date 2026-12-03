#!/usr/bin/env node
/* test-w132.mjs — kiểm bản vá W132 trên CHÍNH file đã phát hành (không kiểm bản sao).
 * Bài học W126: test chỉ kiểm "chuỗi có tồn tại" thì pass oan. Test này CHẠY điều kiện thật.
 */
import fs from 'node:fs';

const F = process.argv[2] || 'release/botfake-ext-w131/scripts/pancake-send-lite.user.js';
const src = fs.readFileSync(F, 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✅ ' + m); } else { fail++; console.log('  ❌ ' + m); } };

console.log('\n[W132] bản vá trên ' + F + '\n');

/* ── 1. CỔNG NO-GID: chạy ĐIỀU KIỆN THẬT lấy từ file ─────────────────── */
/* Lấy nguyên văn 2 điều kiện `if` của cổng, rồi cho chạy với ctx giả. */
const gateBlock = src.slice(src.indexOf('[W132] ═══ BỎ `shortNoGidWait`'), src.indexOf('ctx.gidGateSkipExt = false;\n        if (!ctx.gidDiscoveryState'));
ok(gateBlock.length > 200, 'tìm được khối cổng no-gid đã vá (' + gateBlock.length + ' ký tự)');

/* Lấy tới `) {` để chịu được NGOẶC LỒNG — nếu không, đột biến làm test CRASH thay vì
 * báo đỏ gọn (đã mắc đúng lỗi này ở lần chạy đột biến đầu). */
const conds = [...gateBlock.matchAll(/if \(isLargeBatch && httpOkNoGid && batchSettled && (.+?)\) \{/g)].map((m) => m[1].trim());
ok(conds.length === 2, 'có đúng 2 nhánh điều kiện (chặn / bỏ chặn oan): ' + JSON.stringify(conds));
ok(conds[0] === 'extFinderRespondedNoGid', 'nhánh CHẶN chỉ dựa trên extFinderRespondedNoGid (KHÔNG còn shortNoGidWait): ' + conds[0]);
ok(!/shortNoGidWait/.test(conds[0]), 'nhánh CHẶN không chứa shortNoGidWait');
ok(/shortNoGidWait/.test(conds[1] || ''), 'nhánh đoán cũ nay chỉ ĐẾM: ' + conds[1]);

/* Chạy thật: hàm quyết định dựng từ điều kiện vừa bóc, KHÔNG viết lại bằng tay. */
const decide = new Function('isLargeBatch', 'httpOkNoGid', 'batchSettled',
  'extFinderRespondedNoGid', 'shortNoGidWait', `
    if (${conds[0]}) return 'chan';
    if (${conds[1]}) return 'dem-khong-chan';
    return 'khong-cham';
`);
const base = [true, true, true];
ok(decide(...base, false, true) === 'dem-khong-chan', 'server nói no-gid + TA rút ngắn dò (Ext CHƯA trả lời) ⇒ KHÔNG chặn Ext');
ok(decide(...base, true, false) === 'chan', 'CHÍNH EXTENSION trả lời không có gid ⇒ chặn Ext (giữ nguyên hành vi cũ)');
ok(decide(...base, true, true) === 'chan', 'Ext nói no-gid ⇒ chặn (ưu tiên bằng chứng thật)');
ok(decide(...base, false, false) === 'khong-cham', 'không có bằng chứng gì ⇒ không chặn (giữ nguyên)');

/* Đây chính là ca làm 3 chat bị chốt ❌ oan trong log 10:51. */
ok(decide(...base, false, true) !== 'chan',
  'ĐÚNG CA ĐÃ GÂY SÓT (Đặng Hoàn / Têrêxa / Nguyễn Hương): trước vá = chốt ❌, nay = thử Ext 1 lần');

/* ── 2. IN LÝ DO THẬT CỦA EXTENSION ──────────────────────────────────── */
const whyBlock = src.slice(src.indexOf('let _why = \'\';'), src.indexOf("lastShapeInfo += ' [' + i + ':'"));
ok(whyBlock.length > 100, 'tìm được khối bóc lý do extension (' + whyBlock.length + ' ký tự)');

/* Bóc nguyên văn biểu thức gán `_why` rồi chạy với phản hồi giả. */
const mWhy = whyBlock.match(/_why = String\(([\s\S]*?)\)\.slice\(0, 90\)/);
ok(!!mWhy, 'bóc được biểu thức `_why = String(...)`');
const expr = mWhy[1];
const runWhy = new Function('res', '_d', `let _why=''; if(!res) _why='null'; else if(!res.success){const _d0=_d; _why = String(${expr}).slice(0,90) || 'không kèm lý do'; } return _why;`);
const cases = [
  [{ success: false, error: 'Missing doc_id' }, {}, 'Missing doc_id', 'lỗi ở res.error'],
  [{ success: false, retryReason: 'execute task timeout' }, {}, 'execute task timeout', 'lỗi ở res.retryReason'],
  [{ success: false, data: { error: 'page chưa nạp' } }, { error: 'page chưa nạp' }, 'page chưa nạp', 'lỗi trong res.data'],
  [{ success: false }, {}, 'không kèm lý do', 'không kèm lý do ⇒ nói rõ'],
  [{ success: true }, {}, '', 'thành công ⇒ không in gì'],
  [null, {}, 'null', 'null ⇒ in "null"'],
];
for (const [res, d, want, label] of cases) {
  const got = runWhy(res, d);
  ok(got === want, `${label}: «${got}»`);
}

/* ── 3. VERSION + KHÔNG ĐỤNG ĐƯỜNG GỬI ───────────────────────────────── */
ok(/APP_VERSION = '1\.93\.14-W200\.132-SOTFIX'/.test(src), 'APP_VERSION đã bump W200.132-SOTFIX');
ok(/@version\s+1\.93\.14-w200\.132-sotfix/.test(src), '@version khớp APP_VERSION');

/* Đếm lệnh gửi: bản vá này KHÔNG được thêm lệnh gửi nào. */
const countSends = (t) => (t.match(/type:\s*'REPLY_INBOX|type:\s*'reply_inbox|reply_inbox/g) || []).length;
const countFetch = (t) => (t.match(/fetch\(/g) || []).length;
const orig = fs.readFileSync('/tmp/main-lite.js', 'utf8');
ok(countFetch(src) === countFetch(orig), 'số `fetch(` KHÔNG đổi (' + countFetch(src) + ') ⇒ không thêm lệnh gửi');
ok(countSends(src) === countSends(orig), 'số tham chiếu reply_inbox KHÔNG đổi (' + countSends(src) + ')');

console.log(`\n${fail === 0 ? '✅' : '❌'} W132: ${pass} đạt · ${fail} hỏng\n`);
process.exit(fail === 0 ? 0 : 1);
