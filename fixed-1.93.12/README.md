# fixed-1.93.12 — bản sửa ĐỘC LẬP (không đụng file gốc)

Thư mục này là **bản copy riêng** của userscript đã sửa. Từ nay mọi thay đổi nằm ở đây.

* **Không sửa** `scripts/pancake-send-lite.user.js` (vẫn là `1.93.11-w200.122` như cũ).
* Không sửa `tools/test-verify.mjs`, `version.json`, `release/` của repo.
* Thư mục này **không** nằm trong `npm run build` / `npm run check` ⇒ build của repo vẫn ra đúng bản gốc.

| File | Nội dung |
|---|---|
| `pancake-send-lite.user.js` | Bản sửa, `@version 1.93.17-w200.128` (nội bộ gọi là **1.93.17**) — HTTP/1.1 ⇒ tin chữ ưu tiên làn **Socket** (tự tắt sau 8 ca trượt) |
| `test-verify.mjs` | Bộ test của riêng bản này — đọc chính file userscript **trong thư mục này** (532 kịch bản) |
| `docs/SLOW-ACK-RECOVERY.md` | Logic phục hồi ACK chậm: 3 lớp, 4 lỗ hổng đã vá, cách nghiệm thu |
| `docs/SEND-PATH-EXT-VS-SCRIPT.md` | Đối chiếu hợp đồng extension Pancake v2 `0.5.62` ↔ script (bản đã đánh dấu "ĐÃ SỬA") |
| `docs/TAIL-SPEEDUP.md` | **Đuôi lô 169 s** của lô 19:15: số đo, chẩn đoán, 3 thay đổi C1–C3, cách đọc log lô sau |
| `tools/wire-harness.mjs` | Chạy **nguyên khối mã** "trần kết nối của origin" (v1.93.16) trong môi trường giả: HTTP/1.1 ⇒ siết 6/3/3/2, h2/h3 ⇒ giữ 96, không đọc được ⇒ không đổi gì (21 tình huống) |
| `tools/check-protocol-3.js` | Bản sửa của bản 2 (bản 2 in "(không đo được)" vì bộ đệm Resource Timing đầy 250 entry và vì khác miền thiếu `Timing-Allow-Origin`): nâng/xoá bộ đệm, `PerformanceObserver`, chờ entry, chốt "chỉ Pancake 1.1" hay "cả hệ thống 1.1" |
| `tools/check-protocol-2.js` | Phân biệt HTTP/1.1 do **máy/đường mạng** (proxy/VPN/diệt virus) hay do **Pancake/CDN**: so `nextHopProtocol` của Pancake với Google/jsDelivr + kiểm chéo bằng `curl --http2` |
| `tools/check-protocol.js` | Dán vào Console tab pancake.vn: in bảng host × giao thức (`h2`/`h3`/`http/1.1`) để biết API có bị trần 6 kết nối (~5,5 tin/s) hay không |
| `tools/har-slim.mjs` | Thu nhỏ HAR để vừa giới hạn 25 MB của repo (6–13 MB → 0,3–1 MB), tự che `access_token`/`fb_dtsg`/cookie, đọc được cả HAR **đã bị cắt** (`--repair`) |
| `docs/CHAM-DI-2026-12-01.md` | Soát 3 tệp `send1.har` · `send3.har` · console 12-01: vì sao gửi chậm đi (13,4 → 1,4 tin/s), số đo "trước vs nay" từ các HAR cũ |
| `docs/ACK-BAO-SAI.md` | "Gửi được mà báo không được": block lỗi của **task khác** bị tính cho tin của ta ⇒ ❌ oan; đã bỏ task mark-read + quy lỗi theo `otid`/`task_id` |
| `docs/EXT-0562-NO-RESPONSE.md` | Soát mã extension thật `0.5.62`: vì sao dò gid **không phản hồi**, mã nào FB coi là dứt khoát, sổ `uploadBlocked` 7 ngày của hãng |

## Cách dùng

**Tampermonkey / Violentmonkey:** mở `pancake-send-lite.user.js` trong thư mục này → cài. Nó ghi đè
bản `1.93.11-w200.122` đang cài (cùng `@name`, `@namespace`) — muốn quay lại bản gốc thì cài lại từ
`scripts/pancake-send-lite.user.js`.

**Extension load unpacked:** copy `pancake-send-lite.user.js` này đè lên
`release/botfake-ext/scripts/pancake-send-lite.user.js` **trong bản đang cài trên máy** (không phải
trong repo), rồi Reload extension. `manifest.json` không đổi.

Kiểm tra đang chạy bản nào: tiêu đề panel ghi `1.93.15-W200.126`.

## Chạy test của bản này

```bash
node fixed-1.93.12/test-verify.mjs     # kỳ vọng: 481 kịch bản đều đúng
```

Không cần `npm install` (test không dùng dependency). Bộ test gồm nhóm **I1–I7** (đối chiếu ext
`0.5.62`), **J1–J4** (cắt đuôi lô) và **N1–N4** (sổ bền "FB đã báo không nhận"); mỗi test đã được kiểm
là **FAIL trên bản chưa sửa**.

## Đã sửa gì

### A. Phục hồi ACK về chậm (xem `docs/SLOW-ACK-RECOVERY.md`)

| # | Lỗi ở bản gốc | Bản này |
|---|---|---|
| A1 | Đường **chờ ACK** (không bắn-nhả) gọi `socketPublishSend(...)` **thiếu `opts.lateApply`**, và nhánh gói muộn chỉ `sockLateUnapplied++` rồi **vứt gói** ⇒ FB đã trả lời mà chat vẫn ⚠, vẫn bị kiểm chứng + bắn cứu ⇒ lặp câu | gói muộn đi đúng `classify(resp, true)` ⇒ `lateApply` áp dụng ở **cả hai** đường bắn |
| A2 | ACK muộn = **rejected** trên đường chờ ACK: `outboundLock` còn giữ ⇒ chuỗi bù bị chính nó chặn | `releaseOutbound()` trước khi `scheduleBuRetry` |
| A3 | `settle` trả `"maybe"` trong khi ACK muộn đã chốt ✅ ⇒ 1 chat bị ghi **cả ✅ lẫn ⚠** (lệch sổ, vào danh sách gửi tay) | đã có `deliveredIds` ⇒ trả `{ok:true}` |
| A4 | `.catch` chốt Socket **nuốt lý do lỗi** (đây là đường ẩn `hasExt1545 is not defined` qua nhiều lô) | in `lỗi nội bộ khi chốt kết quả Socket: <message>` + `sendDiag.sockFinalizeErr` (hiện ở dòng 🔔) |

### B. Lỗi đối chiếu extension `0.5.62` (xem `docs/SEND-PATH-EXT-VS-SCRIPT.md`)

| # | Lỗi ở bản gốc | Bản này |
|---|---|---|
| B1 | `const hasExt1545` khai **trong** khối ngân sách nhưng dùng **ngoài** khối ⇒ `ReferenceError` mỗi ca ACK rejected ⇒ nhánh 🛟 "FB từ chối → chuyển Extension 1 lần" **chết hoàn toàn** (1 732 ⚠ / 0 🛟 ở lô 21:19) | khai ở đầu nhánh `deferredToSocketRetry` |
| B2 | `waitForSocketSynced`: `isSocketAlive(undefined) === false` ⇒ **thoát ngay** khi socket chưa được tạo (đúng lúc cần chờ) ⇒ cả lô xếp `['ext','socket']` (log 21:19: thoát 17 ms, 625 chat dồn làn Ext) | chỉ return khi socket **tồn tại mà chết**; van `SOCK_ABSENT_GIVE_UP_MS = 4 000` cho page không bao giờ có socket |
| B3 | `BATCH_GET_GLOBAL_ID` timeout **2 000 ms** trong khi worker phân trang thread-list (app cho 30 000 ms) ⇒ luôn "nạp 0/0 mapping" | **30 000 ms** (lệnh chạy nền, không chậm lô) |
| B4 | `MAKE_MESSENGER_LINK` timeout **5 000 ms** | **10 000 ms** (= ngân sách `extWaitMs` của chính nhánh) |
| B5 | `fd.append('message', text)` có thể ghi literal `"undefined"` vào tin của khách | `text == null ? '' : String(text)` |

Phụ thêm: dòng log 🔔 có thêm 2 số để nghiệm thu — `áp dụng` (gói muộn đã dùng để chốt) và
`lỗi chốt Socket` (phải = 0); `bỏ-vì-thiếu-đường` phải = 0.

### C. Cắt đuôi lô (xem `docs/TAIL-SPEEDUP.md`)

Lô 19:15:46 (5 345 chat, bản `w200.123`): **phát 27,9 s nhưng chờ xác nhận 169,2 s** — 86 % thời
gian cả lô là đuôi. Nguyên nhân đo được: `dò gid 1 028 ca · TB 20 036 ms`, `Ext chưa rõ 453` mà
`Ext trả không có gid 0`, `Ext dò 4 (đỉnh 14)`, `WS 0 · HTTP 0`. Tức mỗi ca chờ 10 s cho một lệnh
Extension không được trả lời, chạy qua một làn đã co về sàn 4.

| # | Lỗi ở bản trước | Bản này |
|---|---|---|
| C1 | Cầu dao dò global_id chỉ đóng khi Ext **trả lời mà không có gid**; Ext **không trả lời** (quá hạn) thì không đóng được gì ⇒ 10 s chờ suông/ca | 24 lần quá hạn **liên tiếp** ⇒ tạm đóng 30 s (gấp đôi 60→120→180 s), hết giờ tự thử lại; **một phản hồi bất kỳ của Ext mở lại ngay** |
| C2 | Đường dò Ext đã đóng nhưng `wsWaitMs` vẫn 10 000 ms | `gidWaitPlanFor()` (hàm thuần): Ext đóng **+** WS chưa ra gid **+** lô lớn ⇒ WS còn **2 000 ms**; `wsHit > 0` giữ 6 000 ms; lô nhỏ không đổi |
| C3 | Lệnh dò Ext thứ 2 (retry +250 ms) vẫn bắn khi làn dò đang ngập | chỉ thử lại khi `gidExtLane.waitingCount() === 0` (bỏ thì đi tiếp y như Ext không trả lời) |

### E. Quy lỗi ACK về ĐÚNG task — hết "gửi được mà báo không được" (xem `docs/ACK-BAO-SAI.md`)

Một `/ls_req` mang nhiều task (ảnh `46`, chữ `46`, mark-read `21`); `classify` (và app @832722) lại
kết luận theo **cả `step`**: có `markOptimisticMessageFailed` mà không có `replaceOptimsiticMessage`
⇒ "chưa đi". Lỗi của task mark-read/tin trước ⇒ ❌ oan cho tin đã đi, và ❌ **không** đi đường kiểm
chứng nên sai là sai luôn.

1. **Bỏ task `label:'21'`** khỏi frame (task chữ đã có `mark_thread_read: 1`) — không đổi payload.
2. **P1/P2** ghi `otid` + `task_id` của mọi task (`myIds`), `myTaskCount = tasks.length`.
3. **P3** frame **≥2 task** ⇒ chỉ tính block lỗi có nhắc mã của ta; lỗi **không** thuộc task nào ⇒
   `noack` (⚠ + kiểm chứng nền), **không** `rejected`. Frame 1 task giữ đường nhanh như cũ.
4. **P4** lưu 3 mẫu thô ACK rejected + in cuối lượt; TỔNG HỢP in `🧯 Bỏ qua N ACK …`.

### F. Trần kết nối thật của origin — HTTP/1.1 thì "96 luồng" là ẢO (xem `docs/CHAM-DI-2026-12-01.md` §16)

Đo 6 HAR: `wait` mỗi tin gần như không đổi (**908 ms** thời HTTP/2 · **1 071 ms** thời HTTP/1.1) ⇒ máy
chủ Pancake không chậm đi. Cái đổi là **số tin bay cùng lúc**: HTTP/2 ghép kênh ⇒ đỉnh **19** lệnh
⇒ 20,9 tin/s; HTTP/1.1 cần 1 kết nối/lệnh, Chrome chặn **6** ⇒ 6/1,071 = **5,6 tin/s**.
Vì vậy lane khai 96 luồng chỉ tạo `blocked` 16 876 ms, không thêm thông lượng.

| # | Trước | Bản này |
|---|---|---|
| W1 | `makeLane(96)` — trần chốt cứng, không đổi được lúc chạy | có `getLimit()`/`setLimit()` (nới = mở ghế ngay; siết = không cắt việc đang chạy) |
| W2 | 96 luồng bất kể giao thức | đọc `nextHopProtocol` của origin: **HTTP/1.1 ⇒ API 6 · đọc lịch sử 3 · tải ảnh 3 · việc phụ 2**; h2/h3 giữ 96 |
| W3 | không biết mình bị trần 6 | 1 dòng `🌐 … siết …` + hàm chẩn đoán `__ssbWire()` |
| W4 | `ctxFetchLane` (AIMD) tự nới lại | siết lại mỗi 2 s khi là HTTP/1.1; đọc lại giao thức mỗi 180 s |
| W5 | — | không đọc được giao thức ⇒ **không đổi gì** (không đoán) |

Lưu ý: việc này **không** làm lô nhanh hơn trần 5,6 tin/s — nó bỏ hàng đợi ảo 17 s và làm kết quả
HTTP về sau ~1,1 s thay vì ~18 s (bớt ca "⚠ chưa rõ" ⇒ bớt lệnh bù). Muốn vượt trần phải đi làn Socket.

### D. Sổ bền "FB đã báo không nhận" — đừng dò/thử lại (xem `docs/EXT-0562-NO-RESPONSE.md`)

Soát mã extension thật `0.5.62` ta thấy: **khâu gửi có hạn 30 s** (`Wc`), còn **khâu dò global_id thì
không có hạn giờ** — `Ee.init()` chỉ trả lời khi `findThread()` xong, mà `findThread` quét **4 loại hội
thoại × tới 200 thread (20/lượt)** rồi còn quay lại `main` với con trỏ mới. Hội thoại đã bị chặn/xoá
không có trong loại nào ⇒ ext trả lời **sau hàng chục giây**, trong khi ta chờ 10 s ⇒ luôn thấy
`Ext chưa rõ` (đúng 453 ca của lô 19:15). Cache của ext chỉ nhớ thread **tìm thấy**.

Đồng thời hãng coi `1545041` / `#551` / `#100` là **không đáng thử lại** (hàm `getErrorHandler` chỉ
cho thử lại `[1357004, 1545012, 1545006, 3252001, 1390008]`), và ext tự giữ sổ `uploadBlocked`
**7 ngày** cho lỗi "tạm thời bị chặn".

| # | Việc | Hệ quả |
|---|---|---|
| N1 | Sổ bền `ssb_dead_conv_v1` (localStorage), TTL **24 h**, trần 20 000, dọn mục cũ nhất | nhớ ca đã chết giữa các lượt |
| N2 | Chỉ ghi khi lý do **dứt khoát**: `1545041` · `(#551)` · `(#100)` · `uploadBlocked` · `CHẶN PAGE`. **Không ghi `#10 ngoài 24h`** | không bỏ oan ca có thể gửi lại |
| N3 | `resolveGlobalId` đọc sổ trước mọi nhánh dò ⇒ trả `null` ngay (0 ms), đi làn **API bằng `conversation_id`** | mỗi ca bỏ được **10 s chờ suông** |
| N4 | Vẫn gửi 1 lần qua API, vẫn chốt theo câu trả lời thật của FB; sổ **không** tự chốt ✅/❌; `forceFind` vẫn dò | không đánh đổi độ đúng |

Xoá sổ khi cần: `localStorage.removeItem('ssb_dead_conv_v1')` rồi F5 (tự hết hạn sau 24 h).

## Đã cân nhắc và CỐ Ý không đổi

1. **Cửa sổ nghe ACK giữ 12 s** (không nâng 30 s): cổng chứng minh vắng mặt
   `BU_PROOF_NOT_BEFORE_MS` buộc phải đứng sau cửa sổ nghe + 1 s (test A4) ⇒ nâng nghe = đuôi lô
   +~17 s cho mọi ca cứu, trong khi số đo gần đây `bucket ACK ≥5 s = 0`.
2. **`GET_GLOBAL_ID_FOR_CONV` giữ 10 000 ms**: trần thật của nhánh là `extWaitMs` trên **đường tới
   hạn của từng chat**; nâng 30 s là lô lớn không chạy nổi.
3. `ackWaitMs` (hạn giữ GHẾ làn) **không đổi** ⇒ tốc độ lô y như bản gốc.
4. Payload Socket/HTTP/Extension **không đổi** so với bản gốc — đã đối chiếu khớp 100 % với app và
   extension 0.5.62 (chi tiết ở `docs/SEND-PATH-EXT-VS-SCRIPT.md` §6).

## Nghiệm thu lô đầu tiên (đọc 5 số ở dòng 🔔 cuối lượt)

| Số | Kỳ vọng | Nếu sai |
|---|---|---|
| `bỏ-vì-thiếu-đường` | **0** | > 0 ⇒ có lối gọi mới quên nối `lateApply` |
| `lỗi chốt Socket` | **0** | > 0 ⇒ đọc dòng ⚠ ngay cạnh (đã in kèm tên lỗi) |
| `áp dụng` | ≥ `ACK về MUỘN đã phân xử` | — |
| `🛟 … chuyển Extension 1 lần` | > 0 khi có ACK rejected | 0 ⇒ B1 chưa ăn |
| `✅ Socket đã sync x/y page sau Nms` | `N` > 0, `x = y` ở lô đầu phiên | 0–20 ms ⇒ B2 chưa ăn |
| `🌐 … đi http/1.1 ⇒ chỉ 6 kết nối: siết …` | hiện **đúng 1 lần** khi origin là HTTP/1.1; `__ssbWire()` cho `lanes.api = 6` | không hiện ⇒ W2 chưa đọc được giao thức (xem `__ssbWire().proto`); `lanes.api = 96` ⇒ W4 chưa siết lại |
| `🔀 HTTP/1.1 ⇒ ưu tiên làn SOCKET cho tin chữ …` | hiện **đúng 1 lần** khi origin là HTTP/1.1 **và** socket page đã sẵn sàng | không hiện ⇒ vẫn đi API trước (5,6 tin/s); hiện rồi mà lô vẫn chậm ⇒ đọc dòng cuối lô xem `Socket:` có tin nào không |
| `🔀 Làn Socket: N lần thử, 0 lần tới ⇒ trả thứ tự về API` | chỉ hiện khi Socket trượt 8 ca liên tiếp | hiện sớm ⇒ làn Socket của page đang chết, không phải lỗi bản này (xem `pageSocketUsable`) |
| `⏳ Đuôi chờ xác nhận … lâu nhất X s` | giảm mạnh so với lô trước (169,1 s ở lô 19:15) | không giảm ⇒ đọc `đuôi chờ ngắn … N ca` / `Ext dò … tạm đóng K lần` để biết C1–C2 có ăn |
| `🔒 Tạm đóng dò global_id qua Extension … nghỉ 30s` | chỉ hiện khi Ext thật sự chết | hiện ở lô Ext sống ⇒ nâng `TIMEOUT_MAX` 24 → 40 |
| `🧭 … · bỏ lệnh dò Ext thứ 2 … N ca` | ≥ 0; > 0 khi làn dò ngập | — |
| `🧭 … · đã biết FB không nhận: sổ bền N mục · bỏ dò M ca` | M > 0 từ lượt thứ 2 trở đi | M = 0 ⇒ N2/N3 chưa ăn (xem `docs/EXT-0562-NO-RESPONSE.md` §8) |
| `🧯 Bỏ qua N ACK báo lỗi của TASK KHÁC` | ≥ 0; > 0 ⇒ đã chặn N ca ❌ oan | luôn 0 ở lô có ảnh + chữ ⇒ gửi `🧪 ACK rejected mẫu` (xem `docs/ACK-BAO-SAI.md` §4) |
| `🧪 ACK rejected mẫu #n: …` | tối đa 3 dòng, chỉ khi có ca rejected | dùng để đọc `task_id`/`otid`/`message_id` trong gói thô |
