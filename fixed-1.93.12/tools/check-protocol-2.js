/**
 * check-protocol-2.js — PHÂN BIỆT nguyên nhân: do máy/đường mạng của bạn, hay do Pancake.
 *
 * Cách dùng: mở tab pancake.vn → F12 → Console → dán cả tệp này → Enter.
 *
 * Nó tải 3 tài nguyên nhỏ ở 3 miền khác nhau rồi so `nextHopProtocol`:
 *   • Pancake  = http/1.1  &  Google/jsDelivr = h2/h3  ⇒ CHỈ Pancake bị 1.1 (phía Pancake/CDN
 *     hoặc một luật riêng cho miền này). Tắt VPN/proxy/diệt virus rồi chạy lại để chắc.
 *   • Cả 3 đều http/1.1                              ⇒ TOÀN HỆ THỐNG đang đi qua proxy/VPN/diệt virus
 *     chèn TLS ⇒ sửa ở máy/đường mạng, không liên quan script.
 */
(async () => {
  const targets = [
    ['Pancake (miền API)', 'https://pancake.vn/favicon.ico'],
    ['Google', 'https://www.google.com/generate_204'],
    ['jsDelivr (CDN)', 'https://cdn.jsdelivr.net/npm/vue@2/package.json'],
  ];
  const bust = () => `cb=${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const rows = [];
  for (const [name, url] of targets) {
    const full = url + (url.includes('?') ? '&' : '?') + bust();
    const t0 = performance.now();
    try {
      await fetch(full, { cache: 'no-store', mode: 'no-cors', credentials: 'omit' });
    } catch (e) {
      /* đọc lỗi DNS/CORS cũng là thông tin, bỏ qua */
    }
    const ms = Math.round(performance.now() - t0);
    const hits = performance.getEntriesByType('resource').filter((r) => r.name === full || r.name.startsWith(url));
    const last = hits[hits.length - 1];
    rows.push({
      miền: name,
      giao_thức: (last && last.nextHopProtocol) || '(không đo được)',
      'ms': ms,
      'TTFB ms': last ? Math.round(last.responseStart - last.requestStart) : -1,
    });
  }
  console.log('[check-protocol-2] Kết quả:');
  console.table(rows);

  const p = rows[0].giao_thức;
  const others = rows.slice(1).map((r) => r.giao_thức);
  const otherOk = others.some((x) => /^h[23]$/.test(x));
  if (/^http\/1/.test(p) && otherOk) {
    console.warn(
      '[check-protocol-2] ⇒ CHỈ Pancake đi HTTP/1.1, máy bạn vẫn đi HTTP/2 được với miền khác.\n' +
      '   Kết luận: phía Pancake/CDN (hoặc luật riêng cho miền pancake.vn). Phía mình KHÔNG sửa được\n' +
      '   giao thức; chỉ còn cách giảm số lệnh dồn vào 6 kết nối, hoặc dùng làn Socket cho lô lớn.'
    );
  } else if (!otherOk && /^http\/1/.test(p)) {
    console.warn(
      '[check-protocol-2] ⇒ MỌI miền đều HTTP/1.1 ⇒ toàn hệ thống đang đi qua proxy/VPN/diệt virus\n' +
      '   chèn TLS. Tắt lần lượt VPN → proxy → diệt virus (Kaspersky/ESET/Avast web shield…) rồi chạy lại.\n' +
      '   Khi Pancake lên h2, trần của làn API tăng từ ~5,5 tin/s lên > 20 tin/s.'
    );
  } else {
    console.log('[check-protocol-2] ⇒ Pancake đã đi ' + p + ' — không dính trần 6 kết nối.');
  }

  console.log(
    '[check-protocol-2] Kiểm tra chéo bằng dòng lệnh (cmd/PowerShell, KHÔNG qua trình duyệt):\n' +
    '   curl -sI --http2 https://pancake.vn/ | findstr /B HTTP\n' +
    '   • Ra "HTTP/2 200"  ⇒ đường mạng OK, vấn đề nằm trong Chrome (extension/proxy của Chrome).\n' +
    '   • Ra "HTTP/1.1 200" ⇒ đường mạng/CDN cũng chỉ 1.1 — không phải Chrome.'
  );
})();
