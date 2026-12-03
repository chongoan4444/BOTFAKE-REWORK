BOTFAKE LITE — bản W200.134-DOCIDOFF (A + C) — folder tự chứa

Cài đặt:
  1. chrome://extensions → bật "Developer mode".
  2. "Load unpacked" → chọn ĐÚNG folder này (folder có manifest.json).
  3. Tắt/bật lại tiện ích, rồi F5 tab Pancake.
  4. Kiểm đúng bản: tiêu đề panel phải ghi 1.93.14-W200.134-DOCIDOFF

━━━ GỐC VẤN ĐỀ doc_id — ĐÃ TÌM RA, KHÔNG CÒN ĐOÁN ━━━

Console extension của chính bạn (bản 0.5.62, 2026-12-03) in:

  TypeError: e.matchAll is not a function
      at Ll.makeResourceMap        (background.js:6:100831)
      at async Ll.loadDocIdsFromView (background.js:6:100060)
      at async ae.preloadDocIds     (background.js:6:67709)
      at async Ll.preloadDocIds     (background.js:6:98041)
  FAIL TO BATCH GET GLOBAL ID. REASON: There is a running job

⇒ makeResourceMap(html) nhận vật KHÔNG phải chuỗi ⇒ crash ⇒ doc_id không bao giờ nạp được
⇒ 1 job treo chặn luôn mọi lần sau ⇒ "batch nạp 0/0" ở MỌI lô.

Đây là lỗi PHÍA EXTENSION PANCAKE. Script không sửa được nó.

━━━ ĐÃ CHỌN: A + C ━━━

【C】TẮT đường nhờ extension nạp doc_id  (W134)
    Cờ: const DOCID_PRELOAD_ENABLED = false;
    → Không crash thêm lần nào, không còn 22 dòng "no-success" vô nghĩa mỗi lô.
    → Mã KHÔNG bị xoá: đổi cờ thành true là chạy lại ngay.

    Hệ quả ĐÃ ĐO: dò global_id HÀNG LOẠT tắt ⇒ CHẬM đường Ext.
    KHÔNG MẤT TIN — sổ đã khớp: lô 253 = 235+14+4 · lô 183 = 179+2+2.

【A】CÔNG CỤ VÁ BUNDLE PANCAKE  (tools/patch-pancake-bundle.mjs)
    Chèn 1 dòng ép kiểu ở đầu makeResourceMap:
        e = typeof e === 'string' ? e : (e == null ? '' : String(e));
    → html đúng chuỗi: chạy y như cũ.  html null/undefined/object: thành '' ⇒ không nổ.

    CÁCH DÙNG (chạy trên file bundle đã giải nén của extension Pancake):
      node tools/patch-pancake-bundle.mjs ".../0.5.62_0/assets/background.js-XXXX.js" --dry
      node tools/patch-pancake-bundle.mjs ".../0.5.62_0/assets/background.js-XXXX.js"
      # khôi phục:  thêm  --revert

    Công cụ tự: tạo .bak · chạy 2 lần không vá trùng · tự `node --check` và TỰ KHÔI PHỤC nếu hỏng.
    Vá xong: quay lại script và đổi DOCID_PRELOAD_ENABLED = true.

━━━ KHÔNG ĐỔI ━━━
Đường gửi · số lệnh gửi (fetch 15=15) · reply_inbox · wave · pacing · làn.

Nghiệm thu: node tools/test-w134.mjs → 17 đạt · 0 hỏng
Đột biến: bật cờ ⇒ 1 đỏ · dời chặn cờ xuống sau adapter ⇒ 3 đỏ.
