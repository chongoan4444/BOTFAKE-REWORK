#!/usr/bin/env node
/* patch-pancake-bundle.mjs — vá lỗi crash `e.matchAll is not a function` trong bundle
 * của extension Pancake, hàm `makeResourceMap`.
 *
 * ══ VÌ SAO CẦN ══
 * Log console extension (bản 0.5.62) in đi in lại:
 *   TypeError: e.matchAll is not a function
 *       at Ll.makeResourceMap (background.js-EHsGnyIc.js:6:100831)
 *       at async Ll.loadDocIdsFromView (background.js:6:100060)
 *       at async ae.preloadDocIds (background.js:6:67709)
 *       at async Ll.preloadDocIds (background.js:6:98041)
 * ⇒ makeResourceMap nhận `html` KHÔNG phải chuỗi ⇒ .matchAll nổ ⇒ doc_id không bao giờ nạp được
 * ⇒ `batch nạp 0/0` + `FAIL TO BATCH GET GLOBAL ID. REASON: There is a running job` (job treo chặn lần sau).
 *
 * ══ VÁ GÌ ══
 * Chèn ĐÚNG MỘT dòng ép kiểu ở ĐẦU hàm makeResourceMap:
 *     <param> = typeof <param> === 'string' ? <param> : String(<param> == null ? '' : <param>);
 * Nhờ vậy:
 *   • html đúng chuỗi ⇒ chạy y như cũ (không đổi hành vi).
 *   • html là null/undefined/object ⇒ thành '' ⇒ matchAll trả rỗng, KHÔNG ném ⇒ không treo job.
 *
 * ══ CÁCH DÙNG ══
 *   node tools/patch-pancake-bundle.mjs <đường-dẫn-file-bundle.js>            # vá
 *   node tools/patch-pancake-bundle.mjs <file> --dry                          # chỉ xem, không ghi
 *   node tools/patch-pancake-bundle.mjs <file> --revert                       # khôi phục từ .bak
 *
 * File bundle nằm trong thư mục extension đã giải nén, thường là:
 *   .../0.5.62_0/assets/background.js-XXXX.js
 *
 * An toàn: tạo .bak trước khi ghi · chạy 2 lần không sinh bản vá thứ hai (idempotent) ·
 *         vá xong tự `node --check` để chắc file vẫn parse được.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--'));
const dry = argv.includes('--dry');
const revert = argv.includes('--revert');
if (!file) {
  console.error('dùng: node tools/patch-pancake-bundle.mjs <file-bundle.js> [--dry] [--revert]');
  process.exit(2);
}
if (!fs.existsSync(file)) { console.error('❌ không thấy file: ' + file); process.exit(2); }

const BAK = file + '.bak';

/* ── revert ───────────────────────────────────────────────────────────── */
if (revert) {
  if (!fs.existsSync(BAK)) { console.error('❌ không có bản sao ' + BAK + ' để khôi phục'); process.exit(1); }
  fs.copyFileSync(BAK, file);
  console.log('✅ đã khôi phục ' + file + ' từ ' + path.basename(BAK));
  process.exit(0);
}

const src = fs.readFileSync(file, 'utf8');
const MARK = '/*[botfake-patch-matchAll]*/';

if (src.includes(MARK)) {
  console.log('ℹ️  file ĐÃ được vá trước đó (tìm thấy dấu ' + MARK + ') — không làm gì thêm.');
  process.exit(0);
}

/* ── tìm ĐỊNH NGHĨA hàm makeResourceMap ───────────────────────────────── */
/* ⚠️ BẪY ĐÃ MẮC: regex lỏng bắt luôn LỜI GỌI `this.makeResourceMap(h)` ⇒ chọn tham số `h`
 * của hàm GỌI, không phải `e` của hàm ĐÍCH ⇒ chèn ép kiểu vào sai biến.
 * Phân biệt: ĐỊNH NGHĨA kết thúc bằng `){`  ·  LỜI GỌI kết thúc bằng `)` rồi `;`/`)`.
 * Điều kiện phụ: thân hàm phải có `.matchAll` — đúng chỗ đang nổ. */
const hits = [];
const reHead = /makeResourceMap\s*[:(=]\s*(?:async\s+)?(?:function\s*)?\(?\s*([A-Za-z_$][\w$]*)\s*[,)]/g;
let m;
while ((m = reHead.exec(src))) {
  const at = m.index;
  /* phải là `... ) {`  (định nghĩa), không phải `... )` (lời gọi) */
  const reDef = /^makeResourceMap\s*[:(=]\s*(?:async\s+)?(?:function\s*)?\([^)]*\)\s*\{/;
  if (!reDef.test(src.slice(at, at + 200))) continue;
  const bodyOpen = src.indexOf('{', at);
  const bodyPeek = src.slice(bodyOpen, bodyOpen + 4000);
  if (!bodyPeek.includes('.matchAll')) continue;   // đúng hàm đang nổ
  hits.push({ idx: at, name: 'makeResourceMap', param: m[1], bodyOpen });
}
if (!hits.length) {
  console.error('❌ KHÔNG tìm thấy `makeResourceMap` trong file này.');
  console.error('   Có thể đây không phải bundle đúng, hoặc bản extension đã đổi tên hàm.');
  console.error('   Hãy grep thử:  grep -o "makeResourceMap" <file> | wc -l');
  process.exit(1);
}
if (hits.length > 1) {
  console.log('⚠️  có ' + hits.length + ' chỗ khớp `makeResourceMap` — sẽ vá chỗ ĐẦU TIÊN (thường là định nghĩa).');
}

const h = hits[0];
const param = h.param;

/* Xác định "đầu thân hàm": sau dấu `{` đầu tiên kể từ vị trí khớp. */
const bodyOpen = h.bodyOpen;
if (bodyOpen < 0) { console.error('❌ không tìm thấy dấu `{` của hàm.'); process.exit(1); }

/* Dòng chèn: ép kiểu an toàn, KHÔNG đổi hành vi khi tham số vốn đã là chuỗi. */
const injection = MARK
  + param + '=typeof ' + param + "==='string'?" + param
  + ':' + param + "==null?'':String(" + param + ');';

const out = src.slice(0, bodyOpen + 1) + injection + src.slice(bodyOpen + 1);

/* Đối chiếu: injection phải nằm ĐÚNG trong hàm makeResourceMap, không lọt chỗ khác. */
const check = out.slice(bodyOpen + 1, bodyOpen + 1 + injection.length);
if (check !== injection) { console.error('❌ chèn sai vị trí — dừng, không ghi gì.'); process.exit(1); }

/* Ước lượng vị trí crash trong log để đối chiếu với người dùng. */
const crashCol = 100831;
const nearCrash = Math.abs(h.idx - crashCol) < 3000;
console.log('📄 ' + file + '  (' + (src.length / 1024).toFixed(0) + ' KB)');
console.log('   hàm   : ' + h.name + '  · tham số: `' + param + '`  · offset ' + h.idx);
console.log('   log   : crash tại cột ' + crashCol + (nearCrash ? '  ⇒ KHỚP vùng này ✅' : '  (lệch — vẫn vá, nhưng nên xem lại)'));
console.log('   chèn  : ' + injection);

if (dry) { console.log('\n(--dry: KHÔNG ghi gì)'); process.exit(0); }

/* ── ghi: .bak → file → kiểm cú pháp ──────────────────────────────────── */
fs.copyFileSync(file, BAK);
fs.writeFileSync(file, out);
console.log('\n💾 đã ghi · bản sao: ' + path.basename(BAK));

try {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  console.log('✅ `node --check` qua ⇒ file vẫn parse được.');
} catch (e) {
  console.error('❌ `node --check` HỎNG ⇒ tự khôi phục từ .bak.');
  fs.copyFileSync(BAK, file);
  console.error(String((e.stderr || e.message || '')).slice(0, 400));
  process.exit(1);
}
console.log('\n→ Nạp lại extension (chrome://extensions → ⟳) rồi chạy lại lô.');
console.log('→ Kỳ vọng: hết `e.matchAll is not a function`, và dòng 🧩 [doc_id] chuyển sang ĐÃ NẠP.');
console.log('→ Nếu vẫn lỗi: `--revert` để trả lại nguyên trạng.');
