/**
 * check-protocol-3.js — bản sửa của check-protocol-2.js (bản 2 in ra "(không đo được)").
 *
 * Vì sao bản 2 không đo được — hai lỗi thật, không phải lỗi bạn:
 *   1) Bộ đệm Resource Timing của trang đã ĐẦY (mặc định 250 entry; trang Pancake mở lâu đã có
 *      169 lệnh pancake.vn + tesseract + script…). Khi đầy, entry MỚI bị Chrome bỏ ⇒ tìm không thấy
 *      ⇒ `nextHopProtocol` = rỗng, TTFB = -1.
 *   2) Với tài nguyên KHÁC miền mà máy chủ không gửi `Timing-Allow-Origin: *`, chuẩn bắt buộc
 *      `nextHopProtocol` phải là chuỗi RỖNG. Google không gửi header đó ⇒ không bao giờ đo được.
 *      (jsDelivr thì có gửi, nên dùng jsDelivr làm "nhân chứng" miền khác.)
 * Bản 3 sửa cả hai: nâng bộ đệm + xoá bộ đệm + PerformanceObserver + chờ entry thật sự xuất hiện.
 *
 * Cách dùng: mở tab pancake.vn → F12 → Console → dán cả tệp này → Enter.
 * Chờ ~5 giây, đọc 3 khối in ra.
 */
(async () => {
  const log = (...a) => console.log('[cp3]', ...a);

  /* ── Khối 1: bảng TẤT CẢ host đang có trong bộ đệm (không cần tải thêm gì) ───────────── */
  const dumpAll = () => {
    const rows = performance.getEntriesByType('resource');
    const byHost = {};
    rows.forEach((e) => {
      let host = '(không rõ)';
      try { host = new URL(e.name).host; } catch { /* bỏ qua */ }
      const p = e.nextHopProtocol || '(không đọc được)';
      byHost[host] = byHost[host] || {};
      byHost[host][p] = (byHost[host][p] || 0) + 1;
    });
    log(`Bảng 1 — ${rows.length} entry đang có trong bộ đệm (tối đa mặc định 250), theo host × giao thức:`);
    console.table(byHost);
    const h2 = rows.filter((e) => /^h[23]$/.test(String(e.nextHopProtocol || ''))).length;
    const h1 = rows.filter((e) => String(e.nextHopProtocol || '').startsWith('http/1')).length;
    const unk = rows.length - h2 - h1;
    log(`Tổng: h2/h3 = ${h2} · http/1.1 = ${h1} · không đọc được = ${unk}`);
    if (h2 > 0) {
      log('⇒ Trình duyệt NÀY đã đi HTTP/2/3 được với ít nhất một miền ⇒ Chrome không bị chặn toàn cục.');
    } else if (unk === rows.length) {
      log('⇒ Chưa có entry nào đọc được giao thức (toàn bộ khác miền thiếu Timing-Allow-Origin). Dùng Khối 2.');
    }
    return { h1, h2, unk };
  };

  /* ── Khối 2: đo thật, sau khi nâng & làm sạch bộ đệm ─────────────────────────────────── */
  const measure = async () => {
    // Nâng bộ đệm TRƯỚC khi xoá, nếu không các entry mới vẫn bị bỏ.
    performance.setResourceTimingBufferSize(10000);
    performance.clearResourceTimings();

    const seen = [];
    const obs = new PerformanceObserver((l) => seen.push(...l.getEntries()));
    obs.observe({ type: 'resource' });

    const bust = () => `cb=${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const targets = [
      // Cùng miền (pancake.vn) ⇒ không cần Timing-Allow-Origin. 404 vẫn tính là một lệnh HTTP.
      { name: 'Pancake (cùng miền)', url: 'https://pancake.vn/favicon.ico', opt: { cache: 'no-store', credentials: 'same-origin' } },
      // Khác miền, CÓ gửi Timing-Allow-Origin: * ⇒ đọc được nextHopProtocol.
      { name: 'jsDelivr (khác miền, có TAO)', url: 'https://cdn.jsdelivr.net/npm/vue@2/package.json', opt: { cache: 'no-store', mode: 'cors', credentials: 'omit' } },
    ];

    const rows = [];
    for (const t of targets) {
      const full = t.url + (t.url.includes('?') ? '&' : '?') + bust();
      const t0 = performance.now();
      let err = '';
      try {
        await fetch(full, t.opt);
      } catch (e) {
        err = String(e && e.message ? e.message : e);
      }
      // Chờ entry xuất hiện (tối đa 5 s) thay vì đọc một lần rồi thôi.
      let e = null;
      for (let i = 0; i < 50 && !e; i++) {
        e = seen.find((x) => x.name === full) || performance.getEntriesByType('resource').find((x) => x.name === full) || null;
        if (!e) await new Promise((r) => setTimeout(r, 100));
      }
      rows.push({
        miền: t.name,
        giao_thức: e ? (e.nextHopProtocol || '(rỗng — thiếu Timing-Allow-Origin)') : '(không thấy entry)',
        'tổng ms': Math.round(e ? e.duration : performance.now() - t0),
        'TTFB ms': e ? Math.round(e.responseStart - e.requestStart) : -1,
        lỗi: err || '',
      });
    }
    obs.disconnect();
    log('Bảng 2 — đo trực tiếp 2 miền:');
    console.table(rows);

    const p = rows[0].giao_thức;
    const j = rows[1].giao_thức;
    const isH1 = (s) => /^http\/1/.test(String(s));
    const isH2 = (s) => /^h[23]$/.test(String(s));

    if (isH1(p) && isH2(j)) {
      console.warn(
        '[cp3] ⇒ KẾT LUẬN: chỉ pancake.vn đi HTTP/1.1; cùng lúc jsDelivr đi ' + j + '.\n' +
        '   ⇒ Trình duyệt và đường mạng KHÔNG bị chèn ép toàn cục; phía pancake.vn (CDN/edge) đang phục vụ 1.1.\n' +
        '   ⇒ Không sửa được giao thức từ phía mình. Chỉ còn: giảm số lệnh dồn 6 kết nối, cắt 429, dùng làn Socket.'
      );
    } else if (isH1(p) && isH1(j)) {
      console.warn(
        '[cp3] ⇒ KẾT LUẬN: CẢ HAI miền đều HTTP/1.1 ⇒ có thứ gì đó chèn giữa (proxy/VPN/diệt virus,\n' +
        '   hoặc cờ --disable-http2 / extension chặn) đang hạ giao thức toàn cục.\n' +
        '   Thử: chrome://flags tìm "HTTP/2" xem có bị Disabled; tắt VPN → proxy → diệt virus; rồi chạy lại.\n' +
        '   Khi pancake.vn lên h2, trần làn API từ ~5,5 tin/s lên > 20 tin/s.'
      );
    } else if (isH2(p)) {
      console.log('[cp3] ⇒ pancake.vn đã đi ' + p + ' — không dính trần 6 kết nối.');
    } else {
      console.warn(
        '[cp3] ⇒ Không kết luận được (Pancake = ' + p + ', jsDelivr = ' + j + ').\n' +
        '   Nếu jsDelivr cũng "(rỗng…)" thì bộ đệm vẫn bị bỏ entry ⇒ làm theo Khối 3 / dùng check-http2.ps1.'
      );
    }
    return rows;
  };

  dumpAll();
  await measure();
  log(
    'Cách khác không phụ thuộc trình duyệt (chạy ở cmd.exe, KHÔNG phải PowerShell):\n' +
    '   curl.exe -sI --http2 https://pancake.vn/ | findstr /B HTTP\n' +
    '   • "HTTP/2 200"  ⇒ đường mạng OK.\n' +
    '   • "HTTP/1.1 200" ⇒ CDN/mạng cũng chỉ 1.1.\n' +
    '   • "option --http2: is unknown" ⇒ curl quá cũ, dùng  curl.exe -V  xem có "HTTP2" không.'
  );
})();
