BOTFAKE — W137 "ĐẾM ĐÚNG"
1.93.15-W200.137-COUNTFIX
════════════════════════════════════════════════════════════════════

CÁCH DÙNG
  chrome://extensions → bật Developer mode → "Load unpacked" → chọn THƯ MỤC NÀY.
  (Nếu đang chạy bản cũ: bấm Reload trên thẻ extension, rồi F5 tab Pancake.)

  ĐÂY LÀ BẢN DUY NHẤT NÊN DÙNG. Các folder w133/w134/w135 là bản cũ, giữ để đối
  chiếu. (w136 nay chứa chính W137 — xem "VÌ SAO SỐ HIỆU LỆCH" ở cuối file.)

════════════════════════════════════════════════════════════════════
VẤN ĐỀ: 6 CON SỐ IN RA KHÔNG KHỚP SỰ THẬT + 2 LỖ HỔNG CỦA CƠ CHẾ ĐO
════════════════════════════════════════════════════════════════════

Đo trên 2 log người dùng gửi: lô 17 189 chat (04/12 08:22) và lô 1 467 chat
(04/12 08:30, "Gửi nhanh TẮT").

  ① ACK BỊ ĐẾM HAI LẦN. Lô 17 189 phát 16 987 lệnh Socket nhưng in
     "ACK OK/rejected/no-ACK 2 443/0/15 697" ⇒ tổng 18 140 entry, dư 1 153
     — đúng bằng "ACK MUỘN 1 154" của cùng lô.
     ⇒ no-ACK thật ≈ 14 543 (không phải 15 697).

  ② "ACK TB 1 239 ms" chia cho 18 140 trong khi chỉ ~2 443 ca có thời gian
     đo được ⇒ vô nghĩa. p50/p90 thật của chính lô đó: 13 947 / 16 848 ms.

  ③ "Tin cùng nội dung" bị tính là "tin này đã đi". Nội dung là câu mẫu dùng
     lại ⇒ một tin của lần gửi TRƯỚC được chốt ✅ cho lần này (hoặc huỷ một
     lần bù ĐÚNG ⇒ mất tin im lặng).

  ④ Khâu đọc `snippet` BỎ LỌC THỜI GIAN khi thiếu mốc giờ ⇒ nhận tin cũ.

  ⑤ "7 263 ca FB đã từ chối" trong một lô chỉ có 1 467 chat — số tích luỹ từ
     lượt trước, vì `rejectedTotal` không được reset.

  ⑥ "Nút cổ chai là Extension" in ra khi CHỈ CÓ 2 CA đi Ext.

  ⑦ Ngân sách dò Ext đóng được nhưng KHÔNG có đường mở: biến `sinceProbe`
     quyết định việc mở lại không có chỗ nào tăng nó, mà `closed` lại được
     giữ qua các lượt ⇒ MỘT LẦN ĐÓNG LÀ ĐÓNG VĨNH VIỄN.

  ⑧ 1 270 ca ⚠ nhưng danh sách gửi tay chỉ 1 268 → 2 ca "sót" (không gửi
     được VÀ không có trong danh sách tay), không có bộ đếm nào cho biết.

════════════════════════════════════════════════════════════════════
ĐÃ SỬA GÌ (8 chỗ) — KHÔNG THÊM MỘT LỆNH GỬI NÀO
════════════════════════════════════════════════════════════════════

① MỘT TIN = MỘT KẾT QUẢ ACK  (`bookAck` trong `sendViaSocket`)
   Khi ACK về muộn hơn hạn giữ slot, `classify` chạy 2 lần: lần 1 timeout ⇒
   'noack', lần 2 gói thật về ⇒ 'ok'. Cả hai lần đều ghi số.
   Nay lần thứ hai KHÔNG ghi số nữa, nhưng VẪN áp ✅/❌ thật (không đổi quyết
   định gửi). Đếm riêng "phân xử lại N ca (đã chặn ghi N)" để tự chứng minh.

② MẪU SỐ CỦA "ACK TB" = số ca ok/rejected thật, và IN KÈM mẫu số.

③④ DÙNG CHUNG MỘT CỬA SỔ THỜI GIAN (`histTimeIsThisSend`)
   Tin của page khớp nội dung chỉ là bằng chứng nếu mốc nằm trong
   [sentAt − 5 s, sentAt + 120 s]. Thiếu mốc giờ ⇒ 'unknown' (giữ ⚠), không
   đoán. Áp cho cả `historyVerdict` và `snippetVerdict` (bản trước lệch nhau
   5 s vs 60 s, và snippet còn bỏ lọc hẳn khi thiếu mốc).

⑤ `rejectedTotal` (+ `noteDup`) ĐƯỢC RESET mỗi lượt.
   Thêm `noteDup` = số lần ghi lặp cho chat đã có, để giải thích được khoảng
   chênh với "ACK rejected".

⑥ CHỈ KẾT LUẬN KHI ĐỦ MẪU: ≥ 20 ca gửi được qua Ext và ≥ 30 mẫu phản hồi.
   Chưa đủ ⇒ in số + "MẪU QUÁ NHỎ ⇒ CHƯA kết luận được".

⑦ NGÂN SÁCH DÒ EXT MỞ LẠI ĐƯỢC
   · `noteExt1545Skip()` tăng `sinceProbe` ở đúng 3 nhánh bỏ ca ⇒ cửa "dò lại
     1 ca mỗi 200 ca bị bỏ" thật sự chạy;
   · cứu được 1 ca ⇒ mở ngân sách NGAY (in dòng 🔓 kèm lý do đóng cũ);
   · đầu mỗi lượt đo lại từ đầu (Ext bị chặn là trạng thái TẠM THỜI).
   Ngân sách vẫn tự đóng theo PROBE 200 / STREAK_MAX 30 trong cùng lượt.

⑧ ĐỐI SOÁT "SÓT": `countUnsureNotListed()` quét ca ⚠ mà không có trong danh
   sách gửi tay ⇒ in "⛔ SÓT: N ca". Nghiệm thu: phải bằng 0.

════════════════════════════════════════════════════════════════════
KHÔNG ĐỔI GÌ TRONG ĐƯỜNG GỬI
════════════════════════════════════════════════════════════════════

  fetch(                15 = 15        reply_inbox            10 = 10
  scheduleBuRetry(      16 = 16        scheduleSocketVerify(   3 = 3
  markDelivered(        24 = 24        acquireOutbound(       12 = 12
  publish(               5 =  5
  wave · pacing · làn · số kênh · số lệnh gửi: KHÔNG ĐỔI.
  `pancake-send-stable.user.js`: không đụng (md5 không đổi).

════════════════════════════════════════════════════════════════════
CÁCH ĐỌC DÒNG TỔNG HỢP SAU KHI CẬP NHẬT
════════════════════════════════════════════════════════════════════

  📡 SOCKET: ACK OK/rejected/no-ACK a/b/c · ACK TB/max N/M ms (mẫu K ca
     ok/rejected) · phân xử lại X ca (đã chặn ghi Y)
     → KIỂM: a + b + c ≤ số lệnh Socket đã phát.  X phải bằng Y.
     → "ACK TB" giờ chỉ tính trên K ca thật ⇒ số lớn hơn trước là ĐÚNG.

  🛰 Ext: … · gửi được qua Ext n ca  (hoặc "MẪU QUÁ NHỎ ⇒ CHƯA kết luận")
     → KIỂM: n nhỏ thì ĐỪNG tin câu kết luận nút cổ chai.

  🛟 Dò Ext cho ca FB từ chối: … · bỏ vì ngân sách đóng N ca (mỗi 200 ca ⇒
  dò lại 1 ca)
     → N là số ca THẬT SỰ bị bỏ vì ngân sách trong LƯỢT NÀY.

  ⛔ SÓT: N ca ⚠ KHÔNG có trong danh sách gửi tay
     → phải bằng 0. Khác 0 là lỗi của sổ, báo lại ngay.

  🔓 MỞ LẠI ngân sách dò Extension …  /  🔓 Ngân sách dò Extension MỞ LẠI
  cho lượt này (lượt trước đã đóng: …)
     → hai dòng này chứng minh cầu dao không còn kẹt vĩnh viễn.

════════════════════════════════════════════════════════════════════
NGHIỆM THU
════════════════════════════════════════════════════════════════════

  node tools/test-w137.mjs          → 54 đạt · 0 hỏng
  node tools/test-w136.mjs  (w136)  → 29 đạt · 0 hỏng
  node tools/test-w133.mjs  (w136)  → 25 đạt · 0 hỏng
  node tools/test-verify.mjs (w136) → 453 kịch bản đều đúng

Test bóc NGUYÊN VĂN hàm từ file phát hành rồi chạy trên ca dựng từ CHÍNH số
của log 08:22 / 08:30, và đối chứng số lệnh gửi với bản W136 trước khi sửa.

════════════════════════════════════════════════════════════════════
VÌ SAO SỐ HIỆU LỆCH (w136 nhưng version 1.93.15-W200.137)
════════════════════════════════════════════════════════════════════

w136 là bản phát hành chính đang dùng; W136 → W137 chỉ sửa phần ĐẾM và phần
ĐỌC lịch sử, không đổi đường gửi, nên bản vá được áp TRỰC TIẾP vào
release/botfake-ext-w136/ theo đúng yêu cầu "sửa trực tiếp trên bản mới".
Số hiệu trong file (1.93.15-W200.137-COUNTFIX) là số THẬT đang chạy — đối
chiếu ở tiêu đề panel và ở dòng 🌊 WAVE.
