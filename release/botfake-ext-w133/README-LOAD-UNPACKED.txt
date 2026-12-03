BOTFAKE LITE — bản W200.133-EXTTRIAL (vá 2 con sót) — folder tự chứa

Cài đặt:
  1. chrome://extensions → bật "Developer mode".
  2. "Load unpacked" → chọn ĐÚNG folder này (folder có manifest.json).
  3. Tắt/bật lại tiện ích, rồi F5 tab Pancake.
  4. Kiểm đúng bản: tiêu đề panel phải ghi 1.93.14-W200.133-EXTTRIAL

━━━ BẢN NÀY VÁ GÌ (so với 1.93.14-W200.132-SOTFIX) ━━━

ĐO ĐƯỢC trên log 11:43 (lô 183, bản W132). 2 con sót duy nhất:
  Hoa Hồng Nhỏ, Chuyen Nong.

Chuỗi nhân quả (4 bước, đọc thẳng từ log):
  1. 📡 SOCKET: ACK OK/rejected/no-ACK 15/2/0   ← đúng 2 ca FB từ chối qua Socket
  2. nhánh isFbRejected() cắt bù NGAY
  3. vòng lặp quay lại ⇒ __extFallback1545 đã bật ⇒ BỎ DÒ EXT VĨNH VIỄN
     ⇒ "đã thử hết kênh (api, ext, socket)"
  4. recipientUnavailable && !hasMoreAfterSocket
     ⇒ __botfakeTrackStatus__('fail') ⇒ dropManualResend()
     ⇒ chat RỜI danh sách gửi tay

Bằng chứng Extension CHƯA hề được thử:
  📡 peak Ext queue/active 0/0
  🧭 Ext p90 0ms → timeout 7000ms      (0 mẫu)
  🧭 doc_id (nạp: … extension 0/9)     ← ext vẫn SỐNG, nhận 9 lệnh

━━━ 3 CHỖ ĐÃ SỬA ━━━

① Cho Extension ĐÚNG 1 LẦN THỬ khi dấu từ chối đến từ Socket/API.
   Dùng đúng ngân sách extFallback1545Allowed() có sẵn (tự đóng ở 200 ca
   nếu Ext cũng bị chặn, saved = 0). Không thử lần 2 nếu đã thử.
   Rủi ro gửi trùng = 0: ACK rejected nghĩa là FB nói KHÔNG nhận;
   API #551 nghĩa là FB từ chối ⇒ chưa byte nào tới khách.

② Nhánh còn lại GIỮ ⚠ thay vì chốt ❌.
   Trước: recipientUnavailable ⇒ ❌ + dropManualResend() ⇒ chat biến mất.
   Nay:  uncertain: true ⇒ ⚠ + vào 🖐 CẦN GỬI TAY.

③ Sửa SỐ BÁO CÁO SAI.
   Trước in: "🛟 Dò Ext cho ca FB từ chối: KHÔNG có ca nào (không có lỗi 1545041)"
   trong khi log có 2 ca ACK rejected — vì nó chỉ đếm extTry1545.tried.
   Nay đếm MỌI dấu FB-từ-chối (noteFbRejected, chỉ đếm ca mới) và in
   "NHƯNG CÓ N ca FB đã từ chối".

KHÔNG đổi: số lệnh gửi (fetch 15 = 15) · reply_inbox · wave · pacing · làn.
Chỉ thêm ĐÚNG 1 chỗ gọi scheduleBuRetry (xếp hàng bù cho ca CHƯA gửi).

Nghiệm thu: node tools/test-w133.mjs  →  28 đạt · 0 hỏng
Đột biến: bỏ nhánh thử Ext ⇒ 2 đỏ · trả recipientUnavailable ⇒ 2 đỏ ·
          bỏ đếm rejectedTotal ⇒ 2 đỏ. Khôi phục ⇒ 28 xanh.
