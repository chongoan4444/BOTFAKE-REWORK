BOTFAKE — W136 "XỬ LÝ ĐÚNG CA CHẾT"
1.93.14-W200.136-DEADFIX
════════════════════════════════════════════════════════════════════

CÁCH DÙNG
  chrome://extensions → bật Developer mode → "Load unpacked" → chọn THƯ MỤC NÀY.
  (Nếu đang chạy bản cũ: bấm Reload trên thẻ extension, rồi F5 tab Pancake.)

  ĐÂY LÀ BẢN DUY NHẤT NÊN DÙNG. Ba folder w133/w134/w135 là bản cũ, giữ để đối chiếu.

════════════════════════════════════════════════════════════════════
VẤN ĐỀ: "báo không rõ rồi quăng hết vào CẦN GỬI TAY"
════════════════════════════════════════════════════════════════════

Đo trên 38 log đã gửi (43 435 chat bị đẩy vào danh sách gửi tay):

  · 12 912 chat (30 %) BIẾN MẤT khỏi file .txt — danh sách in ra bị cắt ở 2 000,
    có lô khai 4 654 mà file chỉ in 2 000 (mất 57 %).
  · 1 126 / 2 000 chat trong danh sách KHÔNG có lý do, không có giờ — vì nhánh
    "API quá hạn / lỗi mạng" chỉ in lên bảng, KHÔNG ghi vào sổ kiểm chứng.
  · 1 580 chat là ca FB đã dứt khoát báo KHÔNG NHẬN — gửi tay cũng không đi, mà
    vẫn nằm chung danh sách với ca thật sự cần người bấm.
  · 2 507 chat bị đẩy vào danh sách vì MÃ TỰ VĂNG LỖI, không phải vì chat chết:
    4 248 dòng `hasExt1545 is not defined`.

════════════════════════════════════════════════════════════════════
ĐÃ SỬA GÌ (7 chỗ)
════════════════════════════════════════════════════════════════════

① LỖI MÃ — `hasExt1545 is not defined`
   Biến khai báo trong một khối `if`, dùng ở ngoài khối đó ⇒ ReferenceError
   ⇒ chốt ⚠ "lỗi khi phân xử ACK Socket" ⇒ vào danh sách gửi tay oan.
   Đo: 4 248 dòng · 2 507 chat (log 22/11 17:46 và 21:19).
   Nay khai báo lại đúng phạm vi. Cùng một giá trị ⇒ không đổi nhánh nào.

② "API quá hạn / lỗi mạng" NAY VÀO SỔ
   Trước: chỉ `logLine` ⇒ danh sách gửi tay in tên mà không có lý do
   (chính là ca "Hoà Dũng" treo 20 008 ms).
   Nay: `logFailGrouped` ⇒ có dòng trong sổ, có giờ, có lý do.
   Hằng số `API_FETCH_TIMEOUT_MS = 20000` để câu log khớp đúng số thật.

③ `1545012` KHÔNG CÒN BỊ COI LÀ "KHÁCH CHẾT"
   Chính chú thích cũ ghi `transientError:1` (lỗi TẠM THỜI) nhưng hàm lại trả
   `true` ⇒ chat bị ghi sổ "FB đã từ chối" VĨNH VIỄN ⇒ mọi cổng bù đóng.
   Nay trả `false`: vẫn đi cổng chứng minh vắng mặt, vẫn được bù như ca mơ hồ.
   Vẫn giữ là "chết dứt khoát": #551 · #10 cửa sổ 24h · kiểm soát thread · #100.

④ TÁCH ĐÔI DANH SÁCH GỬI TAY
   Ca FB đã báo dứt khoát không nhận ⇒ KHÔNG nằm trong "CẦN GỬI TAY" nữa,
   chuyển sang mục riêng "⛔ FB BÁO KHÔNG NHẬN — ĐỪNG GỬI TAY" (để đối soát).
   Áp cho cả 3 nhánh: ACK muộn = từ chối · Socket ACK rejected · FB báo
   "khách hiện không nhận được".

⑤ DANH SÁCH GỬI TAY TÍNH LẠI LÚC XUẤT FILE
   Trước: con số chụp từ bảng TỔNG HỢP in sớm (log 12:19 in 4 125 trong khi đuôi
   còn chạy 147 s nữa và lật ✅ 5 040 → 5 785).
   Nay: loại ngay lúc đếm mọi ca đã có kết luận cuối (✅ tới nơi / ❌ chốt /
   FB báo không nhận).

⑥ KHÔNG CẮT DANH SÁCH + KÈM LÝ DO TỪNG CA
   In đủ tới 20 000 chat (bỏ câu "còn … chat"), mỗi dòng có thêm lý do cuối.
   Riêng trên log 12:19: 4 125 khai → 2 000 in ⇒ NAY 4 046 khai → 4 046 in.

⑦ MỤC ⛔ MỚI trong file .txt (sau mục 🖐, trước mục ⏳ ĐANG CỨU).

════════════════════════════════════════════════════════════════════
KHÔNG ĐỔI GÌ TRONG ĐƯỜNG GỬI
════════════════════════════════════════════════════════════════════

  fetch(                15 = 15        reply_inbox            10 = 10
  scheduleBuRetry(      16 = 16        scheduleSocketVerify(   3 = 3
  markDelivered(        24 = 24        acquireOutbound(       12 = 12
  wave · pacing · làn · số kênh · số lệnh gửi: KHÔNG ĐỔI.
  `noteManualResend` giảm đúng 1 (ca FB chết chuyển sang `noteFbDead`) — đúng
  yêu cầu, không phải thêm/bớt lệnh gửi.
  `pancake-send-stable.user.js`: không đụng (md5 không đổi).

════════════════════════════════════════════════════════════════════
NGHIỆM THU
════════════════════════════════════════════════════════════════════

  node tools/test-w136.mjs         → 29 đạt · 0 hỏng
  node tools/test-w133.mjs  (w136) → 25 đạt · 0 hỏng
  node tools/test-w134.mjs  (w136) → 14 đạt · 0 hỏng
  node tools/test-w135.mjs  (w136) → 14 đạt · 0 hỏng
  node tools/test-verify.mjs (w136) → 453 kịch bản đều đúng

Test bóc NGUYÊN VĂN hàm từ file phát hành rồi chạy trên CHÍNH log của người
dùng, và có ĐỐI CHỨNG: bản W135 phải TRƯỢT phép kiểm phạm vi biến (bắt được
dòng 5646, 5659) — nếu không thì phép kiểm vô dụng.

Đột biến (chứng minh test bắt được lỗi):
  bỏ khai báo hasExt1545      → 2 đỏ
  1545012 trả về "chết"       → 2 đỏ
  trả lại cắt 2 000           → 1 đỏ
  bỏ lọc "đã có kết luận"     → 1 đỏ

════════════════════════════════════════════════════════════════════
CÒN LẠI — CHƯA LÀM, CẦN ANH DUYỆT
════════════════════════════════════════════════════════════════════

Nhóm lớn nhất còn trong danh sách gửi tay: **792 chat "Socket mất ACK mà chưa
từng thử kênh thứ 2"** (40 % của 2 000 ca đã phân loại ở log 12:19).
Nhóm tương đương đã đo được cứu **81,6 %** (18 756 / 22 982 lần GỬI CỨU trên
38 log). Muốn tự xử lý nhóm này thì phải THÊM 1 LỆNH GỬI cho mỗi ca ⇒ đụng
đúng chỗ có thể sinh tin trùng ⇒ chưa làm, chờ anh duyệt riêng.
