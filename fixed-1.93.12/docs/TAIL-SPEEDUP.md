# Đuôi lô: vì sao 169 s và đã cắt bằng gì (v1.93.13, `w200.124`)

Tài liệu này trả lời đúng một câu hỏi: **lô 19:15:46 đã phát xong 5 345 lệnh trong 27,9 s, tại sao
phải chờ thêm 169,2 s nữa mới chốt bảng, và cắt phần đó bằng cách nào mà không đổi kết quả gửi.**

Mọi con số dưới đây lấy từ chính log của lô đó (bản `1.93.11-w200.123`), không phải ước lượng.

---

## 1. Số đo

| Số trong log | Giá trị | Nghĩa |
|---|---|---|
| `PHÁT … trong 27,9s = 191,28/giây` | 5 345 lệnh / 27,9 s | khâu phát **không** chậm |
| `chờ xác nhận 169,2s` | 169,2 s | **86 % thời gian cả lô nằm ở đuôi** |
| `⏳ Đuôi chờ xác nhận: 4 596 ca vào sổ chờ · lâu nhất 169,1 s` | ca cuối chờ = cả đuôi | ca cuối bị giữ bởi **hạn chờ**, không phải bởi tin đang bay |
| `dò gid 1 028 ca · TB 20 036ms` | 20 s/ca | `lượt 1: 211 ca/TB 3 323 ms · lượt 2: 817 ca/TB 24 352 ms` |
| `Ext chưa rõ 453` · `Ext trả không có gid 0` | 453 / 0 | 453 lệnh dò **không có lệnh nào được Extension trả lời** |
| `Ext dò 4 (đỉnh 14)` | làn dò = **sàn 4** | đúng lúc đuôi cần thoát nhanh nhất thì làn đã co hết cỡ |
| `cache 4 831 · WS 0 · HTTP 0 · Ext 61` | — | trong lô này global_id **chỉ** đến từ cache; WS và HTTP không ra ca nào |
| `ACK OK/rejected/no-ACK = 3 058/1 834/0` · `ACK về MUỘN 0 · áp dụng 0 · im lặng THẬT 0` | — | **không có ACK muộn nào** ⇒ cửa sổ nghe 12 s không phải nguyên nhân đuôi |
| `chốt NGAY vì FB từ chối dứt khoát 0 ca` | 0 | 1 834 ca rejected chốt theo đường khác, không chờ cổng |
| `API NỀN: bắt đầu 453 · OK 0 · từ chối 453` | 453 | nhóm cuối đi làn API bằng `conversation_id`, tất cả `#551` hoặc `#10` |
| `bỏ lệnh dò Ext thứ 2` (mới) | — | xem §3 |

## 2. Chẩn đoán

**(a) Không phải cửa sổ nghe ACK 12 s.** Nếu đuôi là do nghe ACK thì phải thấy ACK muộn hoặc
no-ACK; lô này **0 và 0**. 1 834 ca `FB từ chối lần 1` được chốt ngay khi gói rejected về.

**(b) Không phải khâu phát.** 191,28 lệnh/giây là mức tốt; 27,9 s cho 5 345 chat.

**(c) Đuôi = khâu DÒ global_id, cụ thể là chờ một Extension không trả lời.**

* 1 028 ca phải dò; 817 ca trong đó là "lượt 2" với **TB 24 352 ms/ca**, tức **hai lần chờ 10 s
  nối nhau** (mọi hạn chờ đơn lẻ trong file đều ≤ 10 000 ms — đây là dấu của hai lượt, không phải
  một lượt dài).
* Nhóm nặng nhất: 453 ca mà Extension **không trả lời lần nào** (`Ext chưa rõ 453`,
  `Ext trả không có gid 0`). Mỗi ca vẫn chờ trọn `extWaitMs = 10 000 ms` cho một lệnh **sẽ không
  bao giờ được trả lời**, rồi lại chờ tiếp WebSocket.
* Cùng lúc, `noteGidExtResult` co làn dò ×0,7 sau mỗi 3 lần quá hạn ⇒ `Ext dò` về **sàn 4**. Tức
  cơ chế "thích ứng" đang phạt đúng cái làn cần chạy nhanh nhất: 453 ca × 10 s ÷ 4 làn ≈ **1 130 s
  công làn** dồn vào cuối lô.
* Lỗ hổng gốc: **cầu dao `gidBreaker` chỉ đóng khi Ext TRẢ LỜI mà không có gid**
  (`noteGidFinderNoGid`). Kiểu hỏng nặng nhất — Ext **không trả lời** — không đóng được gì, nên
  không có cơ chế nào dừng việc chờ 10 s/ca.

**(d) Làn API không phải nút cổ chai.** 453 lệnh API được bắn song song trong lúc chờ dò; phần lớn
thời gian của nhóm này là **chờ dò trước khi tới lượt API**.

## 3. Ba thay đổi (C1–C3)

| # | Bệnh (đo được) | Sửa | Test |
|---|---|---|---|
| **C1** | Ext **không phản hồi** thì không có gì đóng đường dò ⇒ 10 s/ca suốt đuôi (`Ext chưa rõ 453`) | `noteGidFinderTimeout()`: **24 lần quá hạn LIÊN TIẾP** ⇒ tạm đóng 30 s (gấp đôi mỗi lần: 60 → 120 → 180 s, trần 180 s), hết giờ tự mở lại để thử. Bất kỳ phản hồi nào của Ext (kể cả "không có gid") đều reset chuỗi và mở lại ngay | J2 (chạy đúng object `gidBreaker` trong userscript) |
| **C2** | Khi đường dò Ext đã đóng, `wsWaitMs` vẫn = 10 000 ms ⇒ **10 s chờ suông/ca** | `gidWaitPlanFor()` (hàm THUẦN): Ext đóng **và** `wsHit = 0` **và** lô lớn ⇒ WebSocket chỉ **2 000 ms**. `wsHit > 0` thì giữ 6 000 ms (không cắt oan khi WS còn ra gid). Lô nhỏ **không đổi** (6 000 / 10 000 như cũ) | J1 (10 ca, gồm cả ca "không được cắt") |
| **C3** | Lệnh dò Ext **thứ hai** (retry +250 ms) vẫn bắn khi làn dò đang ngập ⇒ ca đó chậm thêm tới 10 s, cả hàng đợi chậm theo | `gidExtRetryAllowed()`: chỉ thử lại khi `gidExtLane.waitingCount() === 0`; bỏ thì đi tiếp `onFinderNull()` **y như khi Ext không trả lời** ⇒ không đổi kết luận | J3, J4 |

Không đổi: payload lệnh gửi, hạn chờ Ext 10 000 ms, hạn chờ 1 500 ms cho ca "server nói không có
gid" (1.92.35), cửa sổ nghe ACK 12 000 ms, toàn bộ đường chốt ✅/❌.

## 4. Kỳ vọng

Với **đúng hình dạng lô 19:15** (453 ca dò không được trả lời, WS 0, HTTP 0):

| | Trước (w200.123) | Sau (w200.124) |
|---|---|---|
| chi phí 1 ca trong nhóm 453 | ~10 s chờ Ext **+ xếp hàng trên làn 4** | ~2 s (chỉ nghe WebSocket), **không xếp làn nào** |
| đuôi lô | 169,2 s | ước tính **dưới 60 s** — phải đọc lại `⏳ … lâu nhất` ở lô sau |
| ✅ / ❌ | 3 058 / 2 287 | kỳ vọng **không đổi** (nhóm 453 vốn đã ❌ vì `#551`/`#10`) |

Ước tính này chỉ đúng khi Extension đúng là đang chết. Nếu Extension chỉ **chậm** mà vẫn trả lời
(≥1 phản hồi trong 24 lần quá hạn), cầu dao **không đóng** và mọi thứ giữ nguyên như cũ.

## 5. Đọc log lô sau (6 số)

| Dòng | Số mới | Kỳ vọng |
|---|---|---|
| `🔒 Tạm đóng dò global_id qua Extension: 24 lệnh dò LIÊN TIẾP quá hạn … nghỉ 30s` | — | xuất hiện **≥ 1 lần** khi Ext chết; **không** xuất hiện khi Ext sống |
| `🧭 … · đuôi chờ ngắn (Ext đã đóng, WS chưa ra gid) N ca` | N | ≈ số ca dò sau khi cầu dao đóng |
| `🧭 … · bỏ lệnh dò Ext thứ 2 (làn đang ngập) N ca` | N | > 0 khi làn dò ngập |
| `🧭 … / Ext dò 4 (đỉnh 14) · tạm đóng K lần` | K | = số lần cầu dao quá hạn đã đóng |
| `⏳ Đuôi chờ xác nhận … lâu nhất X s` | X | **phải giảm mạnh** so với 169,1 s |
| `🌐 API NỀN … bắt đầu/OK/từ chối` | — | nhóm 453 vẫn ra `#551`/`#10` (đúng bản chất khách) |

Nếu `Ext` (số gid lấy được từ Extension) tụt mạnh so với 61 của lô trước **và** ✅ tụt theo ⇒ nâng
`TIMEOUT_MAX` từ 24 lên 40 (một chỗ, trong `gidBreaker`).

## 6. Đã cân nhắc và CỐ Ý không đổi

1. **Không nâng `ackListenMs`** (12 s → 30 s): test A4 buộc cổng chứng minh vắng mặt đứng sau cửa sổ
   nghe + 1 s ⇒ nâng nghe là **tăng** đuôi lô, ngược mục tiêu. Lô này cũng chứng minh cửa sổ nghe
   không phải nguyên nhân (`ACK về MUỘN 0`).
2. **Không đóng vĩnh viễn đường dò Ext**: Ext có thể hồi (tab được focus lại). Vì vậy C1 là *tạm
   đóng có hạn + gấp đôi*, và một phản hồi bất kỳ mở lại ngay.
3. **Không bỏ hẳn WebSocket** ở nhóm đuôi: giữ 2 000 ms để vẫn bắt được `threadMappingStoreV2` khi
   `loadThread` về muộn, và trả lại 6 000 ms ngay khi WS có ra gid một lần.
4. **Không hạ `extWaitMs` 10 000 ms**: hạ số này là cắt cả những ca Ext trả lời trong khoảng 2–10 s
   (61 ca trong lô này). C1 chỉ cắt khi đã có **bằng chứng** Ext không trả lời.
5. **Không đụng làn API / danh sách gửi tay**: nhóm 453 ca `#551`/`#10` là khách không còn trong
   hội thoại / ngoài 24 h — không kênh nào gửi được, xem §7.

## 7. "Xử lý cho đúng" các chat ❌ ở cuối — 4 cơ chế đã có

| Nhóm | Cơ chế hiện có | Kết luận hiện tại |
|---|---|---|
| FB từ chối Socket (`1545041`) | ngân sách `extTry1545` (200 ca hoặc 30 ca liên tiếp 0 cứu) → thử Extension 1 lần | 0 cứu được ⇒ đóng ngân sách, **⚠ + danh sách gửi tay** (không chốt ❌ oan) |
| API `#551` "không có mặt" / `#10` "ngoài 24 h" | làn API bằng `conversation_id` (đường gửi tay của app) | **❌ ngay, KHÔNG vào danh sách gửi tay** — đúng chốt của bạn ở 1.93.3: *"chặn là chặn"* |
| ACK rejected muộn | `fbRejectedIds` chặn mọi lần bù trong lượt | ❌, không bắn lại |
| Ca ACK rejected nhưng **chưa** đo Ext | 🛟 chuyển Extension 1 lần (đã sửa ở 1.93.12 mục B1) | chốt theo kết quả Extension |

**Còn thiếu (đề xuất, CHƯA làm):** danh sách "khách đã bị FB báo không nhận" **xuyên lượt** (ví dụ
giữ 24 h trong `localStorage`) để lô sau bỏ qua ngay từ khâu chọn, khỏi tốn 10 s dò + 1 lệnh API
cho mỗi ca. Chưa làm vì nội dung mỗi lô khác nhau và khách có thể quay lại hội thoại — bỏ qua tự
động là quyết định của bạn, không phải của script. Nếu muốn, bật bằng một khoá `localStorage`
riêng để xoá được bất cứ lúc nào.

## 8. Cách nghiệm thu

```bash
node fixed-1.93.12/test-verify.mjs     # kỳ vọng: 432 kịch bản đều đúng (nhóm J1–J4 là của tài liệu này)
```

Test J **chạy CODE THẬT** (trích `gidWaitPlanFor`, `gidBreaker` + 4 hàm cầu dao, `gidExtRetryAllowed`
từ userscript), không so chuỗi chú thích. Đã kiểm bằng đột biến: đổi
`GID_TAIL_SHORT_WAIT_MS = 2000` → `9000` thì J1 **FAIL** ngay.
