# Đối soát `0.5.62_0/` (source extension Pancake v2 trên main) — còn đường nào nhanh hơn?

> Nguồn: `origin/main` @ `511b27a`, thư mục `0.5.62_0/` (16 file, `background.js` 413 KB).
> HAR: 25 file trong repo. Phép đo: đếm pseudo-header `:authority` (chỉ HTTP/2 mới có — HAR của
> Chrome **không ghi** `httpVersion`), `timings.wait`, `timings.blocked`, `_connectionId`, và
> parse thân phản hồi để biết **thành công thật hay không**.
> Kết luận nào cũng kèm file + phép tính. Chỗ nào tôi từng nói sai thì ghi rõ ở §6.

---

## 1. Extension 0.5.62 gửi tin bằng gì?

Đọc `assets/background.js-EHsGnyIc.js`:

| đường | endpoint | dùng cho |
|---|---|---|
| **FB Inbox** | `https://business.facebook.com/messaging/send/` | gửi tin nhắn (mercury params) |
| **IG Direct** | `graphql` `IGDirectTextSendMutation` | tin chữ Instagram |
| **IG Direct ảnh** | `IGDirectMediaSendMutation` | ảnh Instagram |
| **Comment / private reply** | `PageCommSendProductMutation`… | bình luận, trả lời riêng |

Tham số gửi FB inbox (`buildSendParams`):
```
body, offline_threading_id, source=source:page_unified_inbox, timestamp, request_user_id,
__user, fb_dtsg, jazoest, lsd, av, __req, __rev, __spin_r/__spin_t,
specific_to_list[0]=fbid:<globalUserId>, specific_to_list[1]=fbid:<pageId>,
other_user_fbid, message_id, client=mercury, action_type=ma-type:user-generated-message, …
```

**Điểm mấu chốt: host là `business.facebook.com`, KHÔNG phải `pancake.vn`.** Nó là **một origin
khác**, nên có **cổng 6 kết nối riêng**, và quan trọng hơn: nó đi **HTTP/2**.

Bằng chứng HTTP/2 (không suy đoán): mọi request trong `network-log.har` (94/94),
`network-log2.har` (73/73), `logtest4.har` (54/54), `send2.har` (11/11), `send3.har` (45/45)
đều có **pseudo-header** `:authority`, `:method`, `:path`, `:scheme`. Pseudo-header **chỉ tồn tại
trong HTTP/2**. Đồng thời `_connectionId` của 90 lệnh gửi trong `network-log.har` chỉ có **1 giá
trị** ⇒ 90 request dồn vào **1 socket** ⇒ ghép kênh thật.

---

## 2. Đo tốc độ đường đó

| HAR | n gửi | wall | cùng bay max | `wait` p50 | kết quả thật |
|---|---|---|---|---|---|
| `send3.har` | 16 | 13,6 s | 6 | 945 ms | **16/16 thành công** |
| `logtest4.har` | 21 | 6,7 s | 7 | 908 ms | **21/21 thành công** |
| `network-log2.har` | 19 | 3,0 s | 18 | 836 ms | **0/19** — lỗi `1545041` |
| `network-log.har` | 90 | 8,1 s | **42** | 830 ms | **0/90** — 86× `1545041`, 4× `1545012` |

Đọc đúng hai điều:

1. **`wait` không phình khi tăng độ song song.** 90 lệnh cùng bay 42 mà `wait` p50 vẫn **830 ms**
   (bằng mức 1 lệnh). So với `pancake.vn`: cùng bay 7 mà `blocked` đã **16 876 ms**. Đây là khác
   biệt bản chất giữa h2 và h1.1.
2. **Nhưng 0/90 thành công.** `network-log.har` là một lần chạy mà **mọi lệnh đều bị FB từ chối**
   (`1545041 Người này hiện không có mặt` / `1545012 lỗi tạm thời`). Nghĩa là **tốc độ cao đó đo
   trên lệnh thất bại** ⇒ **không được dùng 11,2 tin/s làm mốc**. Chỉ `logtest4` (21/21) và
   `send3` (16/16) là số thật, và chúng đạt **3,1 và 1,2 tin/s** — không nhanh hơn đường Pancake.

**Vì sao 0/90:** 90 lệnh đó gần như chắc chắn thiếu `global_user_id` thật (`other_user_fbid` lấy
từ `BATCH_GET_GLOBAL_ID`). FB nhận đúng `page_id` nhưng sai `fbid` người nhận ⇒ `1545041`.
Bản thân script ta cũng đã gặp đúng lỗi này (ghi trong chú thích `[v1.92.47]`: `1545041` hàng trăm lần).

---

## 3. Đường này có gộp nhiều tin vào 1 request không?

**Không.** `api/graphqlbatch/` chỉ dùng cho `MessengerGraphQLThreadlistFetcher` (tải danh sách
thread), `số query/batch TB = 1,0`, `max = 1` ở cả 4 HAR. Không có batch nào chứa nhiều lệnh gửi.
`buildSendParams` sinh **một** `offline_threading_id` + **một** `message_id` cho **một** tin.

⇒ Giới hạn "1 HTTP request = 1 tin" **không phá được** bằng đường nào đã thấy trong source.

---

## 4. Vì sao `pancake.vn` không có HTTP/2 nữa — đo lại cho đúng

Tôi **đã nói sai** ở lượt trước: "cùng IP, khác giao thức ⇒ không phải Pancake hạ cấp". Đo lại
toàn bộ 25 HAR, chỉ tính **lệnh gửi tin thật** (`POST …/conversations/<id>/messages` + `reply_inbox`):

| HAR | ngày | n | HTTP/2 | HTTP/1.1 | IP |
|---|---|---|---|---|---|
| `tinnhan.har` | 10-17 | 13 | **13** | 0 | 203.205.11.134 |
| `batmesss.har` | 10-19 | 14 | **14** | 0 | 203.171.22.30 |
| `guianh1.har` | 10-21 | 2 | **2** | 0 | 113.20.119.29 |
| `tinnhanthread.har` | 10-28 | 24 | **24** | 0 | 203.171.22.30 |
| `guisot.har` | 10-31 | 1 | **1** | 0 | 203.171.22.30 |
| `send.har` | **11-24** | 51 | 0 | **51** | 113.20.119.41 / .29 |
| `send1/50/100/400.har` | 12-01 | 153 | 0 | **153** | 113.20.119.x · 203.171.22.30 · 203.205.11.134 |

**Kết luận (đảo ngược kết luận cũ):** `203.171.22.30` và `203.205.11.134` **từng trả HTTP/2**
(ngày 10-17 → 10-31) và **nay trả HTTP/1.1** (11-24 → 12-01). Đây là **cùng một máy chủ đổi giao
thức**, chứ không phải "máy khác". Mốc chuyển: **giữa 10-31 và 11-24**.

Và `content.pancake.vn` (CDN ảnh) thì **vẫn còn HTTP/2**: `send1.har` có 82 request h2 tới host đó
trong cùng phiên mà `pancake.vn` chỉ còn h1.1. Nên đây là **hạ cấp ở tầng host/edge của
`pancake.vn`**, không phải trình duyệt, không phải DNS (anh đã thử `8.8.8.8` — vẫn h1.1).

---

## 5. Vậy còn đường nào? — xếp theo mức hiệu quả thật

| # | đường | nhanh hơn được không | bằng chứng |
|---|---|---|---|
| **1** | **WebSocket `/ls_req` tới `edge-chat.facebook.com`** (kênh Socket script đã có) | **Có** — không dính trần 6 | `test123.har`: 2 832 gói / 25,7 s = **110 gói/s**, p50 cách nhau **5 ms**; `_connectionId` không áp dụng vì là WebSocket |
| **2** | `business.facebook.com/messaging/send/` (origin khác, HTTP/2) | **Đo được là nhanh, nhưng chưa chứng minh được là đúng** | cùng bay 42 vẫn `wait` 830 ms; **nhưng 0/90 thành công** ⇒ phải có `global_user_id` thật mới thử được |
| **3** | Giữ làn = 6 + không để làn rỗng trên `pancake.vn` | **Có, ~+38 %** ở lô vừa | `send.har` chỉ dùng 4,3/6 ống ⇒ 4,0 thay vì 6,4 tin/s (xem `HTTP1-TOC-DO.md`) |
| **4** | Đổi DNS / đổi subdomain / Service Worker | **Không** | đã thử và đã bác |
| **5** | Gộp nhiều tin / 1 request | **Không có API** | §3 |
| **6** | Tăng làn > 6 trên `pancake.vn` | **Không** — chỉ tăng `blocked` | `blocked` 16 876 ms, `blocked_queueing` 2 ms |

### Về đường #2 — cần những gì mới dám thử

Đường này **không phải thay thế API Pancake**, mà là gửi **thẳng qua FB** (đúng cái extension
Pancake v2 làm). Điều kiện tối thiểu để một lần chạy không bị `1545041`:

1. `global_user_id` (fbid) **thật** của người nhận — script đã có khâu `dò gid`, đây chính là chỗ
   hay thiếu.
2. Cookie phiên `facebook.com` + `fb_dtsg` + `jazoest` + `lsd` của **đúng tài khoản** đang giữ page.
3. `__req`, `__rev`, `__spin_r`, `__spin_t`, `__hsi`, `__s` khớp phiên — các trường này đổi mỗi
   lần FB deploy; lấy sai ⇒ FB trả `for (;;);{"__ar":1,"error":1357001}` (yêu cầu không hợp lệ).
4. Tab phải **đăng nhập facebook.com** (không chỉ pancake.vn). Nếu chưa, phải mở tab FB để lấy
   phiên — điều này đổi cách vận hành của anh.

Với điều kiện 1–4, kỳ vọng **thật** (không phải 11,2 tin/s đã đo trên lệnh lỗi) là:
`wait` ~850 ms ÷ ? — vì h2 ghép kênh, trần không phải 6 mà là **giới hạn của FB** (~40–50 cùng
bay mới bắt đầu thấy `wait` nhích). Nếu `wait` giữ 850 ms và chịu được 40 cùng bay thì lý thuyết
là **~45 tin/s**. **Nhưng tôi chưa có một HAR nào chứng minh điều đó với lệnh THÀNH CÔNG** ⇒
đây là **giả thuyết cần đo**, không phải kết quả.

---

## 6. Sửa lại những gì tôi đã nói sai

| chỗ | nói cũ | **đúng** |
|---|---|---|
| Kết luận về IP | "cùng IP khác giao thức ⇒ không phải Pancake hạ cấp" | **Sai.** 203.171.22.30 và 203.205.11.134 **từng trả h2** (10-17→10-31), **nay trả h1.1** — cùng máy chủ, đã hạ cấp. `content.pancake.vn` **vẫn h2**. |
| Cách nhận diện h2 | "vắng `Connection`/`Transfer-Encoding` ⇒ h2" | **Yếu.** Cách đúng: **có pseudo-header `:authority`** ⇒ h2. Đã dùng cách này để đo lại toàn bộ 25 HAR. |
| `tinnhanthread` | "h2 (suy từ `_connectionId`)" | **Đúng, và giờ có bằng chứng trực tiếp**: 24/24 lệnh gửi có pseudo-header. Nhưng trong 93 entry của file, chỉ 42 có pseudo-header (phần còn lại là ảnh `content.pancake.vn`) — nên đừng nói "93/93 h2". |
| `2gg.har` | "dùng `fill_admin_name`, không phải gửi tin" | **Đúng**: 315/315 `POST …/messages/fill_admin_name`, **0** lệnh có `reply_inbox`. Nhưng nó **là h2** (647/647 có pseudo-header) ngày **11-14** ⇒ lúc đó `pancake.vn` vẫn còn h2. Mốc chuyển phải tính là **sau 11-14**. |

---

## 7. Việc nên làm ngay (không cần đổi cách vận hành)

1. **Đo tỉ lệ tin đi Socket** trong log (hiện chưa có số này). Socket là đường **duy nhất** đã chứng
   minh không dính trần 6 (110 gói/s). Nếu tỉ lệ Socket thấp thì đó là chỗ mất tốc độ lớn nhất.
2. **Đo % thời gian 6 ống đều bận** — W124 đã có `blocked`/`wait`; thêm "số ống bận" là ra ngay
   mức bão hoà (mục tiêu ≥ 90 %). `send400` = 89 % (tốt), `send.har` = 62 % (kém).
3. **Thử `business.facebook.com/messaging/send/` ở chế độ 1 tin, có kiểm chứng**: chỉ khi
   `global_user_id` là fbid thật và tab đã đăng nhập FB. Đo `wait` + tỉ lệ thành công trên **≥ 20
   lệnh**. Nếu < 95 % thành công thì **bỏ**, không đưa vào đường gửi chính.

---

## 8. Đối soát thêm: OpenAPI của **Botcake Public API v1** (`document (1).yaml`)

File: OpenAPI 3.1.0, `servers: https://botcake.io/api/public_api/v1`, **98 operation** / **26 path gốc**.
Đây là **API công khai của Pancake/Botcake** — khác hẳn `pancake.vn/api/v1` mà script đang gọi.

### 8.1 Có gì đáng giá

| thứ | chi tiết | ý nghĩa với bài toán tốc độ |
|---|---|---|
| **`POST /pages/{page_id}/broadcasts`** + **`/{id}/send`** | tạo **DRAFT** rồi gửi **1 lần cho cả tệp**: `audience.target=customers` (lọc theo tag) hoặc `custom_audiences`, `max_recipients`, `scheduled_at` | **Đây là "gửi hàng loạt" mà tôi từng nói KHÔNG tồn tại.** Một request → N người ⇒ **không còn 1 request = 1 tin** |
| `POST /pages/{page_id}/broadcasts/estimate` | đếm trước số người sẽ nhận, **không gửi gì** | kiểm chứng được quy mô trước khi gửi |
| `GET /broadcasts/{id}` · `/errors` · `/statistic` | thống kê giao + **lý do từng ca thất bại** | thay cho việc tự đoán `1545041` |
| `POST /flows` (`create_flow`, `send_method`) | nội dung 1 block, tối đa **10 card**, nút, quick_reply **13** | nội dung soạn 1 lần, dùng cho cả tệp |
| `POST /flows/send_flow` | `{psid, flow_id, payload}` — gửi **từng người** | vẫn 1 request/người, nhưng nội dung lấy từ flow |
| `POST /marketing_messages/audiences/upload` | `contacts[]` tối đa **500/lần** (phone/email/city…) | nạp tệp khách từ ngoài vào audience |
| `POST /marketing_messages/send_marketing_content` | `{marketing_message_id, message, psid\|subscription_token}` — **DEPRECATED** | vẫn là **1 người/lần** |

### 8.2 Cái giá — phải nói rõ, không bán số đẹp

1. **Chỉ có `marketing_message`** (spec ghi: *"Only marketing_message is available now (Messenger
   marketing messages, **outside the 24h window**, billed per delivery)"*). `standard` /
   `message_tag` / `utility_message` có trong enum nhưng **chưa dùng được**.
2. **Tính tiền theo mỗi lần giao.** Broadcast = quảng cáo trả tiền, cần `campaign_id` +
   `ad_account_id` (`marketing_setup` để kiểm tra đã đủ điều kiện chưa).
3. **Giới hạn 1 marketing message / người / 12 giờ** (broadcast **bỏ qua** người vừa nhận trong
   12 h; sequence step thì **không** bỏ qua). ⇒ Không thể "gửi 3 tin liên tiếp" cho cùng 1 người.
4. **Nội dung không được cá nhân hoá theo từng chat** ở đường broadcast: nội dung là **flow dùng
   chung**, chỉ biến `{{...}}` trong nút URL/coupon. Muốn mỗi chat một câu khác nhau thì phải quay
   lại `send_flow` (1 người/lần) — tức lại dính trần.
5. **Broadcast không "gửi ngay lập tức từng cái"**: nó tạo DRAFT → `send_broadcast` → trạng thái
   `SCHEDULED|IN_PROGRESS` → phải `get_broadcast` để theo dõi. Đây là **hàng đợi của Meta**, không
   phải script điều khiển được nhịp.

### 8.3 Kết luận về file này

- **Có**, đây là thứ hay nhất trong cả 4 lượt: nó chứng minh **"1 request = 1 tin" chỉ đúng với
  `pancake.vn/api/v1`**, không đúng với toàn hệ sinh thái. `broadcast` phá được giới hạn đó.
- **Nhưng** nó **không** cho tốc độ "gửi 1 000 tin trong 2 phút" theo nghĩa script tự bấm: nhịp do
  Meta quyết, và **mỗi tin là một khoản tiền**. Nó đổi bài toán từ *"tối ưu HTTP"* sang
  *"trả tiền để Meta gửi"*.
- Với **1 000 khách khác nhau, nội dung giống nhau, được phép trả tiền**: đây là đường **duy nhất
  không dính trần 6 kết nối** mà vẫn là HTTP.
- Với **nội dung riêng từng chat**: vẫn phải `send_flow` 1 người/lần ⇒ quay lại `docs/HTTP1-TOC-DO.md`
  (trần `6 ÷ wait`) hoặc kênh Socket.

### 8.4 Chưa kiểm chứng được (nên đừng tin vội)

- Spec **không ghi tốc độ**. Không có HAR, không có log nào trong repo chạy đường broadcast ⇒
  **tôi không có số đo** cho đường này. Mọi con số "nhanh bao nhiêu" cho broadcast đều là **giả thuyết**.
- Cần kiểm tra thực tế: `marketing_setup` có `ready_to_send = true` không (cần ad account + có
  subscriber token), và `estimate_recipients` trả về bao nhiêu trên tệp thật của anh.

### 8.5 ĐO LẠI: nội dung các lô lớn CÓ GIỐNG NHAU — nên broadcast dùng được

Trước khi kết luận "không dùng được", phải biết nội dung gửi cho N chat có trùng nhau không
(broadcast dùng **một flow chung** cho cả tệp). Đo bằng cách bóc trường `message` trong
`postData` multipart của **mọi** lệnh `reply_inbox` trong 25 HAR:

| HAR | số lệnh | số **chat khác nhau** | số **nội dung khác nhau** | |
|---|---|---|---|---|
| `send400.har` | 143 | **143** | **1** | 1 nội dung cho 143 chat |
| `send.har` | 51 | **51** | **1** | 1 nội dung cho 51 chat |
| `tinnhanthread.har` | 24 | **24** | **1** | 1 nội dung cho 24 chat |
| `send100.har` | 5 | 5 | 1 | |
| `send50.har` | 4 | 4 | 1 | |
| `batmesss.har` | 13 | 5 | **7** | trả lời tay, nội dung riêng |
| `tinnhan.har` | 13 | 13 | **6** | trả lời tay, nội dung riêng |

**Kết luận đảo ngược:** đúng cái lô **chậm nhất** (`send400`: 143 chat, 143 lệnh, `blocked`
16 876 ms) lại là lô **có 1 nội dung duy nhất** — **đúng hình dạng của broadcast**. Các lô
nội dung riêng (`batmesss`, `tinnhan`) thì nhỏ (13 lệnh) và vốn đã nhanh, không phải chỗ mất tốc độ.

⇒ **Broadcast dùng được cho chính bài toán đang chậm.** Nó không thay thế toàn bộ script; nó thay
đúng cái khâu "bắn cùng một câu cho 1 433 khách".

### 8.6 Điều kiện sống còn (phải đo trước khi tin)

Broadcast **chỉ tới được người có `subscription_token`** và **chưa nhận marketing message trong
12 giờ**. Spec: *"For marketing messages only people with a subscription token not messaged in the
last 12 hours count"*. Nghĩa là **1 433 khách hàng của page KHÔNG đồng nghĩa 1 433 người nhận được**.

Phải kiểm bằng 2 lệnh **chỉ đọc, không gửi gì**:

```
GET  /pages/{page_id}/marketing_messages/setup      → ready_to_send, còn thiếu bước nào
POST /pages/{page_id}/broadcasts/estimate           → đúng bao nhiêu người sẽ nhận
```

- `ready_to_send = false` ⇒ thiếu ad account / subscriber / campaign ⇒ **đường này đóng**, quay lại
  §5 (`6 ÷ wait` hoặc Socket).
- `estimate_recipients` ≪ 1 433 ⇒ chỉ một phần khách nhận được; phần còn lại vẫn phải đi HTTP/Socket.
