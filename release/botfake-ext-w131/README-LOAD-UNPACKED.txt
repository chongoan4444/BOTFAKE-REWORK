BOTFAKE LITE — bản W200.132-SOTFIX (vá sót tin) — folder tiện ích tự chứa

Cài đặt:
  1. chrome://extensions → bật "Developer mode".
  2. "Load unpacked" → chọn ĐÚNG folder này (folder có manifest.json).
  3. Tắt/bật lại tiện ích, rồi F5 tab Pancake.
  4. Kiểm đúng bản: tiêu đề panel phải ghi 1.93.14-W200.132-SOTFIX

BẢN NÀY VÁ GÌ (so với 1.93.14-W200.131-NOLOCK):
  ① Cổng "bỏ Ext no-gid" không còn chặn dựa trên SUY ĐOÁN.
     Trước: server nói no-gid + TA tự rút ngắn thời gian dò ⇒ chặn Extension
             ⇒ chốt ❌ ca mà khách hoàn toàn bình thường (gửi tay được).
     Nay:   chỉ chặn khi CHÍNH EXTENSION trả lời nó không có gid.
     Đo được: log 10:51 lô 253 có "Ext trả không có gid 0" nhưng
              "gate bỏ Ext no-gid 6" ⇒ 6 ca bị chặn bằng đoán; 3 ca chốt ❌ oan
              (Đặng Hoàn, Têrêxa Mai Trần, Nguyễn Hương).
  ② Log in LÝ DO THẬT khi extension trả no-success cho doc_id
     (trước chỉ in "no-success" ×22 lần, không biết vì sao).

KHÔNG đổi: đường gửi, số lệnh gửi, wave, pacing, làn.
Kiểm chứng: node tools/test-w132.mjs  →  22 đạt · 0 hỏng
