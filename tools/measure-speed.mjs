#!/usr/bin/env node
/* tools/measure-speed.mjs — ĐO TỐC ĐỘ GỬI TỪ LOG .txt (chỉ ĐỌC, không sửa gì).
 *
 * Vì sao có công cụ này: câu hỏi "vì sao chậm" đã bị trả lời sai 3 lần bằng suy đoán
 * (kẹp làn 96→6 · ảnh chậm · cổng wave giữ lâu). Mỗi lần đều phải rút lại bằng số.
 * Nay mọi kết luận về tốc độ phải đi qua đúng MỘT chỗ đo, in ra đủ 4 tầng thời gian:
 *
 *   (1) PHÁT      — lệnh/giây script đẩy được          (chỉ số của CHÍNH script)
 *   (2) ĐỔI CA    — lệnh/giây quy về mỗi ca            (lệnh ÷ số ca)
 *   (3) CHỜ CUỐI  — % thời gian KHÔNG gửi (đuôi xác nhận)
 *   (4) SỨC KHOẺ  — % no-ACK · ACK TB · số lần thử/ca   (chỉ số của FB/người dùng)
 *   + TỔNG THỜI GIAN THẬT = phát + chờ + bù (bằng 2 cách độc lập, phải khớp)
 *
 * Dùng: node tools/measure-speed.mjs <thư-mục-log>        → bảng mọi log
 *       node tools/measure-speed.mjs <1-file.txt>         → chi tiết 1 log
 */
import fs from 'node:fs';
import path from 'node:path';

const arg = process.argv[2] || '/tmp/arena-coding-uploads';

function parse(file) {
  const s = fs.readFileSync(file, 'utf8');
  const num = (re, g = 1) => { const m = s.match(re); return m ? parseFloat(m[g]) : 0; };
  const int = (re, g = 1) => { const m = s.match(re); return m ? parseInt(m[g], 10) : 0; };

  const ver = (s.match(/(1\.9[\d.]+-W200\.[\dA-Z\-]+)/) || [, '?'])[1];
  /* Có HAI định dạng log trong hồ sơ — phải đọc được CẢ HAI, không được cho 0:
   *   (a) cũ: `⚡ TỐC ĐỘ: PHÁT n lệnh trong Ms = X/giây …`
   *   (b) mới (W137+): chỉ có `⏱ Phát lệnh Ms · chờ xác nhận … · tổng …`
   * Đã mắc lỗi cho lô 04/12 09:20 ra 0 lệnh/s chỉ vì thiếu dòng (a). */
  const att = int(/PHÁT (\d+) lệnh/) || int(/Hoàn tất vòng phát lệnh[\s\S]{0,400}?đã xác nhận \d+\/(\d+)/) || int(/chốt lượt[\s\S]{0,200}?(\d+)\/(\d+)/);
  const dispatchSec = num(/PHÁT \d+ lệnh trong ([\d.]+)s/)
    || num(/đã phát lệnh xong trong ([\d.]+)s/i)
    || num(/\| ⏱ Phát lệnh ([\d.]+)s/)
    || num(/Phát lệnh ([\d.]+)s/);
  const confirmSec = num(/chờ xác nhận ([\d.]+)s · tổng/) || num(/· chờ xác nhận ([\d.]+)s/);
  const totalSec = num(/· tổng ([\d.]+)s /) || num(/\| ⏱ Phát lệnh [\d.]+s · chờ xác nhận [\d.]+s · tổng ([\d.]+)s/);

  const okTotal = int(/thành công (\d+)\/(\d+) tin \(/);
  const batchN = int(/thành công \d+\/(\d+) tin \(/);
  const okPerSec = num(/thành công \d+ \(([\d.]+)\/giây/);
  const failN = int(/❌ Lỗi: (\d+)/);
  const unsureN = int(/⚠ Không rõ: (\d+)/);

  /* Kênh: đọc từ khối [API: n · Ext: n · Socket: n] */
  const ch = s.match(/\[(?:API: (\d+) · )?(?:Ext: (\d+) · )?Socket: (\d+)\]/);
  const kApi = ch ? parseInt(ch[1] || 0, 10) : 0;
  const kExt = ch ? parseInt(ch[2] || 0, 10) : 0;
  const kSock = ch ? parseInt(ch[3] || 0, 10) : 0;

  /* ACK của Socket: nguồn DUY NHẤT cho biết FB có trả lời hay không */
  const ack = s.match(/ACK OK\/rejected\/no-ACK (\d+)\/(\d+)\/(\d+)(?: · ACK TB\/max (\d+)\/)?/);
  const ackOk = ack ? +ack[1] : 0, ackRej = ack ? +ack[2] : 0, ackNo = ack ? +ack[3] : 0;
  const ackTb = ack && ack[4] ? +ack[4] : 0;

  /* Cổng wave: tổng thời gian cổng bị giữ (đo được, KHÔNG phải suy ra) */
  const gates = [...s.matchAll(/qua cổng \d+\/\d+ sau (\d+)ms/g)].map((m) => +m[1] / 1000);
  const sumGate = gates.reduce((a, b) => a + b, 0);

  /* Sổ kiểm chứng: đếm dòng thật (nguồn độc lập với dòng tự khai) */
  const auditOk = (s.match(/^\d\d:\d\d:\d\d\.\d+\s+✅/gm) || []).length;
  const auditFail = (s.match(/^\d\d:\d\d:\d\d\.\d+\s+❌/gm) || []).length;
  const reads = (s.match(/^\d\d:\d\d:\d\d\.\d+\s+🔎/gm) || []).length;

  /* Mốc ✅ đầu/cuối trong sổ — dùng để tính đỉnh thật */
  const times = [...s.matchAll(/^(\d\d):(\d\d):(\d\d)\.(\d\d\d)\s+(✅|❌)/gm)]
    .map((m) => ({ t: (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000, k: m[5] }));
  times.sort((a, b) => a.t - b.t);
  let peak10 = 0;
  const okTimes = times.filter((x) => x.k === '✅').map((x) => x.t);
  for (let i = 0; i < okTimes.length; i++) {
    let j = i, c = 0;
    while (j < okTimes.length && okTimes[j] - okTimes[i] <= 10) { c++; j++; }
    if (c > peak10) peak10 = c;
  }

  const attempts = (batchN > 0 && okTotal > 0) ? att / batchN : 0;
  return {
    file: path.basename(file), ver, att, batchN,
    dispatchSec, confirmSec, totalSec,
    aps: dispatchSec ? att / dispatchSec : 0,
    okPerSec, okTotal, failN, unsureN,
    kApi, kExt, kSock,
    ackOk, ackRej, ackNo, ackTb,
    noAckPct: (ackOk + ackRej + ackNo) ? 100 * ackNo / (ackOk + ackRej + ackNo) : 0,
    gates: gates.length, sumGate, gatePct: dispatchSec ? 100 * sumGate / dispatchSec : 0,
    auditOk, auditFail, reads,
    attempts, peak10,
    wallSec: dispatchSec + confirmSec,
  };
}

const files = fs.statSync(arg).isDirectory()
  ? fs.readdirSync(arg).filter((f) => /^botfake-log-.*\.txt$/.test(f)).map((f) => path.join(arg, f))
  : [arg];

const rows = files.map(parse).filter((r) => r.batchN > 0).sort((a, b) => b.aps - a.aps);

/* Bảng 1: 4 tầng thời gian */
console.log('\nTẦNG 1–2: script PHÁT nhanh/chậm, và quy về mỗi ca');
console.log('log'.padEnd(34) + 'n'.padStart(6) + 'phát/s'.padStart(8) + 'ok/s'.padStart(8)
  + 'lệnh/ca'.padStart(8) + 'phát(s)'.padStart(8) + 'tổng(s)'.padStart(8) + 'chờ%'.padStart(7) + 'chờ-ống%'.padStart(10));
for (const r of rows) {
  const tp = r.wallSec || 1;
  console.log(r.file.replace('botfake-log-', '').replace('.txt', '').padEnd(34)
    + String(r.batchN).padStart(6) + r.aps.toFixed(0).padStart(8) + r.okPerSec.toFixed(1).padStart(8)
    + r.attempts.toFixed(2).padStart(8) + r.dispatchSec.toFixed(0).padStart(8) + r.wallSec.toFixed(0).padStart(8)
    + (100 * r.confirmSec / tp).toFixed(0).padStart(6) + '%'
    + r.gatePct.toFixed(0).padStart(9) + '%');
}

/* Bảng 2: sức khoẻ (chỉ số của FB/người dùng, KHÔNG phải của script) */
console.log('\nTẦNG 3–4: sức khoẻ đường gửi — cái này script KHÔNG quyết định được');
console.log('log'.padEnd(34) + 'noACK%'.padStart(8) + 'ACKtb'.padStart(8) + 'lần/ca'.padStart(8)
  + 'API'.padStart(7) + 'Ext'.padStart(7) + 'Sock'.padStart(7) + '⚠'.padStart(6) + 'đỉnh10'.padStart(8));
for (const r of rows) {
  console.log(r.file.replace('botfake-log-', '').replace('.txt', '').padEnd(34)
    + r.noAckPct.toFixed(0).padStart(7) + '%' + (r.ackTb ? (r.ackTb / 1000).toFixed(1) + 's' : '—').padStart(8)
    + r.attempts.toFixed(2).padStart(8) + String(r.kApi).padStart(7) + String(r.kExt).padStart(7)
    + String(r.kSock).padStart(7) + String(r.unsureN).padStart(6) + String(r.peak10).padStart(8));
}

/* Tổng hợp: tổng thời gian thật 2 cách tính — phải khớp */
console.log('\nTHỜI GIAN THẬT mỗi lô (2 cách độc lập, lệch > 20 % là log thiếu mốc)');
console.log('log'.padEnd(34) + 'phát+chờ'.padStart(10) + 'dòng sổ'.padStart(10) + 'ms/ca'.padStart(8) + 'ms/ca≠chờ'.padStart(11));
for (const r of rows) {
  const rows2 = r.auditOk + r.auditFail;
  const per = r.batchN ? 1000 * r.wallSec / r.batchN : 0;
  console.log(r.file.replace('botfake-log-', '').replace('.txt', '').padEnd(34)
    + r.wallSec.toFixed(0).padStart(10) + String(rows2).padStart(10) + per.toFixed(0).padStart(8)
    + (r.attempts > 0 ? (r.wallSec / r.attempts).toFixed(1) + 's' : '—').padStart(11));
}

/* Ngoại suy cho 10k / 20k — dùng ĐỈNH và dùng TB, nói rõ cả hai */
const good = rows.filter((r) => r.noAckPct < 10 && r.batchN > 300);
if (good.length) {
  const best = good.reduce((a, b) => (b.aps > a.aps ? b : a));
  const avg = good.reduce((a, b) => a + b.aps, 0) / good.length;
  const p50 = good.map((r) => r.aps).sort((a, b) => a - b)[Math.floor(good.length / 2)];
  console.log(`\nNGOẠI SUY (chỉ tính ${good.length} lô có no-ACK < 10 % — lô bị FB chặn thì số vô nghĩa):`);
  console.log(`  lệnh/s: tốt nhất ${best.aps.toFixed(0)} (${best.file}) · p50 ${p50.toFixed(0)} · TB ${avg.toFixed(0)}`);
  for (const n of [10000, 20000]) {
    console.log(`  ${n} ca = ${n} lệnh ⇒ ` + [best.aps, p50, avg].map((a) => (n / a / 60).toFixed(1) + ' phút').join(' · ')
      + '   (tốt nhất · p50 · TB)');
  }
}
