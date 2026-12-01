# Đối chiếu đường GỬI: extension Pancake v2 `0.5.62_0` ↔ `scripts/pancake-send-lite.user.js`

Trạng thái: **đã đối chiếu VÀ đã sửa** trong `1.93.11-w200.123` · Ngày: 2026-11-25
Bản script được soát: `scripts/pancake-send-lite.user.js` — `1.93.11-w200.122` → nay `.123`
Phần phục hồi ACK chậm có tài liệu riêng: `docs/SLOW-ACK-RECOVERY.md`.

---

## 0. Nguồn & phương pháp

| Nguồn | Vai trò |
|---|---|
| `/tmp/mainrepo/0.5.62_0/assets/background.js-EHsGnyIc.js` (412 999 B) | **Ground truth** — service worker thật của extension Pancake v2 0.5.62: nơi nhận lệnh từ web app và thực thi `REPLY_INBOX_PHOTO`, `UPLOAD_INBOX_PHOTO`, `SEND_COMMENT`, `BATCH_GET_GLOBAL_ID`, `GET_GLOBAL_ID_FOR_CONV`, `MAKE_MESSENGER_LINK` |
| `/tmp/mainrepo/0.5.62_0/assets/contentscript.js-9v5GTH37.js` | Cầu nối page ↔ worker, `__ExtensionAdapter__.send()` (timeout, xoá `pendingMessages`, hình dạng response) |
| `_app-9331d46f21a84eb1.v6.js` (repo root) | Bundle web app Pancake — phía **gọi** extension và phía gửi song song qua Socket/HTTP (`sendMessage`, `buildRequestBody`, `findGlobalId`, `dr`) |
| 12 file `*.har` trong repo | Bằng chứng request/response thật (`batmesss.har`, `tinnhan.har`, `guisot.har`, `network-log.har`, …) |
| `docs/LOG-HAR-CROSSCHECK.md`, `docs/LO-2119-DON-EXT.md` | Số đo log các lô 21:19 / 10:04 / 19:48 … dùng để xác nhận hệ quả |

Cách làm: trích xuất từng chỗ extension **destructure** payload (hợp đồng đầu vào) và từng chỗ nó `post` kết quả (hợp đồng đầu ra), rồi so với payload script dựng và cách script đọc kết quả. Riêng phần "biến ngoài phạm vi" (nguồn `ReferenceError`) được kiểm bằng bộ phân tích scope thật (`acorn`, tôn trọng hoisting / `var` / `switch` / `catch`) chứ không bằng đọc mắt.

---

## 1. Hợp đồng thật của extension 0.5.62

Adapter (`contentscript.js`) là mấu chốt — **đây là lý do các con số timeout quan trọng**:

```js
send(e, { timeout: t = 30000 } = {}) {
  const id = ++this.taskId;
  this.pendingMessages[id] = resolve;
  window.postMessage({ type: 'EXTENSION_TASK', ...e, taskId: id }, '*');
  setTimeout(() => { if (this.pendingMessages[id]) { delete this.pendingMessages[id]; resolve({ success:false, data:null, _timeout:true }) } }, t)
}
```

⇒ **Hết `timeout` là adapter XOÁ chỗ nhận.** Phản hồi của extension về sau bị vứt im lặng. Vì vậy `timeout` phải lớn hơn thời gian làm việc thật của worker, không phải chỉ lớn hơn "thời gian phản hồi thường thấy".

| Lệnh | Payload vào (destructure trong worker) | Trả về | Việc worker thực sự làm | Timeout app dùng |
|---|---|---|---|---|
| `REPLY_INBOX_PHOTO` | `pageId, convId, message, files, attachmentType, taskId, threadId, threadKey, globalUserId, platform, isBusiness, photoUrl, photoUrls, conversationUpdatedTime, customerName, from, replyMessage, accessToken, tryResizeImage, contentIds, igPageId, isIGD` | **SUCCESS:** `{taskId, pageId, convId, messageId, globalUserId, timestamp, unreliableTimestamp, messageCreatedRange, retryReason}` — và `messageId` là **`undefined`** khi response FB có `error_payload` (`parseSuccessResponse`: `error_payload ? {} : {…}`) · **FAILURE:** `{taskId, pageId, convId, error}` với `error` = `{errorDescription, fbErrorCode}` / `{success:false, retryReason:'execute task timeout'}` / `{success:false, canRetryUsingSocket:true, retryReason:'blocked_3252001', fbErrorCode}` / `undefined` (lỗi mạng) | `sendInbox()`: dựng `specific_to_list=[fbid:gid]`, `other_user_fbid=gid` (tự resolve gid khi thiếu), POST `graphql` `useSendMessageMutation` | mặc định 30 s |
| `UPLOAD_INBOX_PHOTO` | `pageId, convId, taskId, uploadId, photoUrl, name, platform` | `UPLOAD_INBOX_PHOTO_SUCCESS {taskId, uploadId, fbId, previewUri}` | upload ảnh lấy `fbId` `is_reusable=false` | 30 s |
| `SEND_COMMENT` | `type, pageId, fbPageId, postId, commentId, stickerId, message, mentions, platform, currentPageName, conversationId, accessToken` (+`photoUrl`) | `SEND_COMMENT_SUCCESS {taskId, messageId, timestamp}` | `privateReply` / `comment` mutation | 30 s |
| `BATCH_GET_GLOBAL_ID` | `{pageId, isBusiness, docId, timeRangeMin}` | `{threadsWithGlobalId:[{threadId, globalId, updatedAt,…}]}` · `null` khi lỗi | `Ct.init()`: **phân trang thread-list 50/lần tới 250 thread**, mỗi trang 1 `graphqlbatch`; **từ chối chạy nếu thiếu `docId`** (`Missing doc_id`) | 30 s |
| `GET_GLOBAL_ID_FOR_CONV` | `{pageId, convId, threadId, threadKey, globalUserId}` | `{taskId, globalId}` | `k_.handleFacebook` → `Ee.init()` dò gid qua tới 4 nguồn (graphql, threadlist, …) | 30 s |
| `MAKE_MESSENGER_LINK` | `{pageId, convId, threadId, threadKey, globalUserId}` | `{taskId, link}` | như trên (`Ee.init()`) rồi ghép link `m.me` | 30 s |
| `PRELOAD_DOC_IDS_CANDIDATE` | `{pageId, isBusiness}` | `{taskId, docId}` | dò `doc_id` của page | 30 s |

Ghi chú quan trọng suy ra từ bảng này:

* `convId` và `threadKey` là **hai trường khác nhau** (worker dùng `convId` cho URL conversation, `threadKey` cho payload FB). Script đã gửi `convId = thread_key` và **không** gửi `threadKey` ⇒ extension tự lấy `threadKey = convId`. Đúng như app.
* `files`/`photoUrls`/`contentIds` là các trường **tuỳ chọn theo loại**: `SEND_TEXT_ONLY` không cần.
* 3 lệnh tra gid (`GET_GLOBAL_ID_FOR_CONV`, `MAKE_MESSENGER_LINK`, `BATCH_GET_GLOBAL_ID`) đều là **HTTP nhiều vòng** trong worker ⇒ chúng là nhóm dễ vượt timeout nhất.

---

## 2. Đối chiếu đường SOCKET

| Hạng mục | App (`sendMessage` @832660) | Script | Kết luận |
|---|---|---|---|
| Khung `/ls_req` | `{epoch_id, version_id:"9942677559150662", tasks:[…]}` | y hệt | ✅ |
| Task text | `label:"46"`, `send_type:1`, `source:4456448`, `mark_thread_read:1`, `otid`, `text`, `thread_id`, `sync_group:205` | y hệt (`source:4456448`) | ✅ **không phải 0** — xem §6 |
| Task ảnh | `label:"46"`, `attachment_fbids:[…]`, `send_type:3`, `source:0`, `text:null`, `mark_thread_read:0` | y hệt | ✅ |
| Task sticker | `label:"46"`, `send_type:2`, `source:4456448`, `sticker_id` | không hỗ trợ | ⚪ ngoài phạm vi tool |
| Task đánh dấu đã đọc | `label:"21"`, `last_read_watermark_ts:Date.now()`, `sync_group:205` | y hệt | ✅ |
| `otid` | `BigInt('0b' + Date.now().toString(2) + random 22 bit).toString()` | `epochId()` 4574–4582 giống hệt | ✅ |
| Phán xử ACK | `replaceOptimsiticMessage` / `markOptimisticMessageFailed`; chỉ `failed>0 && replaced==0` ⇒ fail; **sau đó còn chờ `insertMessage` để xác nhận đã chèn thật** | dùng đúng 2 block-action đó (4945–4947); thêm luật chặt hơn: không có `replaced` mà payload mang `error`/`error_code`/`success:false` ⇒ **`noack` (không rõ)**, không chốt ✅ (4968–4973) | ✅ (script **chặt hơn** app — an toàn) |
| Ảnh fail + chữ ok | app coi là fail chung | script tách `photo_failed_text_ok` → upload `fbId` mới, bắn bù riêng phần ảnh (4956–4959, 5223–5242) | ✅ (script tốt hơn) |
| Ngủ trước khi publish | `await _vH(1000)` sau `initSocket` | không ngủ, nhưng `isSocketSynced` = `connectAt+1000 && requestId≥1` (4617–4622) | ✅ tương đương |

**Không có sai lệch hợp đồng ở đường Socket.** Sai lệch nằm ở *thời điểm chọn kênh* và ở *nhánh xử lý sau khi FB từ chối* — xem LỖI 1 và LỖI 2.

---

## 3. Đối chiếu đường HTTP API (`reply_inbox`)

App `buildRequestBody()` @≈949 064 vs script `buildInboxSend()` 3254–3319:

| Trường | App | Script | Kết luận |
|---|---|---|---|
| `action` | `reply_inbox` | `reply_inbox` | ✅ |
| `message` | chỉ khi `content.text != null` | **luôn** `fd.append('message', text)` (3305); nhánh JSON dùng `text == null ? '' : text` (3283) | ⚠ P3 — xem LỖI 4 |
| `is_record_ctx_7_days` | chỉ khi `dr()` đúng | chỉ khi `isRecordCtx7Days()` đúng (3304 / 3298) | ✅ |
| 1 ảnh | `content_id, attachment_id, content_url, width, height` | đúng thứ tự đó (3311–3315) | ✅ |
| ≥2 ảnh | JSON `content_ids[], attachment_ids[], content_urls[], dimensions[{width,height}]` | y hệt (3281–3289) | ✅ |
| `send_by_platform` | `web` | `web` (3317) | ✅ |
| Thứ tự multipart | `action` → `is_record_ctx_7_days` → `message` → ảnh → `send_by_platform` | y hệt | ✅ |
| Đọc lỗi | `e_code` / `e_subcode` | `e_code`/`e_subcode` (3115–3119, 3681–3685) | ✅ |
| `dr()` ↔ `isRecordCtx7Days` | platform ∈ fb/ig/wa · last-customer-interactive < 1 ngày ⇒ false · `ctx_7_days_enabled` · `ad_clicks` ≤ 7 ngày, `type ∈ ['ads', null, undefined]` | 2949–3002 tái hiện đủ, kể cả luật "không có ad_clicks ⇒ false" | ✅ **không sai lệch** |

HAR xác nhận: 19/19 request có cờ ⇒ `success:true`; 24/24 request thiếu cờ ⇒ `e_code 10 / e_subcode 2018300`; body thành công `{"id":"m_…","success":true,"original_error":null}`.

---

## 4. Đối chiếu đường EXTENSION (`REPLY_INBOX_PHOTO`)

Payload script (`sendViaExtension`, ≈5850–5880):

```js
{
  type: 'REPLY_INBOX_PHOTO',
  pageId, convId: full.thread_key, message: text,
  globalUserId: gid, platform: 'facebook', isBusiness: false,
  conversationUpdatedTime, customerName, from,
  attachmentType: photo ? 'PHOTO' : 'SEND_TEXT_ONLY',
  files: [...fbIds], photoUrl, photoUrls, contentIds: [...]
}
```

Đối chiếu `sendInbox()` trong worker:

| Hạng mục | App | Script | Kết luận |
|---|---|---|---|
| `attachmentType` | `"PHOTO"` / `"SEND_TEXT_ONLY"` / `"REPLY_MESSAGE"` / … | `PHOTO` / `SEND_TEXT_ONLY` | ✅ nằm trong whitelist `["VIDEO","PHOTO","STICKER","SEND_TEXT_ONLY","REPLY_MESSAGE","FILE","AUDIO"]` |
| `convId` | `w.thread_key` | `full.thread_key || …` | ✅ |
| `threadKey` | không gửi (worker tự suy) | không gửi | ✅ |
| `globalUserId` | có | có, thiếu thì worker tự resolve | ✅ |
| `isBusiness` | `!1` | `false` | ✅ |
| `conversationUpdatedTime` | `Date.parse(updated_at + 'Z')` | y hệt + chặn `NaN` | ✅ (script tốt hơn) |
| `customerName` | `from.username \|\| from.name` | y hệt | ✅ |
| `files` | `[fbId]` (bắt buộc cho ảnh) | `[fbId]` / `photoUrls` | ✅ |
| `contentIds` | `photos.map(id)` | `[]` khi text | ✅ |
| Đọc FAILURE | ưu tiên `errorDescription` → `error` → `fbErrorCode`/`code` → `retryReason` | 6077–6082: `errorDescription` → `d.error.errorDescription` → `errorMessage`/`error`/`reason` → `retryReason` → `code`/`fbErrorCode`, kể cả bóc chuỗi JSON (6068–6076) | ✅ khớp cả 4 hình dạng lỗi thật (kể cả `error: undefined`) |
| `retryReason === 'execute task timeout'` | — | coi là **chắc chắn chưa gửi** | ✅ đúng ngữ nghĩa worker |
| `res.success` không kèm `messageId` | — | **không** tin: đánh ⚠ + kiểm chứng lịch sử nền, không bắn lại (6026–6032) | ✅ đúng (worker trả SUCCESS cả khi `error_payload` tồn tại ⇒ `messageId` có thể `undefined`) |
| **Timeout adapter** | 30 000 ms (mặc định) | **giữ chỗ 60 000 ms** (`EXT_ADAPTER_HOLD_MS` 7565) + soft 2,5–9 s để **bắt phản hồi muộn** (7565–7580) | ✅ tốt hơn app |

**Không có sai lệch hợp đồng ở đường Ext.** Toàn bộ vấn đề Ext nằm ở *ngân sách timeout của 3 lệnh tra gid* (LỖI 3) và ở chỗ *nhánh chuyển sang Ext không bao giờ chạy* (LỖI 1).

---

## 5. LỖI PHÁT HIỆN

### LỖI 1 — `hasExt1545` ngoài phạm vi khối ⇒ `ReferenceError`, đường bù Extension **chết hoàn toàn** 🔴 P0 — ✅ ĐÃ SỬA (1.93.12)

**Khai báo:** dòng **5508**, bên trong `if (!sockRetryBudgetAllows(sockRetryBudgetState)) {` (mở **5501**, đóng **5563**).

**Sử dụng ngoài khối:**

* **5603** `if (hasExt1545 && extFallback1545Allowed() && !conv.__extFallback1545) {`
* **5616** `+ (hasExt1545 ? ' · ngân sách dò Ext đang đóng' : ' · không có Extension')`

**Kiểm chứng tĩnh (không phải suy đoán):** chạy bộ phân tích scope bằng `acorn` trên toàn bộ 15 687 dòng, tôn trọng hoisting/`var`/`switch`/`catch`/thuộc tính object ⇒ **đúng 2 chỗ** tham chiếu biến không tồn tại trong toàn file, chính là 2 dòng trên. Không còn lỗi kiểu `ReferenceError` nào khác.

**Chuỗi sự kiện dẫn tới chết im lặng:**

```
pageLane(...) → socketPublishSend → ACK 'rejected' (không phải recipientUnavailable)
  → settleAndFinalize → settleSocketResult (5252…, 5494 res.deferredToSocketRetry)
  → finalizeSockBg (5468…) → 5546 recipientUnavailable? không
  → 5603  throw ReferenceError: hasExt1545 is not defined
  → .catch tại 5657: xoá sockFiredPending + __botfakeTrackStatus__(id,'uncertain')
     ⚠ KHÔNG in một dòng log nào, không ghi sổ ✅/❌, không vào TỔNG HỢP
```

**Hệ quả đo được:**

1. Nhánh 🛟 "FB từ chối → chuyển Extension 1 lần" (5603–5612) **không bao giờ chạy** ⇒ 0 dòng 🛟, đúng như `docs/LO-2119-DON-EXT.md` ghi (1 732 ca ⚠ / 0 🛟). Ở lô 19:48 cùng nhánh này từng cứu **102/103 ca (99 %)** — nay mất trắng.
2. 5616 là mã chết (5603 luôn ném trước).
3. Chat bị chốt `uncertain` bằng một đường **không ghi sổ** ⇒ lệch số giữa "TỔNG HỢP" và "CẦN GỬI TAY" (đúng loại lệch đã thấy ở lô 21:05: 630 rejected ↔ 612 ⚠).
4. Vì `settleOnce.used = true` đã bật trước khi ném, ca đó **không được phân xử lại** — mất luôn khả năng tự đính chính ⚠→✅ của nhánh đó.

**Phạm vi kích hoạt:** mọi lô có `wave200Mode` (đường chính của lô lớn: 12891, 13043) và có ≥1 ACK `rejected` không kèm "khách không nhận được" ⇒ tức **mọi lô thật**.

**ĐÃ SỬA:** khai báo `hasExt1545` được kéo lên **đầu nhánh** `if (res && res.deferredToSocketRetry …)` (ngay sau `releaseOutbound`), bản khai trong khối ngân sách bị xoá. Không đổi một dòng logic ngân sách nào. Test chống tái phát: **I1** (`npm test`) — quét ngoặc nhọn giữa chỗ khai và chỗ dùng, bộ đếm xuống âm ⇒ ngoài phạm vi; đã kiểm là FAIL trên bản 1.93.11.

---

### LỖI 2 — `waitForSocketSynced` coi "chưa có socket" là "socket chết" ⇒ cả lô rơi vào làn Ext 🟠 P1 — ✅ ĐÃ SỬA (1.93.12)

```js
4628  while (Date.now() < deadline && !state.stopRequested) {
4629    const s = helper && helper.SOCKETS && helper.SOCKETS[pageId];
4630    if (!isSocketAlive(s)) return s;        // ← SOCKETS[pid] chưa tồn tại ⇒ return NGAY
```

`isSocketAlive(undefined) → false` (4603). Nghĩa là trong **đúng khoảng thời gian hàm này sinh ra để chờ** (app `initSocket` trả về trước khi WebSocket bắt tay xong, ~400 ms subscribe `/ls_resp`, ~1 000 ms mới sync), hàm lại thoát tức thì.

Đường đi:

* `warmUpSockets` (9128): nếu `window.__MqttHelper__` chưa có ⇒ `return` tại 9141, **không tạo** `socketWarmPromises[pid]`. Nếu có ⇒ tạo promise nhưng bên trong gọi `waitForSocketSynced(h, pid, 2500)` (9163) — gặp 4630 là xong ngay, rồi **xoá** promise (9164).
* `waitSocketsReadyForSend` (9195) khi đó chỉ còn `waitForSocketSynced(h, pid)` (9212) ⇒ cũng xong ngay ⇒ `Promise.race` trả `'ready'` sau **~0–20 ms**.
* `isPageSocketReady` = false ⇒ `pickBestDirectOrder` (7866) xếp `['ext','socket']` ⇒ Ext trả lời trước (0,8–2 s) và **thắng** ⇒ Socket không bao giờ được thử.

**Bằng chứng log:** `docs/LOG-HAR-CROSSCHECK.md` §3 / `LO-2119-DON-EXT.md`: dòng chờ Socket thoát sau **17 ms** với 0 page ready ⇒ 625 chat dồn sang làn Ext (128 ghế) trong khi làn Socket (64–96 ghế) trống.

**Hệ quả:** mất 3–4× tốc độ của cả lô và tăng tải làn Ext — nguồn của chuỗi lỗi Ext/1545041 về sau.

**ĐÃ SỬA:** (a) chỉ `return` khi `s` **tồn tại mà chết**; `!s` ⇒ chờ tiếp theo đúng hạn `maxWaitMs` của người gọi (nhịp 25 ms, không thêm hạn chờ mới); (b) van chống trả phí: page không hề có socket sau `SOCK_ABSENT_GIVE_UP_MS = 4 000 ms` ⇒ trả ngay, và mốc này bị xoá mỗi khi có gói `initSocket` mới (`warmUpSockets`, `ensureAliveSocket`) để lần thử mới lại được chờ đủ.

Lưu ý thêm: `socketWarmPromises[pid]` không cần sửa — nó gọi chính `waitForSocketSynced` bên trong, nên hành vi đúng theo. Test: **I2 + I7** (I7 chạy hàm thật: socket xuất hiện sau 250 ms ⇒ phải chờ ≥ 200 ms; socket đã có mà chết ⇒ trả ngay; page không bao giờ có socket ⇒ tôn trọng hạn chờ rồi trả `undefined`).

---

### LỖI 3 — Ngân sách timeout của các lệnh tra gid ngắn hơn công việc thật của extension 🟠 P1 — ✅ ĐÃ SỬA một phần (1.93.12), phần còn lại là đánh đổi tốc độ có chủ ý

| Lệnh | Script | App | Worker thật làm gì trong khoảng đó |
|---|---|---|---|
| `BATCH_GET_GLOBAL_ID` | **2 000 ms** (9039) | 30 000 ms | phân trang thread-list 50/lần, tối đa 250 thread, mỗi trang 1 `graphqlbatch` |
| `MAKE_MESSENGER_LINK` | **5 000 ms** (4360) | 30 000 ms | `k_.handleFacebook` → `Ee.init()` dò gid qua tới 4 nguồn |
| `GET_GLOBAL_ID_FOR_CONV` | 10 000 ms (`extWaitMs`, 4188) — **giữ nguyên** | 30 000 ms | như trên; trần thật của nhánh là `extWaitMs` (timer ở đầu làn) |
| `UPLOAD_INBOX_PHOTO` (Ext) | 25 000 ms (6363) | 30 000 ms | upload ảnh + tạo `fbId` | ✅ gần đúng |
| `REPLY_INBOX_PHOTO` (Ext) | 60 000 ms + bắt muộn | 30 000 ms | gửi tin | ✅ tốt hơn |

Vì adapter **xoá `pendingMessages[taskId]` khi hết `timeout`** (§1), 2 000 ms cho `BATCH_GET_GLOBAL_ID` gần như chắc chắn = "nạp 0 mapping" mỗi page mỗi phiên (mà lệnh này chỉ chạy **1 lần/page**), và 10 s cho `Ee.init()` cắt ngang đúng ca chậm — đúng nhóm ca mà `findGlobalId` của app vẫn kiên nhẫn chờ tới 30 s.

**Hệ quả:** `gidUnknown` cao ⇒ nhiều ca rơi xuống làn API/conversation_id hoặc bị chốt ⚠ dù extension vẫn đang làm việc bình thường.

**ĐÃ SỬA:**
* `BATCH_GET_GLOBAL_ID`: **2 000 → 30 000 ms**. Đây là lỗi rõ ràng nhất — lệnh chạy **nền**, không chat nào chờ, và nó là đường nạp `global_id` HÀNG LOẠT duy nhất (1 lệnh/page). 2 s gần như bảo đảm "batch nạp 0/0 mapping" (đúng số đo 28 log).
* `MAKE_MESSENGER_LINK`: **5 000 → 10 000 ms**. Không đặt 30 s vì **trần thật** của nhánh này là `extWaitMs = 10 000 ms` (timer ngay đầu làn, dòng 4304): đặt adapter lâu hơn cũng bị timer cắt, chỉ làm phản hồi muộn bị vứt.
* `GET_GLOBAL_ID_FOR_CONV`: **giữ 10 000 ms**, và nó vốn đã bằng `extWaitMs` nên nhất quán. Nâng lên 30 s nghĩa là mỗi chat chưa có gid giữ worker tới 30 s ⇒ lô 5 000 chat không thể chạy. Nhánh `shortNoGidWait` (1 500 ms) chỉ áp dụng khi server đã nói rõ "không có gid".

Nguyên tắc đúng ở đây là "thời gian chờ ≥ thời gian làm việc thật" cho các lệnh **nền / không ai chờ**; còn lệnh nằm trên đường tới hạn của từng chat thì trần là ngân sách của chính chat đó, không phải mặc định của adapter. Test: **I4**.

---

### LỖI 4 — `.catch` của `settleAndFinalize` nuốt lý do lỗi 🟡 P2 — ✅ ĐÃ SỬA (1.93.12)

5657–5661: `catch(() => {...})` không nhận tham số `e` ⇒ mọi lỗi bất ngờ (kể cả LỖI 1) biến thành một ca ⚠ **không có một chữ trong log**. Đây chính là lý do phải mất nhiều lô mới truy ra `hasExt1545`. Nay: `catch((eSockFinal) => { … logFailGrouped(…, 'lỗi nội bộ khi chốt kết quả Socket: ' + eSockFinal.message + ' — chốt ⚠, KHÔNG bắn lại', '⚠', conv.id) })` + `sendDiag.sockFinalizeErr` (hiện ở dòng 🔔). Phán quyết không đổi. Test **I6**.

### LỖI 5 — `fd.append('message', text)` khi `text` không phải string 🟡 P3 — ✅ ĐÃ SỬA (1.93.12)

App chỉ gửi `message` khi `content.text != null`; nhánh 1 ảnh của script luôn `append` (3305). Nếu có caller truyền `null/undefined`, `FormData` sẽ ghi **literal `"null"`/`"undefined"`** vào tin. Hiện chưa tìm được caller nào như vậy (mọi chỗ gọi đều đi qua chuỗi đã `String()`), nên đây là **gia cố**, không phải lỗi đang xảy ra. Nay: `fd.append('message', text == null ? '' : String(text))`. Test **I5**.

---

## 6. Điều đã đối chiếu và **ĐÚNG** — đừng "sửa" nhầm

1. **Task text `source: 4456448` là đúng.** `sendMessage()` của app (@832660) dựng: text/sticker `source:4456448`, ảnh `source:0`. Trích dẫn trong `docs/REPO-AUDIT.md` — PHÁT HIỆN 4 (**dòng 132**: `// CHỮ: {thread_id, otid, source:0, …}`) lấy nhầm khung của builder khác (`Xl` @231748, luồng sync khác chứ không phải reply inbox) ⇒ **dòng 132 của REPO-AUDIT cần đính chính thành `source:4456448`**; kết luận "payload khớp 100 %" của phát hiện đó thì vẫn đúng. Frame thật trong `docs/HAR-GROUND-TRUTH.md` (dòng 809) cũng có `"source":4456448`.
2. `version_id` `9942677559150662`, `sync_group 205`, `label 46` + `label 21`, `otid` — khớp tuyệt đối.
3. HTTP `reply_inbox`: multipart 1 ảnh / JSON nhiều ảnh / `send_by_platform=web` / cờ `is_record_ctx_7_days` có điều kiện — khớp code app **và** HAR.
4. `dr()` ↔ `isRecordCtx7Days()` — khớp, thậm chí chặt hơn (app đọc `selectedLastCustomerInteractiveAt` toàn cục; script đọc `last_customer_interactive_at` của chính hội thoại).
5. `SEND_COMMENT` / `UPLOAD_INBOX_PHOTO` / `GET_GLOBAL_ID_FOR_CONV` payload & cách đọc response (`messageId`, `fbId`, `globalId`) — khớp field-for-field.
6. `attachmentType` whitelist, `convId` vs `threadKey`, `isBusiness:false`, `conversationUpdatedTime`, `customerName` — khớp.
7. Không tin `res.success` của Ext khi thiếu `messageId` (⚠ + kiểm chứng nền, không bắn lại) — **đúng**, giữ nguyên.
8. `requestBatchGlobalIds` (9020–9095) **chặt hơn** app: app gọi `d.threadsWithGlobalId.map(...)` không kiểm tra (sẽ ném nếu thiếu trường), còn script chỉ đánh dấu "đã nạp" khi nhận được danh sách không rỗng ⇒ đây là **sai lệch có chủ ý, giữ nguyên**.
9. **`res.data.globalUserId` → `update_global_id` là nguồn hợp lệ**, không phải bịa: SUCCESS frame của worker có trường này (`parseSuccessResponse` facebook → `{messageId, globalUserId, timestamp}`), script dùng nó cho `__botfakeSaveGid__` + POST `update_global_id` (5985–6005). App cũng ghi `update_global_id` sau khi gửi, chỉ khác là gộp nhiều ca trong 1 request.
10. Luồng ghi `update_global_id` của script là 1 request/hội thoại (`{global_id, conversation_id, source:'send_inbox', version:1}`) trong khi app gộp `{global_ids:[…]}` một lần — khác hình dạng nhưng cùng endpoint và script chỉ gọi cho chat **đã gửi thành công**; chấp nhận được (không phải lỗi).

---

## 7. Đã thực hiện (v1.93.11-w200.123 · 1.93.12)

| # | Việc | Vị trí | Trạng thái |
|---|---|---|---|
| 1 | `hasExt1545` kéo vào đúng phạm vi khối | đầu nhánh `deferredToSocketRetry` | ✅ |
| 2 | `.catch` chốt Socket nhận `e` và in lý do + `sockFinalizeErr` | `settleAndFinalize` | ✅ |
| 3 | `waitForSocketSynced`: `!s` ⇒ chờ tiếp, van 4 s cho page không có socket | 4640–4660 | ✅ |
| 4 | `BATCH_GET_GLOBAL_ID` 30 s · `MAKE_MESSENGER_LINK` 10 s | 9120, 4363 | ✅ |
| 5 | `message` ép chuỗi rỗng khi `null/undefined` | 3305 | ✅ |
| 6 | **ACK muộn được ÁP DỤNG ở cả 2 đường bắn** · nhả khoá khi muộn = rejected · không trả `"maybe"` khi ACK muộn đã chốt ✅ | `socketPublishSend`, `onLateAck` | ✅ (xem `docs/SLOW-ACK-RECOVERY.md` §3) |
| 7 | Test chống tái phát I1–I7 (mỗi test đã kiểm FAIL trên bản 1.93.11) | `tools/test-verify.mjs` | ✅ 394/394 |

Quy trình đã chạy: `npm test` (394 ✓) → `npm run build` → `npm run check` (✓). **Không** chạy `npm run stable`.

## 8. Cách kiểm chứng sau khi sửa (để không "sửa xong lại mù")

1. **LỖI 1:** trong log lô lớn, dòng `🛟` phải xuất hiện với số lượng ≈ số ACK `rejected` không kèm "khách không nhận"; số ⚠ phải khớp giữa "TỔNG HỢP" và "CẦN GỬI TAY"; console **không** còn `hasExt1545 is not defined`.
2. **LỖI 2:** dòng `✅ Socket đã sync x/y page sau <N>ms` phải có `N` > 0 và `x = y` ở lô đầu tiên của phiên; `pickBestDirectOrder` phải chọn `['socket','ext']`; làn Ext chỉ còn nhận ca Socket/API thua thật.
3. **LỖI 3:** `BATCH_GET_GLOBAL_ID` phải trả mapping (đếm `gidBatch.saved > 0`) ở ≥1 page; `gidUnknown` giảm.
4. **LỖI 2/3 cùng lúc:** tỉ lệ `Ext` / tổng giảm, `Socket` tăng, thời gian lô giảm — so với baseline 21:19 và 10:04 trong `docs/LOG-HAR-CROSSCHECK.md`.
