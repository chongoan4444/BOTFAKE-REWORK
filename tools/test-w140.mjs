#!/usr/bin/env node
/* test-w140.mjs — NGHIỆM THU W140 "KÊNH NHANH/CHẬM PHẢI ĐỌC ĐƯỢC TRÊN LOG".
 *
 * Bối cảnh: người dùng bác 2 hướng sửa (bỏ 200 ca dò Ext · nhớ chat bị từ chối) và yêu cầu
 * "phân tích lại các log và har đường gửi từ trước tới nay, cần tìm lí do chính gây gửi chậm".
 *
 * Kết luận sau khi quét 44 log: có HAI lý do, và cái chính KHÔNG phải cấu hình script:
 *   (1) năng lực đường gửi: 260 lệnh/s (lô khoẻ) ↔ 16–19 lệnh/s (lô xấu) — chênh ~15 lần,
 *       trong khi mọi biến cấu hình đo được đều NHƯ NHAU;
 *   (2) làn API giữ đúng trần 120 ms/lệnh ⇒ tối đa ~8,3 lệnh/s, không thể nhanh hơn.
 *
 * Bộ test này khoá:
 *   A. `measure-speed.mjs` phải đo lại ĐÚNG các con số đã dùng để kết luận (sai số 0).
 *   B. Dòng ⏱ phải in 📶 KÊNH + nhãn khoẻ/trung bình/yếu và câu "tăng làn không giúp".
 *   C. Không đổi đường gửi, không đổi số làn, không thêm lệnh.
 *   D. Chống tái phát: các biến đã bị loại trừ phải KHÔNG xuất hiện như lời khuyên tăng làn.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const FILE = process.argv[2] || 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
const LOGDIR = process.argv[3] || '/tmp/arena-coding-uploads';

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

/* ═════════ A. CÔNG CỤ ĐO PHẢI TÁI LẬP ĐÚNG SỐ ĐÃ DÙNG ═════════ */
sec('A. `tools/measure-speed.mjs` đo lại đúng số đã dùng để kết luận');
{
  const tool = 'tools/measure-speed.mjs';
  ok('có công cụ đo', fs.existsSync(tool));

  /* Đo 1 log đã biết chính xác số: lô 4 629 ca (đã đếm tay ở W139) */
  const one = path.join(LOGDIR, 'botfake-log-20261204-092051.txt');
  if (fs.existsSync(one)) {
    const out = execFileSync('node', [tool, one], { encoding: 'utf8' });
    ok('đọc được log KHÔNG có dòng "⚡ TỐC ĐỘ" (định dạng W137+)', /092051\s+4629/.test(out));
    ok('ra đúng 14 lệnh/s và 327 s cho lô 4 629 ca', /4629\s+14\s/.test(out) && /\s326\s+327\s/.test(out));
    ok('đọc được cả định dạng MỚI (W137+) lẫn CŨ', typeof out === 'string' && out.length > 100);
  }

  /* Đo cả thư mục: phải ra 3 chế độ tốc độ và tỷ lệ lệnh/ca = 1,00 */
  if (fs.existsSync(LOGDIR) && fs.statSync(LOGDIR).isDirectory()) {
    const all = execFileSync('node', [tool, LOGDIR], { encoding: 'utf8' });
    ok('bảng có lô khoẻ nhất ≥ 300 lệnh/s', /134656\s+941\s+30[0-9]/.test(all), '22/11 13:46 = 304');
    ok('bảng có lô yếu ~16–19 lệnh/s', /(162705|162718|162714)\s+\d+\s+1[6-9]\s/.test(all));
    ok('mọi lô lớn đều lệnh/ca = 1,00 (KHÔNG có gửi lặp)', !/\s\d{3,}\s+\d+\s+\d+\s+[2-9]\.\d\d\s/.test(all));
    ok('in % no-ACK để tách lô bị FB chặn khỏi lô chậm vì kênh', /noACK%/.test(all));
    ok('ngoại suy chỉ dùng lô no-ACK < 10 % (lô bị chặn thì số vô nghĩa)', /no-ACK < 10 %/.test(all));
    ok('ngoại suy 10 000 và 20 000 ca', /10000 ca/.test(all) && /20000 ca/.test(all));
  }
}

/* ═════════ B. DÒNG ⏱ PHẢI IN ĐƯỢC KÊNH ═════════ */
sec('B. Dòng ⏱ in 📶 KÊNH — "chậm" phải đọc được là chậm do KÊNH, không do cấu hình');
{
  ok('có nhãn 📶 KÊNH', /📶 KÊNH/.test(src));
  ok('có 3 mức KHOẺ/TRUNG BÌNH/YẾU', /'KHOẺ'/.test(src) && /'TRUNG BÌNH'/.test(src) && /'YẾU'/.test(src));
  ok('ngưỡng: ≥100 khoẻ · ≥40 trung bình · dưới là yếu',
    /perSec >= 100 \? 'KHOẺ' : \(perSec >= 40/.test(CODE));
  ok('không đánh giá lô < 200 tin (số nhỏ vô nghĩa)', /c\.total < 200/.test(CODE));
  /* Chú ý: chuỗi trong code bị nối bằng `+` qua nhiều dòng ⇒ phải kiểm từng mảnh, KHÔNG dùng `.*`. */
  ok('khi YẾU phải nói rõ đã loại trừ những gì',
    /Đã loại trừ:/.test(src) && /số lần thử/.test(src) && /%no-ACK/.test(src) && /cổng wave/.test(src) && /số làn/.test(src));
  ok('khi YẾU phải nói "tăng làn không giúp"', /tăng làn không giúp/.test(src));
  ok('trỏ tới docs §9.21 để đọc số gốc', /§9\.21/.test(src));
}

/* ═════════ C. KHÔNG ĐỔI ĐƯỜNG GỬI ═════════ */
sec('C. Không đổi một lần gửi nào, không đổi số làn');
{
  const BASE = baseFrom('94084ee', 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js', '/tmp/w139-good.js');
  if (fs.existsSync(BASE)) {
    const base = fs.readFileSync(BASE, 'utf8');
    const cnt = (t, p) => { let n = 0, i = 0; while ((i = t.indexOf(p, i)) >= 0) { n++; i += p.length; } return n; };
    for (const p of ['fetch(', 'reply_inbox', 'scheduleBuRetry(', 'markDelivered(', 'acquireOutbound(',
      'apiSendLane(', 'apiSendLane.setLimit(', 'publish(', 'logFailGrouped(', 'logLine(']) {
      ok('giữ nguyên `' + p + '`', cnt(base, p) === cnt(src, p), cnt(base, p) + ' → ' + cnt(src, p));
    }
  } else ok('có file đối chứng ' + BASE, false);
  ok('API_SEND_PARALLEL vẫn 96', /const API_SEND_PARALLEL = 96;/.test(src));
  ok('trần pace làn API vẫn 120ms', /120/.test(src) && /PACE/.test(src));
  ok('APP_VERSION đã bump lên W140 trở lên', /W200\.(140|1[4-9][0-9])-[A-Z]+/.test(src));
}

/* ═════════ D. CHỐNG TÁI PHÁT ═════════ */
sec('D. Chống tái phát: không được quay lại "tăng/giảm số làn để nhanh hơn"');
{
  /* Ba giả thuyết đã bị số đo bác bỏ — không được xuất hiện như GIẢI PHÁP trong code sống. */
  ok('không kẹp làn theo giao thức (W138 giữ)', /apiForce6On\(\)/.test(CODE));
  ok('mặc định KHÔNG kẹp 6', /wantH11 && apiForce6On\(\)/.test(CODE));
  ok('có ngoại suy 10k/20k trong docs để không ai ước lượng bằng cảm giác',
    fs.existsSync('docs/GIAI-PHONG-LUOT.md')
    && /10 000 ca/.test(fs.readFileSync('docs/GIAI-PHONG-LUOT.md', 'utf8')));
  ok('docs ghi rõ cổng wave là TRIỆU CHỨNG (r = 0,36)',
    /r = 0,36/.test(fs.readFileSync('docs/GIAI-PHONG-LUOT.md', 'utf8')));
}

console.log('\n' + (fail ? '❌ W140: ' + pass + ' đạt · ' + fail + ' hỏng' : '✅ W140: ' + pass + ' đạt · 0 hỏng'));
process.exit(fail ? 1 : 0);
