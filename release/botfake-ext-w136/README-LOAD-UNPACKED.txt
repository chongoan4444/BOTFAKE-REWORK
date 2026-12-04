BOTFAKE — W141 "TRUY NGUỒN TỪ CHỐI"
1.93.19-W200.141-REJSRC
════════════════════════════════════════════════════════════════════

CÁCH DÙNG
  chrome://extensions → bật Developer mode → "Load unpacked" → chọn THƯ MỤC NÀY.
  (Nếu đang chạy bản cũ: bấm Reload trên thẻ extension, rồi F5 tab Pancake.)

  ĐÂY LÀ BẢN DUY NHẤT NÊN DÙNG. Các folder w133/w134/w135 là bản cũ, giữ để đối
  chiếu. (w136 nay chứa chính W137 — xem "VÌ SAO SỐ HIỆU LỆCH" ở cuối file.)

════════════════════════════════════════════════════════════════════
W141 — "GỬI KHÔNG ĐƯỢC TRONG KHI KHÁCH KHÔNG CHẶN"
════════════════════════════════════════════════════════════════════

ĐO TRÊN 44 LOG — NHÃN "khách không có mặt" ĐẾN TỪ ĐÂU?

  16 094 dòng  ← EXTENSION, mã 1545041 (FB trả lời trực tiếp)
   1 328 dòng  ← SOCKET — CHÍNH SCRIPT TỰ SUY (7,6 %)
     987 dòng  ← API (#551)  ·  6 dòng API (#10)

  ⇒ 94,9 % là FB nói thật. Nhưng 1 328 ca do script tự suy, và TRƯỚC W141
    không có cách nào phân biệt trên log (TỔNG HỢP chỉ in 1 số ❌ gộp).

PANCAKE NÓI GÌ?  `can_inbox=false 0 / 5 902`  (30 log)
  ⇒ Pancake CHƯA TỪNG nói khách nào bị chặn, trong khi cùng lô có hàng nghìn
    dòng "không có mặt". Hai nguồn mâu thuẫn — trước đây không in ra.

LỖI THẬT HAY GIẢ?
  ❌ rồi ✅ trong CÙNG lượt (≤5 phút) : 0 ca   ⇒ chưa có bằng chứng chốt oan
  ❌ rồi ✅ ở lượt khác (< 24 h)      : 1 994   ⇒ KHÔNG kết luận được
                                                  (cửa sổ 24h tính theo tin KHÁCH)

⇒ Vì dữ liệu chưa đủ, W141 KHÔNG đổi nhánh quyết định nào. Nó làm cho lần chạy
  sau TỰ TRẢ LỜI ĐƯỢC.

MỚI TRONG TỔNG HỢP
  "⛔ NGUỒN TỪ CHỐI: Socket(tự suy) n · Ext(1545041 thật) n · API(#551) n
   · can_inbox của CHÍNH các ca đó: false n/N ⇒ n ca do SCRIPT kết luận,
   không do FB"

MỚI TRONG FILE .txt — mục ⛔ FB BÁO KHÔNG NHẬN, mỗi dòng in kèm:
  can_inbox=TRUE (Pancake nói khách VẪN nhận được ⇒ ❌ này BẤT THƯỜNG)
  can_inbox=false
  can_inbox=?    (chưa đọc được dữ liệu chat của ca này — KHÔNG đoán)

⇒ LẦN CHẠY TỚI: tìm dòng `can_inbox=TRUE`. Đó đúng là ca "khách không chặn mà
  vẫn ❌". Có ca đó là có bằng chứng để sửa tiếp; W141 đã có sẵn số trước/sau.

ĐÍNH CHÍNH: chú thích cũ ghi "HAR: can_inbox có mặt 91/91 lần (4 false / 87 true)".
  Kiểm lại cả 12 HAR: can_inbox xuất hiện 0 LẦN ⇒ con số đó không kiểm chứng được.

KHÔNG đổi một lần gửi nào: fetch 15=15 · reply_inbox 10=10 · scheduleBuRetry 16=16
· markDelivered 24=24 · acquireOutbound 12=12 · setLimit 1=1 · publish 5=5
· logFailGrouped 61=61 · API_SEND_PARALLEL 96.

════════════════════════════════════════════════════════════════════
W140 — TÌM LÝ DO CHÍNH GÂY GỬI CHẬM (quét lại 44 log + 12 HAR)
════════════════════════════════════════════════════════════════════

CÁCH ĐỌC NHANH: chạy `node tools/measure-speed.mjs <thư-mục-log>` rồi đọc 4 tầng.
Không cần đoán nữa.

CÙNG SCRIPT · CÙNG 1 PAGE · CÙNG 163 SLOT · CÙNG làn 256×1 · CÙNG "lệnh/ca = 1,00":

  19/11 20:34 → 260 lệnh/s · 165 ok/s        ← kênh KHOẺ
  22/11 21:19 → 260 lệnh/s · 172 ok/s        ← kênh KHOẺ
  17/11 16:27 →  17 lệnh/s ·   9 ok/s        ← kênh YẾU (chênh 15 lần)
  16/11 17:03 →  18 lệnh/s ·  12 ok/s        ← kênh YẾU
  01/12 20:38 →   8 lệnh/s ·   4 ok/s        ← làn API chạm trần 120 ms/lệnh

⇒ LÝ DO CHÍNH: NĂNG LỰC ĐƯỜNG GỬI sụp theo thời điểm, không phải cấu hình script.
  Khi kênh yếu, mỗi lần thử giữ slot lâu hơn ⇒ 163 slot không đủ ⇒ cổng wave bị giữ
  20–105 s/lần. Cổng giữ lâu là TRIỆU CHỨNG, không phải nguyên nhân.

ĐÃ LOẠI TRỪ BẰNG SỐ (n = 33–40 lô):
  %no-ACK (r = −0,16) · ACK TB (r = +0,00) · %thời gian bị cổng giữ (r = +0,36, ngược dấu)
  · số page (mọi lô đều 1) · ảnh · "chứng minh vắng mặt" · làn Ext · làn API
  · SỐ LẦN THỬ: toàn bộ 44 log đều "lệnh/ca = 1,00" ⇒ không lô nào gửi 2 lần.

LÀN API: 8,2 lệnh/s = đúng 121,9 ms/lệnh = đúng trần PACE 120 ms của chính nó.
  ⇒ Lô đi API 100 % KHÔNG THỂ nhanh hơn ~8 lệnh/s (600 ca ≈ 72 s). Đây là chậm ĐÚNG THIẾT KẾ.

NGOẠI SUY (24 lô no-ACK < 10 % — lô bị FB chặn thì số vô nghĩa):
  10 000 ca ⇒ 0,5 phút (tốt nhất) · 2,1 phút (p50) · 1,5 phút (TB)
  20 000 ca ⇒ 1,1 phút · 4,2 phút · 3,1 phút
  "Cả tiếng" chỉ xảy ra khi kênh ở mức 16–20 lệnh/s (16–17/11 và 01/12).

MỚI TRONG LOG: dòng ⏱ in thêm
  "📶 KÊNH KHOẺ/YẾU: X lệnh/s" + khi YẾU thì nói rõ đã loại trừ những gì và
  "tăng làn không giúp".

CÒN LẠI — cần 1 dữ kiện để chốt "vì sao kênh sụp": HAR CÓ WEB SOCKET của một lô
16–20 lệnh/s. Ba HAR hiện có ghi vòng phản hồi WS p50 186–198 ms (đều là lô khoẻ).
  · vòng phản hồi KHÔNG tăng ⇒ nghẽn phía script/trình duyệt;
  · vòng phản hồi tăng ~1–7 s ⇒ FB throttle ⇒ phải GIẢM nhịp, chấp nhận trần thấp.

════════════════════════════════════════════════════════════════════
W139 — LÔ 4 629 CHAT: CHẬM THẬT SỰ Ở ĐÂU (đo từ log của bạn)
════════════════════════════════════════════════════════════════════

Log 04/12 09:20:51 (1.93.16) · 4 629 chat · page có 1 ảnh.

  ✅ 3 355 (72,5 %) · ❌ 1 271 (27,5 %) · 324 s · ĐỈNH 10 s = 262 tin (26,2 tin/s)
  TB cả lô 14,1 tin/s.

  pha 0 → 237 s   : 3 355 ✅ / 5 ❌      (99,85 % — ĐÂY LÀ LÚC GỬI ẢNH)
  pha 237 → 324 s : 0 ✅ / 1 265 ❌      (87 s chỉ toàn lỗi, 15,2 dòng/s)

  ⇒ ẢNH KHÔNG PHẢI NGUYÊN NHÂN. Chậm nằm ở 27 % thời gian cuối lô.
  ⇒ "10–20k tin mất cả tiếng": ở đỉnh 10 000 tin ≈ 6,4 phút, 20 000 ≈ 12,7 phút.
    Cái kéo dài là 27,5 % ca lỗi (1 072 ca "FB từ chối" + 197 ca "không có mặt"),
    không phải tốc độ gửi. Tăng làn KHÔNG cứu được phần này.

LỖI ĐÃ VÁ
  · Sổ "⛔ FB BÁO KHÔNG NHẬN" in 0 chat trong khi có 1 269 ca đã hết đường ⇒
    1 269 ca rơi khỏi MỌI danh sách (không ở "cần gửi tay", không ở "FB báo không nhận").
    Nay đẩy vào sổ ngay tại chỗ chốt ❌.

MỚI TRONG DÒNG ⏱ (TỔNG HỢP)
  "🚦 2 PHA: N ✅ trong Ms (TB x tin/s · ĐỈNH 10 s: y tin = z tin/s) · sau ✅ cuối
   còn K ❌ — chuỗi ❌ dài nhất … ⇒ phần đuôi lô chỉ CÀY LỖI, muốn nhanh phải cắt
   số ca lỗi, KHÔNG phải tăng làn"
  (ĐỈNH là cửa sổ trượt 10 giây THẬT, không phải trung bình gọi nhầm là đỉnh.)

KHÔNG đổi một lần gửi nào: fetch 15=15 · reply_inbox 10=10 · scheduleBuRetry 16=16
· markDelivered 24=24 · acquireOutbound 12=12 · apiSendLane 1=1 · setLimit 1=1
· publish 5=5 · logFailGrouped 61=61 · API_SEND_PARALLEL vẫn 96 · stable md5 không đổi.

CẦN BẠN QUYẾT (em không tự đổi pacing):
  (a) bỏ 200 ca DÒ Extension mỗi lô cho nhóm đã đo 0 % cứu được;
  (b) nhớ chat đã bị FB từ chối ở lô trước để lô sau KHÔNG thử lại (giảm thẳng 27,5 %
      khối lượng, nhưng có thể bỏ sót ca FB đổi ý).

════════════════════════════════════════════════════════════════════
W138 — "GỬI CHẬM KHI GỬI TIN TRONG 24H": ĐO RA NGUYÊN NHÂN
════════════════════════════════════════════════════════════════════

Câu hỏi: lô toàn chat TRONG 24h chậm 17–40× so với lô đi Socket.

  03/12 (10 434 chat, API 1 · Socket 5 039)   → 203,8/giây
  01/12 (   611 chat, API 494 · Socket 35)    →   5,19/giây
  01/12 (   623 chat, API 586 · Socket 36)    →   5,61/giây
  04/12 (   191 chat, API 168 · Socket 21)    →   5,46/giây

ĐO TỪ send400.har (đúng 1 lượt: 170 ca / 15,4 s), 170 POST /messages:

  · blocked (CHỜ ỐNG trong trình duyệt)  p50 16 805 ms · p90 18 188 ms
  · wait    (server Pancake xử lý)       p50  1 114 ms
  · chờ ống chiếm                        91,7 % thời gian request
  · số request THẬT SỰ nằm trên dây       4–7  (không phải 96)
  · cùng lúc: fill_admin_name (191 req, CÙNG host)  p50 40 ms

  ⇒ Chậm KHÔNG phải do server Pancake, KHÔNG do mạng, KHÔNG do làn Socket.
  ⇒ "Trần 6 ống của Chrome" là SỐ SAI với host này: đo được 7 request cùng lúc
    và 13,0 ống thực dùng ⇒ kẹp làn 96 → 6 sẽ BÓP thông lượng, không cứu gì.

LỖI THỨ TƯ CỦA BỘ ĐO (lý do 41/41 log in "entry 0"):
  startApiProtoObserver() được viết ở W126 nhưng KHÔNG CÓ MỘT LỜI GỌI NÀO.
  Đường dự phòng cũng mù: nó hỏi Resource Timing ngay sau khi fetch resolve
  (entry chưa ghi) và 191 fill_admin_name/lượt đã đẩy hết entry ra khỏi buffer.

ĐÃ SỬA
  ① Bật THẬT bộ đo ở đầu lượt + đếm resource cùng host.
  ② Dòng 🔌 in LÝ DO cụ thể khi chưa đo được.
  ③ KHÔNG tự kẹp làn API về 6 nữa (mặc định giữ 96) — theo đúng số đo.
  ④ Ô mới "🚧 Ép 6 ống (để đo)" — MẶC ĐỊNH TẮT. Bật để so blocked p50 giữa
     làn 96 và làn 6 trên cùng một lô. Đây là PHÉP ĐO, không phải bản tối ưu.
  ⑤ TỔNG HỢP in thêm: "🚧 XẾP HÀNG (chờ ống HTTP) TB/p50 … · server TB …"
     kèm câu kết luận phân biệt 2 tầng, chỉ in khi ≥ 8 mẫu.

CÁCH DÙNG ĐỂ CHỐT NGUYÊN NHÂN (1 lần chạy):
  Chạy 1 lô ~200–600 chat trong 24h với ô 🚧 TẮT  → ghi blocked p50 + tốc độ chốt
  Chạy lô tương đương với ô 🚧 BẬT                → so 2 số
    · blocked p50 GIẢM MẠNH, tốc độ không giảm  ⇒ nguyên nhân là hàng đợi
      request trong trình duyệt → tối ưu bằng cách giảm SỐ REQUEST.
    · blocked p50 KHÔNG đổi                     ⇒ không phải số ống; hướng đúng là
      giảm số request (vd gộp fill_admin_name / bỏ lời gọi thừa), KHÔNG tăng làn.

KHÔNG ĐỔI ĐƯỜNG GỬI: fetch 15=15 · reply_inbox 10=10 · scheduleBuRetry 16=16
· markDelivered 24=24 · acquireOutbound 12=12 · apiSendLane 1=1 · setLimit 1=1
· publish 5=5 · stable md5 không đổi.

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

  node tools/test-w141.mjs          → 29 đạt · 0 hỏng  (truy nguồn nhãn từ chối)
  node tools/test-w140.mjs          → 34 đạt · 0 hỏng  (đo lại 44 log)
  node tools/test-w139.mjs          → 38 đạt · 0 hỏng  (phát lại log thật)
  node tools/test-w138.mjs          → 50 đạt · 0 hỏng  (đọc lại chính HAR)
  node tools/test-w137.mjs          → 54 đạt · 0 hỏng
  node tools/test-w136.mjs  (w136)  → 29 đạt · 0 hỏng
  node tools/test-w133.mjs  (w136)  → 25 đạt · 0 hỏng
  node tools/test-verify.mjs (w136) → 453 kịch bản đều đúng

Test bóc NGUYÊN VĂN hàm từ file phát hành rồi chạy trên ca dựng từ CHÍNH số
của log 08:22 / 08:30, và đối chứng số lệnh gửi với bản W136 trước khi sửa.

════════════════════════════════════════════════════════════════════
VÌ SAO SỐ HIỆU LỆCH (w136 nhưng version 1.93.19-W200.141)
════════════════════════════════════════════════════════════════════

w136 là bản phát hành chính đang dùng; W136 → W137 chỉ sửa phần ĐẾM và phần
ĐỌC lịch sử, không đổi đường gửi, nên bản vá được áp TRỰC TIẾP vào
release/botfake-ext-w136/ theo đúng yêu cầu "sửa trực tiếp trên bản mới".
Số hiệu trong file (1.93.19-W200.141-REJSRC) là số THẬT đang chạy — đối
chiếu ở tiêu đề panel và ở dòng 🌊 WAVE.
