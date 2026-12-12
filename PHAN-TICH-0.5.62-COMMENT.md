# Phân tích vì sao extension Pancake 0.5.62 hay lỗi khi gửi bình luận

Phạm vi: `0.5.62_0/` trên `main` (manifest 0.5.62, service worker `assets/background.js-EHsGnyIc.js`),
đối chiếu phía app `_app-9331d46f21a84eb1.v6.js`, log `console-1796119063831.log` và các HAR trong repo.

Quy ước: "đã xác minh" = đọc trực tiếp trong source; "suy luận" = chưa có log/HAR chứng minh.

---

## 1. Luồng gửi bình luận thực tế trong extension

```
pancake tab (window.postMessage)
  → contentscript.js-9v5GTH37.js (port "pancake_tab")
    → background.js: chrome.runtime.onConnect → switch(type)
       case "SEND_COMMENT" :
           ae.startCheck(pageId, sendFn, true, true)      // ← đổi profile FB trước
              → new ae(pageId, confirmProfile=true).init() // tải facebook.com/ → parse profile → mutation switch
              → .finally(sendFn)                          // ← gửi BẤT KỂ switch thành/bại
                 → new Te(payload).send()
```

`Te.send()` (class `Te`, biến `xt = "useCometUFICreateCommentMutation"`) làm tuần tự:

1. `init()` → GET `https://business.facebook.com/latest/inbox/facebook?asset_id=<page>&mailbox_id=&thread_type=FB_PAGE_POST`
   → `base.ctxFromHtml(html)` (bóc `fb_dtsg`, `lsd`, `jazoest`, `client_revision`… bằng regex).
2. `getPostHtml()` → GET `https://www.facebook.com/<postId>?comment_id=<commentId>` (đi theo redirect, đọc lại `comment_id`).
3. `loadCommentDocs()` → tìm **doc_id** GraphQL cho `useCometUFICreateCommentMutation`,
   `useCometUFIEditCommentMutation`, `CometUFIDeleteCommentMutation`, `CometUFICommentPrivateReplyMutation`
   bằng cách tải các JS bundle của Facebook về rồi regex (`operationKind:…name:…id:…`, `__getDocID`, `_facebookRelayOperation`).
4. `getPostFeedbackId()` → cache vĩnh viễn `post:feedback_id:<postId>` trong `chrome.storage.local`.
5. POST `https://business.facebook.com/api/graphql/` với `doc_id` + variables
   (`input.client_mutation_id:"10"`, `input.reply_comment_parent_fbid = btoa("comment:"+conversationId)`,
   `input.feedback_id = btoa("feedback:"+conversationId)`, `feedback_source:"BUSINESS_COMMENT_INBOX_TAB"`).
6. Trả `{success:true, message_id: data.comment_create.feedback_comment_edge.node.legacy_fbid}`.

Kết quả được đóng gói lại cho app ở nhánh:

```js
y.then(b => b.success
    ? port.postMessage({type:"SEND_COMMENT_SUCCESS", taskId, messageId:b.message_id, timestamp:b.timestamp})
    : port.postMessage({type:"SEND_COMMENT_FAILURE", taskId, message:b.message}))   // b.message thường = undefined
 .catch(b => { g ? g() : port.postMessage({type:"SEND_COMMENT_FAILURE", taskId}) }); // không có lý do
```

⇒ Mọi thất bại đều về app dưới dạng **FAILURE rỗng** (không `error`, không `message`, không code).
Đó là lý do người dùng chỉ thấy "không gửi được" mà không biết vì sao.

---

## 2. Các nguyên nhân (xếp theo mức độ giải thích hiện tượng "gửi được phần lớn, trượt một số")

### 2.1. `Te.send()` nuốt toàn bộ exception, không log, không retry  ★★★ (đã xác minh)

```js
try{
  const c = await this.graphql.graphql(xt, i, {...}, false, l => l.json());
  return {success:true, message_id: c.data.comment_create.feedback_comment_edge.node.legacy_fbid, ...};
}catch{ return {success:false} }   // ← không console.log, không phân loại lỗi
```

- `try` chỉ bọc **đúng 1 mutation**. Mọi lỗi ở `init()`, `getPostHtml()`, `loadCommentDocs()`,
  `getPostFeedbackId()`, `upload()` đều làm promise **reject** → rơi vào `.catch` ở handler → FAILURE rỗng.
- Nhánh `catch` ở `graphql()` chỉ xử lý duy nhất trường hợp chuỗi "mở lại/re-opening"; mọi lỗi khác
  (`errors[]`, HTML 429/checkpoint, JSON hỏng) hoặc trả chuỗi thô, hoặc trả object `{errors:…}`.
  Khi đó `c.data.comment_create` là `undefined` → **TypeError** → bị `catch{}` nuốt → `success:false`.
- **Không có bất kỳ retry nào cho comment**: `getErrorHandler()` (bộ mã lỗi 1357004 / 1545012 / 1545006 /
  3252001 / 1390008 và các nhánh `restartInbox` / `reuploadPhotos` / `retryUsingSocket`) chỉ tồn tại trong
  `sendInbox()` (tin nhắn inbox). Comment không dùng tới ⇒ lỗi tạm thời của FB (block tạm thời,
  "Người này hiện không có mặt", rate limit) ⇒ mất luôn, phải bấm tay lại.
- `SEND_COMMENT` gọi `startCheck(pageId, _, true, true)` với `r = true`, mà `r = true` nghĩa là
  **không bao giờ dùng nhánh retry**:

```js
static startCheck(e,t,a=!0,r=!1){
  const s = () => ae.startCheck(e,t,a,!0);
  r ? new ae(e,a).init().then(...).catch(...).finally(t)   // chỉ chạy 1 lần
    : t(s);                                                // có retry 1 lần
}
```

### 2.2. Phụ thuộc `doc_id` GraphQL "cào" từ bundle FB, hết hạn 5 giờ  ★★★ (đã xác minh)

- `xt = "useCometUFICreateCommentMutation"` phải có doc_id trong `docIdsMap`; cache đặt ở
  `GraphQLDocId_docIdsMap`, mỗi entry bị coi là hết hạn sau `kl = 5 * 3600 * 1000`, hết hạn thì `delete()`.
- `DEFAULT_DOC_IDS` **chỉ có fallback cho `CometUFICommentPrivateReplyMutation`**, không có cho comment create.
- `graphql()` ném `Missing doc_id useCometUFICreateCommentMutation` (throw chuỗi, **trước** `try`) ⇒ reject ⇒ FAILURE rỗng.
- Việc tìm doc_id dựa vào regex trên JS bundle FB; `ajaxWithoutException()` trả `""` khi FB trả
  `status >= 500` hoặc `429` (không throw, không báo) ⇒ lần đó không tìm được doc_id.
- Hệ quả điển hình: **ngay sau khi Facebook đổi bundle / bị 429 tạm thời**, một phần comment fail
  trong khi phần khác vẫn qua (vì cache doc_id chỉ mất dần theo từng key, và key nào còn hạn thì vẫn chạy).

### 2.3. Đổi profile Facebook trước mỗi lần gửi, kết quả bị bỏ qua  ★★★ (đã xác minh)

```js
new ae(pageId, /*confirmProfile*/ true).init().then(...).catch(...).finally(sendFn)
```

- `ae.checkValidProfile()` đọc HTML `https://www.facebook.com/`, parse
  `{"require":[["ScheduledServerJS","handle",null,[{"__bbox":{"require":[["RelayPrefetchedStreamCache"…
  `["adp_CometSettingsDropdownListQueryRelayPreloader_…` để lấy `currentProfile` / `profiles`.
- Nếu: HTML đổi cấu trúc, tài khoản bị checkpoint, 429/≥500, hoặc `confirmProfile && !currentProfile.id`
  ⇒ `switchNoResponse = true; return;` ⇒ `switchResult` **không bao giờ được gán**.
- `.finally(sendFn)` chạy **dù switch thành công hay không** ⇒ comment có thể được gửi bằng
  *profile sai* (profile cá nhân thay vì page) ⇒ FB từ chối (lỗi quyền) ⇒ bị nuốt ở 2.1.
- Sau khi gửi comment, extension **không gọi `restoreOriginProfile()`** (chỉ luồng routing-app /
  invite-like-page mới restore). Phiên Facebook của người dùng bị "kẹt" ở profile page, ảnh hưởng
  các tab FB khác và các lần gửi sau.
- `readMainPage()` còn cố tình đọc lại trang FB thêm 1 lần (`confirmProfile`) + `await ka(1000)` ⇒
  mỗi comment tốn thêm 1–3 s và 2 request HTML nặng.

### 2.4. Ô nhiễm & tranh chấp rule `declarativeNetRequest` (Referer)  ★★☆ (đã xác minh, có log)

```js
const hs = async (url, header, value) => {
  const r = await chrome.declarativeNetRequest.getDynamicRules();
  // a=false: tìm rule ĐẦU TIÊN set header đó (BẤT KỂ url) rồi xoá
  // id mới = r.length + 1  ⇒ trùng id khi 2 request chạy song song
  await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:s, addRules:[{id:…}]});
};
```

- Gọi ở **mọi** request (`Ec()` trong `la()`), kể cả khi referer rỗng (`Referer: ""`).
- Gỡ rule theo *header* chứ không theo *URL* ⇒ các rule Referer của URL khác bị xoá lẫn nhau.
- `id: r.length+1` ⇒ hai request đồng thời sinh cùng id ⇒ `updateDynamicRules` lỗi
  "duplicate ID" (bị `catch` + `console.error("UPDATE DYNAMIC RULE ERROR")`), và trong khoảng
  thời gian đó **không có rule Referer** đúng ⇒ FB trả trang login/checkpoint ⇒ 2.1 nuốt lỗi.
- Log `console-1796119063831.log`: **346** dòng `UPDATE DYNAMIC RULES FOR URL …`, trong khi chỉ có
  ~200 lần gửi ⇒ churn rất cao, khớp với mô tả "thỉnh thoảng trượt".
- Rule tĩnh `Zc` còn set `Origin: https://www.facebook.com` và `Accept: text/html…` cho
  `facebook.com`, `upload.facebook.com`; nếu rule bị xoá/ghi đè thì request bị FB coi là lạ.

### 2.5. `client_mutation_id` cố định `"10"` cho mọi comment  ★★☆ (đã xác minh — nghi trùng lặp)

```js
let s = { actor_id: this.pageId, client_mutation_id: "10", … idempotence_token: "client:" + En(), session_id: En() };
```

`Te.edit()` dùng `"4"`, `privateReply()` dùng `"1"`, appointment dùng `"2"` — tất cả là hằng số chép từ HAR.
`client_mutation_id` là khoá idempotency phía Facebook; dùng lại cùng một giá trị cho **mọi** comment
là điều kiện thuận lợi để FB coi là trùng và **bỏ im lặng** (một số comment "không tới" nhưng API
không trả lỗi rõ ràng). Đây là giả thuyết cần kiểm chứng bằng việc so `idempotence_token` sinh ra
với việc comment có xuất hiện hay không — nhưng nó giải thích rất khớp hiện tượng "mất một số, không mất hết".

### 2.6. `reply_comment_parent_fbid` / `feedback_id` dựng từ `conversationId`  ★★☆ (đã xác minh code — cần xác minh dữ liệu)

```js
if (this.commentId) {
  s.reply_target_clicked = true;
  s.reply_comment_parent_fbid = this.hashFbCommentId(this.conversationId); // btoa("comment:" + conversationId)
  s.feedback_id              = this.hashFbFeedbackId(this.conversationId); // btoa("feedback:" + conversationId)
}
```

Đáng lẽ phải là **id bình luận của Facebook** (`comment:<fbid>`), nhưng code dùng `conversationId`
— mà app truyền `conversationId: payload.conversation.id` (id hội thoại phía Pancake), còn
`commentId` (id comment FB) thì chỉ dùng cho `focusCommentID`.
Nếu `conversationId` ≠ id comment/feedback FB ⇒ comment thành **bình luận gốc** thay vì trả lời,
hoặc FB trả lỗi ⇒ 2.1 nuốt. Cần đối chiếu 1 request thật trong HAR (`guicau.har`, `tinnhan.har`) để chốt.

### 2.7. Không có hàng đợi / giới hạn đồng thời  ★★☆ (đã xác minh)

- `wa = new Lm()` (lock theo page) **chỉ** dùng cho `CRAWL_LIVESTREAM_DATA` và `CRAWL_POST_SHARE_DATA`.
  `SEND_COMMENT` không khoá gì.
- Gửi N comment song song ⇒ N lần: 2–3 request HTML facebook.com + business.facebook.com,
  N lần switch profile (tranh nhau cùng 1 phiên), N lần đọc/ghi `docIdsMap` + `chrome.storage.local`,
  N lần ghi DNR rule (2.4). FB rất dễ trả 429/`error` tạm thời ⇒ trượt lác đác.
- `Z()` đếm request: cứ >10 request thì reset và chạy `Fs()` (fetch `https://www.facebook.com`,
  `m.facebook.com`…) — thêm tải, không điều tiết tốc độ.

### 2.8. Service worker MV3 bị kill giữa chừng  ★☆☆ (suy luận)

- `onConnect` port + offscreen `setInterval(… "keepAlive" …, 20000)` là cơ chế giữ SW, nhưng
  offscreen gửi `postMessage` vào `navigator.serviceWorker.ready` — chỉ hiệu lực khi có tác vụ
  extension thực sự; không có `chrome.alarms` dự phòng.
- Với inbox có `timeoutKey`/`ro()` (35 s) nên app biết "execute task timeout"; **comment không có
  timeout nào** ⇒ nếu SW chết giữa `Te.send()` promise không bao giờ settle ⇒ app treo rồi cũng chỉ
  nhận FAILURE rỗng khi port disconnect.

### 2.9. Cache `feedback_id` vĩnh viễn + `getPostHtml` không kiểm tra trang login  ★☆☆ (đã xác minh)

- `getPostFeedbackId()` lưu `post:feedback_id:<postId>` vào `chrome.storage.local` **không TTL**.
  Post bị xoá/đổi/khác page ⇒ feedback_id cũ ⇒ mutation lỗi, bị nuốt.
- `getPostHtml()` chỉ xử lý redirect khi `!this.stopCrawlRedirectPage`; nếu FB trả trang login /
  checkpoint (200) thì `loadCommentDocs()` không tìm được doc_id ⇒ thiếu doc ⇒ reject.

### 2.10. Phụ thuộc bản dump: `pancext.html` trỏ tới `scripts/worker.js` không tồn tại  ★☆☆

`assets/pancext-DIYjn9YU.js` mở `new SharedWorker(chrome.runtime.getURL("scripts/worker.js"))`,
nhưng trong `0.5.62_0/` **không có** thư mục `scripts/`. `_metadata/computed_hashes.json` chỉ liệt kê
9 file, tất cả đều có mặt ⇒ bản CRX này là bản đóng gói lại/không đầy đủ. Nếu đây là bản đang cài
thì page `pancext.html` sẽ throw ngay khi mở. (Không ảnh hưởng trực tiếp luồng comment trong SW.)

---

## 3. Bằng chứng trong `console-1796119063831.log`

| Chuỗi log | Số lần | Ý nghĩa |
|---|---|---|
| `UPDATE DYNAMIC RULES FOR URL …` | **346** | churn DNR rule (2.4) |
| `FAIL TO SEND MESSAGE TO FACEBOOK --> CANNOT RETRY` | **203** | nhánh `sendInbox` → `cannotRetry` (2.1) |
| `CANNOT GET GLOBAL ID WITH PagesManagerInboxAdminAssignerRootQuery` | 76 (38×2) | doc_id `Jt` hỏng/không có → code `O.delete(Jt)` rồi fallback `findThread` nặng |
| `FAIL TO GET GLOBAL ID --> INCORRECT THREAD …` | 14 | threadId/threadKey không khớp, gửi không có globalId |
| `Time remain send inbox: …` | 224 | nhiều lần suýt hết hạn 35 s ⇒ gửi chậm |
| `UPDATE DYNAMIC RULE ERROR` | 0 | nhánh lỗi DNR **không** xuất hiện ⇒ tranh chấp id xảy ra im lặng ở tầng khác, hoặc log bị cắt |

Lưu ý quan trọng: log này là **toàn bộ nhánh inbox** (`sendInbox`), không có một dòng
`SEND_COMMENT`/`EDIT_COMMENT` nào — đúng như phân tích 2.1: nhánh comment **không log gì cả**.
Muốn chẩn đoán comment phải tự thêm log (xem mục 4).

Bổ sung từ HAR: `network-log.har`, `network-log2.har`, `tinnhan.har`, `sendpt2.har`… có 86+ lần
response `for (;;);{"__ar":1,"error":1545041,"errorSummary":"Không gửi được tin nhắn",
"errorDescription":"Người này hiện không có mặt."}` và `error 1545012 "Đã xảy…"`.
Đây là lỗi **bị động phía FB** (khách không online / hội thoại bị chặn), không phải lỗi code —
nhưng code hiện chỉ retry 1545012 qua socket, còn 1545041 rơi vào `cannotRetry` ⇒ mất tin.

---

## 4. Cách xác minh nhanh (không đoán)

1. Mở DevTools → Console **của extension** (chrome://extensions → service worker → Inspect).
2. Tạm thời bọc lại 3 chỗ sau để lấy lý do thật:
   - `Te.send()`: `catch(e){ console.error("[SEND_COMMENT]", this.postId, this.commentId, this.conversationId, e); return {success:false, message:String(e)} }`
   - `graphql()` nhánh trả chuỗi/`{errors}`: log `fb_api_req_friendly_name` + body.
   - `loadDocIdsFromView` / `ajaxWithoutException`: log URL + status.
3. Trong tab Pancake, gửi 20 comment vào 20 post khác nhau, lưu console.
   Đọc: nếu thiếu `Missing doc_id useCometUFICreateCommentMutation` ⇒ 2.2; nếu
   `comment_create` null/`errors` ⇒ 2.5/2.6; nếu `SWITCH PROFILE ERROR` sát thời điểm lỗi ⇒ 2.3.

---

## 5. Thứ tự ưu tiên sửa (đề xuất patch)

1. **Không nuốt lỗi** (2.1): trả `{success:false, message, code}` từ mọi nhánh; app hiện đã đọc
   `f.data.message` (`executeByExtOnce`), nên chỉ cần extension trả lý do là UI hết "mù".
2. **Retry có phân loại cho comment** (2.1): dùng lại bảng mã của `getErrorHandler` cho comment
   (3252001 ⇒ chờ & retry; 1545041 ⇒ fallback "gửi lại sau"; lỗi doc_id ⇒ làm mới doc_id rồi retry 1 lần).
3. **Doc_id có fallback + không xoá oan** (2.2): thêm `DEFAULT_DOC_IDS` cho `useCometUFICreateCommentMutation`;
   chỉ `delete()` khi thực sự `errors[0].message === "Rate limit exceeded"` (như nhánh inbox đã làm),
   và retry `preloadDocIds` 1 lần trước khi bỏ.
4. **Bỏ switch profile khỏi đường gửi comment** (2.3): chỉ switch khi gặp lỗi quyền, và **luôn**
   `restoreOriginProfile()` trong `finally`; đừng `.finally(sendFn)` khi `switchResult` là `error/empty`.
5. **DNR rule theo URL, id cố định theo hash(URL)** (2.4): một rule / một URL, `id` suy ra từ URL,
   không dùng `r.length+1`, không xoá rule của URL khác, không set `Referer: ""`.
6. **Serialize gửi comment** (2.7): một hàng đợi nhỏ (1–2 đồng thời / page), delay ngẫu nhiên 0.5–2 s,
   dùng chung `wa.acquire(release)` như 2 case crawl đang làm.
7. **`client_mutation_id` ngẫu nhiên** (2.5): `String(Math.floor(Math.random()*1e9))` thay cho `"10"`.
8. **Kiểm tra `session_id`/`idempotence_token` là duy nhất** (đang đúng: `En()` UUID) và
   log lại để đối chiếu với comment thật trên FB.
9. **TTL cho `post:feedback_id:*`** và kiểm tra redirect-login trong `getPostHtml()` (2.9).
10. **`chrome.alarms` giữ SW** + timeout cho comment (2.8).

---

## 6. Phần chưa xác định (không bịa)

- Chưa có log/HAR của nhánh `SEND_COMMENT` ⇒ chưa biết tỉ lệ chính xác giữa 2.1 / 2.2 / 2.3.
- Chưa chốt được `conversationId` mà app gửi sang có đúng là id comment FB hay không (2.6) —
  cần 1 HAR của lần "gửi được" + 1 HAR của lần "không gửi được" trong tab Bình luận.
- Chưa rõ vai trò `scripts/worker.js` trong bản CRX thật (2.10) — bản dump này thiếu file đó.
