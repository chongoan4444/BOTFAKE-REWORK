#!/usr/bin/env node
/* test-w138.mjs — NGHIỆM THU W138 "VÌ SAO GỬI CHẬM KHI GỬI TRONG 24H".
 *
 * Câu hỏi của người dùng: "vẫn chưa xử lí được vụ gửi chậm khi gửi tin trong 24h nhỉ"
 *
 * Câu trả lời phải là SỐ ĐO, không phải suy đoán. Bộ test này khoá lại:
 *
 *   A. Hằng số đo từ `send400.har` (đúng 1 lượt gửi 170 ca / 15,4 s):
 *        · `blocked` (chờ ống HTTP) p50 16 805 ms · p90 18 188 ms  ⇒ 94 % thời gian request
 *        · server (wait) p50 1 114 ms
 *        · số request `/messages` THẬT SỰ nằm trên dây: 4–7 (không phải 96)
 *        · `fill_admin_name` CÙNG HOST: 191 request, p50 40 ms
 *      ⇒ trần ống Chrome cho host này ≈13, KHÔNG phải 6 ⇒ "kẹp làn 96→6" là thuốc sai.
 *      Test đọc LẠI HAR nếu có, để con số không bị "truyền miệng" qua các bản.
 *
 *   B. Bộ đo giao thức phải được BẬT THẬT (41/41 log cũ in "entry 0").
 *   C. Ép 6 ống: mặc định TẮT; bật thì phải áp được NGAY và phải nói rõ đây là chế độ ĐO.
 *   D. Dòng TỔNG HỢP phải in được chẩn đoán 2 tầng (chờ ống vs server) khi có ≥ 8 mẫu.
 *   E. KHÔNG đổi đường gửi so với W137.
 *
 * Dùng: node tools/test-w138.mjs [file-user.js] [file-har] [file-js-W137-trước-sửa]
 */
import fs from 'node:fs';

const FILE = process.argv[2] || 'release/botfake-ext-w136/scripts/pancake-send-lite.user.js';
const HAR = process.argv[3] || '/tmp/send12t4.har';
/* Số đo đã ghi lại — dùng khi HAR gốc không còn (vd /tmp bị dọn). KHÔNG phải giả định:
 * đây là đúng các con số đã đọc ra từ HAR và đã dùng để rút lại giả thuyết "kẹp 96→6". */
const FIXTURE = new URL('./fixtures/send12t4-measured.json', import.meta.url).pathname;
const BASE = process.argv[4] || '/tmp/w137-before.js';
const src = fs.readFileSync(FILE, 'utf8');

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✅ ' + n + (e ? '  ' + e : '')); } else { fail++; console.log('  ❌ ' + n + (e ? '  ' + e : '')); } };
const section = (t) => console.log('\n' + t);
const stripComments = (t) => String(t).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, ' ');
const CODE = stripComments(src);

/* ═════════ A. SỐ ĐO TỪ HAR — NGUỒN CỦA MỌI KẾT LUẬN ═════════ */
section('A. ĐO TỪ send400.har — độ trễ nằm ở CHỜ ỐNG, không ở server, không ở làn');

if (!fs.existsSync(HAR)) {
  /* Không có HAR: KHÔNG được bỏ qua im lặng (bỏ qua = test xanh mà không kiểm gì), và cũng
   * KHÔNG được báo đỏ oan vì thiếu file. Đọc số đã ghi lại và khoá đúng các con số đó. */
  if (!fs.existsSync(FIXTURE)) {
    ok('có HAR hoặc file số đo đã ghi lại', false, 'thiếu cả ' + HAR + ' và ' + FIXTURE);
  } else {
    const M = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
    const m = M.messages;
    console.log('  (HAR gốc không còn — dùng số đo đã ghi lại: ' + M._source + ')');
    ok('blocked p50 ≥ 10 000 ms', m.blockedP50Ms >= 10000, 'p50 = ' + m.blockedP50Ms + ' ms');
    ok('server (wait) p50 ≤ 2 000 ms', m.waitP50Ms <= 2000, 'p50 = ' + m.waitP50Ms + ' ms');
    ok('chờ ống chiếm ≥ 80 % thời gian request', m.blockedSharePct >= 80, m.blockedSharePct + ' %');
    ok('số request THẬT SỰ trên dây 4–8 (KHÔNG phải 96)', m.requestsOnWireMax >= 4 && m.requestsOnWireMax <= 8,
      'max = ' + m.requestsOnWireMax);
    ok('trần ống KHÔNG phải 6', m.requestsOnWireMax > 6, 'đo được ' + m.requestsOnWireMax + ' cùng lúc');
    ok('side-effect CÙNG HOST chạy nhanh (p50 ≤ 200 ms)', M.sideEffects.fillAdminNameBlockedP50Ms <= 200,
      'fill_admin_name n=' + M.sideEffects.fillAdminNameCount + ' · blocked p50 ' + M.sideEffects.fillAdminNameBlockedP50Ms + ' ms');
    ok('số ống THỰC DÙNG > 6 ⇒ kẹp về 6 sẽ chậm hơn', m.wiresUsed > 6, m.wiresUsed.toFixed(1) + ' ống');
  }
} else {
  const h = JSON.parse(fs.readFileSync(HAR, 'utf8'));
  const msgs = h.log.entries.filter((e) => /\/messages$/.test(e.request.url));
  const side = h.log.entries.filter((e) => /fill_admin_name/.test(e.request.url));
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * p)] || 0; };
  const blocked = msgs.map((e) => Math.max(0, (e.timings || {}).blocked || 0));
  const wait = msgs.map((e) => Math.max(0, (e.timings || {}).wait || 0));
  const total = msgs.reduce((a, e) => a + (e.time || 0), 0);

  /* số request THẬT SỰ trên dây = mốc [requestStart, responseStart+receive], bỏ blocked */
  const ev = [];
  msgs.forEach((e) => {
    const t = e.timings || {};
    const b = Math.max(0, t.blocked || 0);
    const s = new Date(e.startedDateTime).getTime() + b;
    const en = s + Math.max(0, (t.wait || 0) + (t.receive || 0));
    if (en > s) { ev.push([s, 1]); ev.push([en, -1]); }
  });
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, concMax = 0;
  for (const [, d] of ev) { cur += d; if (cur > concMax) concMax = cur; }

  ok('HAR có lượt gửi thật (' + msgs.length + ' request /messages)', msgs.length > 50);
  ok('chờ ống (blocked) p50 ≥ 10 000 ms', pct(blocked, 0.5) >= 10000, 'p50 = ' + pct(blocked, 0.5).toFixed(0) + ' ms');
  ok('server (wait) p50 ≤ 2 000 ms', pct(wait, 0.5) <= 2000, 'p50 = ' + pct(wait, 0.5).toFixed(0) + ' ms');
  ok('chờ ống chiếm ≥ 80 % tổng thời gian request',
    blocked.reduce((a, b) => a + b, 0) >= total * 0.8,
    (100 * blocked.reduce((a, b) => a + b, 0) / total).toFixed(1) + ' %');
  ok('số request THẬT SỰ trên dây nằm trong 4–8 (KHÔNG phải 96)', concMax >= 4 && concMax <= 8,
    'chồng nhau tối đa = ' + concMax);
  ok('⇒ trần ống Chrome cho host này KHÔNG phải 6 (nếu là 6 thì không thể >6 trên dây)', concMax > 6,
    'đo được ' + concMax + ' request cùng lúc');
  ok('side-effect CÙNG HOST chạy nhanh (p50 ≤ 200 ms) ⇒ nó không xếp hàng sau /messages',
    pct(side.map((e) => Math.max(0, (e.timings || {}).blocked || 0)), 0.5) <= 200,
    'fill_admin_name n=' + side.length + ' · blocked p50 ' + pct(side.map((e) => Math.max(0, (e.timings || {}).blocked || 0)), 0.5).toFixed(0) + ' ms');

  /* Kiểm chứng "thuốc sai": kẹp làn xuống 6 thì thông lượng không thể tăng, vì số ống thật > 6. */
  const wireSec = msgs.reduce((a, e) => {
    const t = e.timings || {};
    return a + Math.max(0, (t.wait || 0) + (t.receive || 0));
  }, 0) / 1000;
  const span = (() => {
    const s = msgs.map((e) => new Date(e.startedDateTime).getTime());
    return (Math.max(...s) - Math.min(...s)) / 1000;
  })();
  ok('số ống THỰC DÙNG (giây-trên-dây ÷ thời gian lô) > 6 ⇒ kẹp về 6 sẽ CHẬM hơn',
    wireSec / span > 6, (wireSec / span).toFixed(1) + ' ống');
}

/* ═════════ B. BỘ ĐO PHẢI ĐƯỢC BẬT THẬT ═════════ */
section('B. BỘ ĐO GIAO THỨC PHẢI THỰC SỰ CHẠY (41/41 log cũ in "entry 0")');
{
  ok('có hàm `startApiProtoObserver`', /function startApiProtoObserver\(/.test(CODE));
  const calls = (CODE.match(/startApiProtoObserver\(\)/g) || []).length;
  ok('hàm này ĐƯỢC GỌI (trước W138: khai báo mà không ai gọi)', calls >= 2,
    'xuất hiện ' + calls + ' lần (1 khai báo + ≥1 lời gọi)');
  ok('được gọi ở đầu lượt, cạnh `apiProtoCtl.since`',
    /apiProtoCtl\.since = Date\.now\(\);[\s\S]{0,600}startApiProtoObserver\(\)/.test(CODE));
  ok('dòng 🔌 in LÝ DO cụ thể khi chưa đo được', /bộ đo CHƯA bật|đã bật, chưa có mẫu/.test(src));
  ok('có đếm resource CÙNG HOST để biết bộ đo có nhìn thấy gì', /hostSeen/.test(CODE));
}

/* ═════════ C. ÉP 6 ỐNG: MẶC ĐỊNH TẮT, BẬT LÀ ÁP NGAY ═════════ */
section('C. "ÉP 6 ỐNG" = CHẾ ĐỘ ĐO, KHÔNG PHẢI MẶC ĐỊNH');
{
  ok('có cờ và đọc từ localStorage', /API_H11_FORCE6_LS/.test(CODE) && /function apiForce6On\(/.test(CODE));
  ok('mặc định KHÔNG kẹp: chỉ kẹp khi cờ bật',
    /wantH11 && apiForce6On\(\)/.test(CODE));
  const fnSrc = CODE.slice(CODE.indexOf('function apiForce6On('));
  ok('hàm đọc cờ trả false khi chưa lưu gì', /=== '1'/.test(fnSrc.slice(0, 300)));
  /* chạy THẬT hàm đọc cờ, không mô phỏng: chưa lưu ⇒ false; lưu '1' ⇒ true */
  /* Bóc theo CÂN BẰNG NGOẶC (cắt ở '}' đầu tiên là cụt hàm — đã mắc đúng lỗi này). */
  const extractFn = (name) => {
    const st = CODE.indexOf('function ' + name + '(');
    let i = CODE.indexOf('{', st), d = 0;
    for (; i < CODE.length; i++) {
      if (CODE[i] === '{') d++;
      else if (CODE[i] === '}') { d--; if (!d) return CODE.slice(st, i + 1); }
    }
    throw new Error(name + ' không cân ngoặc');
  };
  const fnTxt = extractFn('apiForce6On');
  const KL = 'ssb_api_force6';
  const mk = (val) => new Function('localStorage', 'API_H11_FORCE6_LS',
    fnTxt + '\nreturn apiForce6On;')({ getItem: () => val }, KL);
  ok('chưa lưu gì ⇒ apiForce6On() = false (MẶC ĐỊNH KHÔNG kẹp)', mk(null)() === false);
  ok('cờ lưu "1" ⇒ apiForce6On() = true', mk('1')() === true);
  ok('có ô tick trong panel', /id="ssb-api-force6"/.test(src));
  ok('bật/tắt có in log nói rõ là ĐO', /ÉP làn API về 6 ống \(HTTP\/1\.1\) — chế độ ĐO/.test(src));
  ok('bật/tắt áp lại ngay, không chờ lượt sau', /apiProtoCtl\.cappedAt = 0; applyApiProtoCap\(\);/.test(CODE));
  ok('log khi kẹp nói rõ "nếu blocked p50 KHÔNG giảm thì xếp hàng không phải do số ống"',
    /KHÔNG giảm thì xếp hàng không phải do số ống/.test(src));
}

/* ═════════ D. CHẨN ĐOÁN 2 TẦNG TRÊN DÒNG TỔNG HỢP ═════════ */
section('D. TỔNG HỢP PHẢI NÓI ĐƯỢC "CHẬM Ở ĐÂU" (chờ ống vs server)');
{
  ok('có dòng 🚧 XẾP HÀNG', /🚧 XẾP HÀNG/.test(src));
  ok('nhãn ghi đúng "TB" chứ không giả vờ là p50 (p50 chỉ có từ HAR)',
    !/🚧 XẾP HÀNG[^']*TB\/p50/.test(src));
  ok('in được số request NẰM TRÊN DÂY cùng lúc (để đối chứng trần ống)', /trên dây cùng lúc max/.test(src));
  ok('in cả blocked TB và server TB', /blockedMsTotal \/ apiProtoCtl\.blockedN/.test(CODE) && /waitMsTotal \/ Math\.max\(1, apiProtoCtl\.waitN\)/.test(CODE));
  ok('chỉ in khi ≥ 8 mẫu (không in số đại diện từ 1 mẫu)',
    /apiProtoCtl\.blockedN >= 8/.test(CODE));
  ok('có câu kết luận phân biệt 2 tầng',
    /nút cổ chai là CHỜ ỐNG HTTP/.test(src) && /server chậm hơn chờ ống/.test(src));
}

/* ═════════ D2. HÀM ĐO "SỐ REQUEST TRÊN DÂY" — CHẠY THẬT BẰNG SỐ DỰNG SẴN ═════════ */
section('D2. `onAirPeak` phải đếm đúng số request NẰM TRÊN DÂY (đây là số bác bỏ "trần 6")');
{
  const st = CODE.indexOf('function onAirPeak(');
  let i = CODE.indexOf('{', st), d = 0, end = i;
  for (; i < CODE.length; i++) { if (CODE[i] === '{') d++; else if (CODE[i] === '}') { d--; if (!d) { end = i; break; } } }
  const fn = new Function(CODE.slice(st, end + 1) + '; return onAirPeak;')();
  ok('rỗng ⇒ 0', fn([]) === 0);
  ok('1 request ⇒ 1 (KHÔNG được trả 0)', fn([[0, 1], [100, -1]]) === 1);
  ok('2 cái nối tiếp (không chồng) ⇒ 1', fn([[0, 1], [10, -1], [10, 1], [20, -1]]) === 1);
  ok('3 cái chồng nhau ⇒ 3', fn([[0, 1], [100, 1], [200, 1], [300, -1], [300, -1], [300, -1]]) === 3);
  ok('mốc kết thúc trùng mốc bắt đầu ⇒ KHÔNG tính là chồng', fn([[0, 1], [10, -1], [10, 1], [10, -1]]) === 1);
  ok('đảo thứ tự đầu vào vẫn ra đúng', fn([[300, -1], [0, 1], [100, 1], [300, -1], [200, 1], [300, -1]]) === 3);
  /* Dùng CHÍNH hàm này đối chiếu HAR: phải khớp con số đã đo tay (4–7, không phải 96). */
  if (fs.existsSync(HAR)) {
    const h = JSON.parse(fs.readFileSync(HAR, 'utf8'));
    const es = h.log.entries.filter((e) => /\/messages$/.test(e.request.url));
    /* ⚠️ BẪY ĐÃ MẮC: phải dùng mốc TUYỆT ĐỐI (`startedDateTime − base`), không được chỉ dùng
     * `blocked` của từng request làm trục thời gian. Nếu chỉ dùng `blocked`, 170 request phát ở
     * 170 thời điểm khác nhau bị chồng lên nhau ở cùng một trục ⇒ ra **78** (sai) thay vì **7**.
     * Chính `_onAir` của script dùng `en.requestStart`/`en.responseEnd` (đều tuyệt đối so với
     * `timeOrigin`) nên script KHÔNG mắc bẫy này — test dưới khoá lại điều đó. */
    const base = Math.min(...es.map((e) => new Date(e.startedDateTime).getTime()));
    const mk = (absolute) => {
      const pr = [];
      es.forEach((e) => {
        const t = e.timings || {};
        const off = absolute ? new Date(e.startedDateTime).getTime() - base : 0;
        const t0 = off + Math.max(0, t.blocked || 0);
        const rel = Math.max(0, (t.wait || 0) + (t.receive || 0));
        if (rel > 0) { pr.push([t0, 1]); pr.push([t0 + rel, -1]); }
      });
      return pr;
    };
    const peak = fn(mk(true));
    ok('áp CÙNG hàm lên HAR (mốc tuyệt đối) ⇒ 4–8, khớp số đo tay, KHÔNG ra 96',
      peak >= 4 && peak <= 8, 'peak = ' + peak);
    ok('nếu BỎ mốc tuyệt đối thì ra sai (78) — ghi lại để không ai "sửa" theo hướng đó',
      fn(mk(false)) > 20, 'peak sai = ' + fn(mk(false)));
  }
}

/* ═════════ D3. SCRIPT PHẢI ĐO BẰNG MỐC TUYỆT ĐỐI (không phải bằng `blocked` thô) ═════════ */
section('D3. `_onAir` phải ghi MỐC TUYỆT ĐỐI (`requestStart`/`responseEnd`) — nếu ghi ĐỘ DÀI thì ra 78');
{
  ok('đẩy vào `_onAir` bằng `en.requestStart` (mốc tuyệt đối, cùng gốc timeOrigin)',
    /_onAir[\s\S]{0,200}en\.requestStart, 1/.test(CODE));
  ok('đóng ống bằng `en.responseEnd` (cùng gốc)', /_onAir[\s\S]{0,260}en\.responseEnd, -1/.test(CODE));
  ok('KHÔNG đẩy `blocked`/độ dài vào `_onAir` (chỉ được đẩy MỐC, không đẩy KHOẢNG)',
    !/arr\.push\(\[[^\]]*(blocked|wait|Math\.max)[^\]]*\]/.test(CODE));
  ok('có giới hạn 400 cặp (không phình bộ nhớ lô 10 000)', /arr\.length < 400/.test(CODE));
  ok('đầu lượt reset `_onAir`', /apiProtoCtl\._onAir = \[\];/.test(CODE));
}

/* ═════════ E. KHÔNG ĐỔI ĐƯỜNG GỬI ═════════ */
section('E. KHÔNG ĐỔI ĐƯỜNG GỬI (đối chứng W137 trước khi sửa)');
{
  if (!fs.existsSync(BASE)) {
    ok('có file đối chứng ' + BASE, false);
  } else {
    const base = fs.readFileSync(BASE, 'utf8');
    const cnt = (t, p) => { let n = 0, i = 0; while ((i = t.indexOf(p, i)) >= 0) { n++; i += p.length; } return n; };
    for (const p of ['fetch(', 'reply_inbox', 'scheduleBuRetry(', 'markDelivered(', 'acquireOutbound(', 'apiSendLane(', 'publish(']) {
      ok('giữ nguyên `' + p + '`', cnt(base, p) === cnt(src, p), cnt(base, p) + ' → ' + cnt(src, p));
    }
    ok('số lời gọi setLimit của làn API không tăng', cnt(base, 'apiSendLane.setLimit(') === cnt(src, 'apiSendLane.setLimit('),
      cnt(base, 'apiSendLane.setLimit(') + ' → ' + cnt(src, 'apiSendLane.setLimit('));
  }
  /* W138 là MỐC TỐI THIỂU — các bản sau (W139…) vẫn phải giữ nguyên 6 vá của W138. */
  ok('APP_VERSION đã bump lên W138 trở lên', /W200\.(13[89]|1[4-9][0-9])-[A-Z]+/.test(src));
}

console.log('\n' + (fail ? '❌ W138: ' + pass + ' đạt · ' + fail + ' hỏng' : '✅ W138: ' + pass + ' đạt · 0 hỏng'));
process.exit(fail ? 1 : 0);
