/**
 * check-protocol.js — kiểm tra nhanh Pancake API đang đi HTTP/2 hay HTTP/1.1.
 *
 * KHÔNG cần bật cột Protocol trong DevTools. Cách dùng:
 *   1) Mở tab pancake.vn (đã đăng nhập, có danh sách hội thoại).
 *   2) F12 → tab Console → dán TOÀN BỘ nội dung tệp này → Enter.
 *   3) Đọc 2 bảng in ra. Kết quả cuối cùng nói rõ đang bị trần 5,5 tin/s hay không.
 *
 * Vì sao đọc được: mỗi tài nguyên trang đã tải có `nextHopProtocol` = 'h2' | 'h3' | 'http/1.1'.
 * ('h3' = HTTP/3, cũng không dính trần 6 kết nối.)
 */
(() => {
  const rows = performance.getEntriesByType('resource').filter((e) => /pancake\.vn/.test(e.name));
  if (!rows.length) {
    console.warn('[check-protocol] Chưa có lệnh nào trong bộ đệm. Bấm F5 tải lại trang Pancake rồi chạy lại.');
    return;
  }

  const byHost = {};
  rows.forEach((e) => {
    let host = '?';
    try { host = new URL(e.name).host; } catch { /* bỏ qua */ }
    const proto = e.nextHopProtocol || '(không rõ)';
    byHost[host] = byHost[host] || {};
    byHost[host][proto] = (byHost[host][proto] || 0) + 1;
  });
  console.log('[check-protocol] Tổng hợp theo host × giao thức:');
  console.table(byHost);

  const api = rows.filter((e) => /pancake\.vn\/api\//.test(e.name)).slice(-15);
  if (api.length) {
    console.log('[check-protocol] 15 lệnh API gần nhất (protocol · tổng ms · chờ phản hồi ms):');
    console.table(api.map((e) => ({
      protocol: e.nextHopProtocol || '?',
      'tổng ms': Math.round(e.duration),
      'chờ phản hồi ms': Math.round(e.responseStart - e.requestStart),
      url: e.name.replace(/\?.*/, '').slice(-62),
    })));
  }

  const h1 = rows.filter((e) => String(e.nextHopProtocol || '').startsWith('http/1'));
  const h2 = rows.filter((e) => /^h[23]$/.test(String(e.nextHopProtocol || '')));
  if (h1.length) {
    console.warn(
      `[check-protocol] ⚠️ CÓ ${h1.length} lệnh đi HTTP/1.1 (và ${h2.length} lệnh h2/h3).\n` +
      '   ⇒ Chrome chỉ mở 6 kết nối tới pancake.vn ⇒ trần ~5,5 tin/giây, phần dư nằm chờ ("blocked") 17 giây.\n' +
      '   Thử: tắt VPN/proxy/phần mềm diệt virus (loại chèn TLS) → F5 → chạy lại đoạn này.'
    );
  } else {
    console.log(
      `[check-protocol] ✅ Toàn bộ ${h2.length} lệnh đi HTTP/2 hoặc HTTP/3 ⇒ không dính trần 6 kết nối.`
    );
  }

  const slow = api.filter((e) => e.responseStart - e.requestStart > 5000);
  if (slow.length) {
    console.warn(
      `[check-protocol] ${slow.length}/${api.length} lệnh API chờ phản hồi > 5 s ⇒ đúng dấu hiệu xếp hàng:\n` +
      '   1 kết nối HTTP/1.1 chỉ phục vụ 1 lệnh; lệnh thứ 7 trở đi phải đợi.'
    );
  }
})();
