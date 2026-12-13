// run-all.js — chạy toàn bộ kiểm chứng hành vi của bản vá.
//   node patches/tests/run-all.js
// Yêu cầu: đã build 0.5.62_0-fixed (python3 patches/patch-0.5.62.py)
const {execFileSync} = require('child_process');
const path = require('path');
const fs = require('fs');

const here = __dirname;
const root = path.resolve(here, '..', '..');
process.chdir(root);

const ORIG = '0.5.62_0';
const FIX = '0.5.62_0-fixed';
if (!fs.existsSync(path.join(FIX, 'assets/background.js-EHsGnyIc.js'))) {
  console.error(`Thiếu ${FIX}. Chạy: python3 patches/patch-0.5.62.py`);
  process.exit(1);
}

function run(file, args) {
  const out = execFileSync(process.execPath, [path.join(here, file), ...args], {encoding: 'utf8'});
  return out.trim();
}

let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? '  [x] ' : '  [ ] FAIL ') + name + (detail ? '  — ' + detail : ''));
  if (!cond) failed++;
}

console.log('1) ctxFromHtml: số vòng offscreen cho 1 trang đủ 7 khối');
const o1 = run('ctxfromhtml.js', [`${ORIG}/assets/background.js-EHsGnyIc.js`]);
const f1 = run('ctxfromhtml.js', [`${FIX}/assets/background.js-EHsGnyIc.js`]);
const nOrig = Number((o1.match(/vòng offscreen:\s*(\d+)/) || [])[1]);
const nFix = Number((f1.match(/vòng offscreen:\s*(\d+)/) || [])[1]);
check(`gốc = 7 vòng (đo: ${nOrig})`, nOrig === 7);
check(`vá < gốc (đo: ${nFix} < ${nOrig})`, nFix < nOrig);
check('giá trị đọc ra giống nhau (lsd + usid + SiteData)',
  /lsd: t/.test(o1) && /lsd: t/.test(f1) && /SiteData: true/.test(f1));

console.log('2) parseFbRes: không ca nào tệ hơn bản gốc');
const pf = run('parsefbres.js', []);
check('cắt được rác sau JSON', /rác sau json[\s\S]*?vá: \{"a":1\}/.test(pf));
check('input hỏng hoàn toàn vẫn THROW ở cả 2 bản',
  /hỏng hoàn toàn.*THROW.*\| vá: THROW/.test(pf));
check('ngoặc trong chuỗi không bị cắt sai', /ngoặc trong chuỗi\s+\| gốc: \{"a":"}not end\{"/.test(pf));

console.log('3) content script: extension bị gỡ');
const co = run('contentscript.js', [`${ORIG}/assets/contentscript.js-9v5GTH37.js`]);
const cf = run('contentscript.js', [`${FIX}/assets/contentscript.js-9v5GTH37.js`]);
const uOrig = Number((co.match(/uncaught:\s*(\d+)/) || [])[1]);
const uFix = Number((cf.match(/uncaught:\s*(\d+)/) || [])[1]);
const cOrig = Number((co.match(/connects:\s*(\d+)/) || [])[1]);
const cFix = Number((cf.match(/connects:\s*(\d+)/) || [])[1]);
check(`gốc có uncaught (đo: ${uOrig})`, uOrig >= 1);
check(`vá = 0 uncaught (đo: ${uFix})`, uFix === 0);
check(`vá không reconnect vào context chết (${cFix} < ${cOrig})`, cFix < cOrig);

console.log('4) cú pháp 4 file JS');
for (const f of ['background.js-EHsGnyIc.js', 'contentscript.js-9v5GTH37.js',
                 'offscreen-Dgz7CJHb.js', 'pancext-DIYjn9YU.js']) {
  try {
    execFileSync(process.execPath, ['--check', `${FIX}/assets/${f}`], {stdio: 'pipe'});
    check(`node --check ${f}`, true);
  } catch (e) {
    check(`node --check ${f}`, false, String(e.message).split('\n')[0]);
  }
}

console.log('5) tối ưu #25/#28/#31/#33/#34');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'optimizations.js'), FIX], {encoding: 'utf8'});
  const bad = (out.match(/\[ \] FAIL/g) || []).length;
  check('optimizations.js: tất cả PASS', bad === 0, bad ? bad + ' mục fail' : '');
} catch (e) {
  check('optimizations.js chạy được', false, String(e.message).split('\n')[0]);
}

console.log('6) chống timer rác (#35)');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'status-retry.js')], {encoding: 'utf8'});
  check('ks() dừng sau 12 lần', /\[x\] ks\(\) dừng/.test(out));
} catch (e) {
  check('status-retry.js', false, String(e.message).split('\n')[0]);
}

console.log('7) vòng 3 (#41/#42/#43/#44)');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'vong3.js'), FIX], {encoding: 'utf8'});
  check('vong3.js: tất cả PASS', !/\[ \] FAIL/.test(out));
} catch (e) {
  check('vong3.js', false, String(e.message).split('\n')[0]);
}

console.log('8) vòng 4 (#45..#50 — định danh không khai báo)');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'vong4.js'), FIX], {encoding: 'utf8'});
  check('vong4.js: tất cả PASS', !/\[ \] FAIL/.test(out));
} catch (e) {
  check('vong4.js', false, String(e.message).split('\n')[0]);
}

console.log('9) vòng 5 (#51 — new Promise(async) treo vĩnh viễn)');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'vong5.js'), FIX], {encoding: 'utf8'});
  check('vong5.js: tất cả PASS', !/\[ \] FAIL/.test(out));
} catch (e) {
  check('vong5.js', false, String(e.message).split('\n')[0]);
}

console.log('10) vòng 6 (#52..#60 — ctxFromHtml async bị gọi không await)');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'vong6.js'), FIX], {encoding: 'utf8'});
  check('vong6.js: tất cả PASS', !/\[ \] FAIL/.test(out));
} catch (e) {
  check('vong6.js', false, String(e.message).split('\n')[0]);
}

console.log('11) vòng 6b (#61 — dấu \"upload bị chặn\" kẹt 7 ngày)');
try {
  const out = execFileSync(process.execPath, [path.join(here, 'vong6b.js'), FIX], {encoding: 'utf8'});
  check('vong6b.js: tất cả PASS', !/\[ \] FAIL/.test(out));
} catch (e) {
  check('vong6b.js', false, String(e.message).split('\n')[0]);
}

console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
process.exit(failed ? 1 : 0);
