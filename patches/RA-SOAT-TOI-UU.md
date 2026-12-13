# Rà soát toàn bộ extension gốc 0.5.62 — còn gì tối ưu

Đọc trên `0.5.62_0/assets/background.js-EHsGnyIc.js` (412.772 B), `contentscript.js` (7.173 B),
`manifest.json`, và đối chiếu với các bản vá hiện có (#1–#24).
Mỗi mục ghi rõ: **hiện tượng → dòng code → tác động → có nên vá không**.

Xếp theo tỉ lệ **lợi ích / rủi ro**.

---

## A. Nên vá — lợi ích rõ, rủi ro thấp

### A1. `catch{}` rỗng trong `ctxFromHtml` — base thiếu token mà **không ai biết**
```
số catch{} trong ctxFromHtml: 6
số khối await runStringFunction: 5
```
Cả 7 khối (MRequestConfig, SiteData, ServerNonce, WebConnectionClassServerGuess,
MercuryServerRequestsConfig, USIDMetadata, LSD) đều nằm trong `try{…}catch{}`.
Nếu khối nào lỗi ⇒ token đó **null vĩnh viễn**, và request sau đó **fail không lý do**.

**Vá đề xuất (#25):** trong mỗi `catch{}` thêm
`C.warning("[CTX] thiếu "+"<tên khối>")` và tăng biến đếm `self.__ctxMissing[x]`.
→ Không đổi hành vi, chỉ **biến im lặng thành log**. Rất thấp rủi ro, cực hữu ích khi debug.

### A2. `ajaxWithoutException` nuốt 429/5xx **hoàn toàn**
```js
parseResponse: async a => a.status>=500 || a.status===429 ? null : await a.text()
```
→ trả `null`, **không log, không đếm**. Đây chính là lý do "doc_id tự nhiên biến mất" và
"thiếu doc_id" mà log không nói vì sao.

**Vá đề xuất (#26):** khi gặp 429/5xx thì `C.warning("[DOCID] tải bundle bị chặn: "+status)`
+ đếm `self.__docidBlocked`. Không retry (để giữ nguyên nhịp), chỉ **có log**.

### A3. `makeErrorHandler` nuốt lỗi parse ⇒ "re-open browser" không bao giờ được phát hiện
```js
makeErrorHandler(e,t){try{const a=it.parseFbRes(e); if(.../mở lại|re-opening/...)return …}catch{}}
```
`parseFbRes` là **hàm có thể ném**; khi ném, `catch{}` bỏ qua ⇒ mất tín hiệu
"cần đăng nhập lại". Log của bạn có **đúng 1 lần** `GRAPHQL_ERROR: Please re-open browser`.

**Vá đề xuất (#27):** `catch(_e){C.warning("[GRAPHQL] không parse được response để xét re-open: "+(_e&&_e.message))}`.
Chỉ thêm log.

### A4. `runStringFunction` không có trần đồng thời
Sau #13 đã gộp trùng + timeout 3 s, nhưng **không giới hạn số lời gọi song song**. Mỗi lời gọi
= 1 `chrome.runtime.sendMessage` sang offscreen. Khi SW vừa tỉnh và app bắn 5 lệnh cùng lúc
⇒ 5 listener cùng tồn tại.

**Vá đề xuất (#28):** hàng đợi nhỏ kiểu `Promise` chain: tối đa **2** lời gọi đồng thời, phần còn
lại xếp hàng (đã có timeout nên không sợ treo). Rủi ro thấp vì `__rsfRun` đã idempotent theo taskId.

---

## B. Nên vá — nhưng đánh đổi rõ ràng

### B1. `base_<pageId>` còn hạn 1 giờ theo `lastLoadHtmlAt`, **không theo token thật**
```js
restoreBase: (s.lastLoadHtmlAt) >= now-3600 ? Object.assign(e,s) : remove
```
`lastLoadHtmlAt` chỉ được cập nhật khi **parse được `dtsg`, `m_request_config`**. Nếu lần trước
parse fail thì `lastLoadHtmlAt` = `null` ⇒ cache bị coi là **hết hạn ngay**, tức là **không bao giờ
được tái sử dụng** ⇒ mỗi lần đổi profile lại tải HTML. Đây là **ngược lại** với giả định của tôi trước đó.

**Vá đề xuất (#29):** nếu `lastLoadHtmlAt` null mà vẫn có `ctx.dtsg` + `ctx.lsd` thì vẫn dùng
base (coi như hợp lệ), hoặc lưu `savedAt` riêng. → Giảm tải HTML, **nhưng** tăng nguy cơ dùng token
cũ ⇒ chỉ nên làm nếu bạn thấy log `SET TO VERSION` / tải HTML quá nhiều.

### B2. `uploadBlocked` giữ **7 ngày** (`wl=6048e5`)
Một lần FB trả `3252001` ⇒ page đó bị coi là "đang bị chặn upload" **suốt 1 tuần**, mọi lần gửi
ảnh chuyển sang `reuploadPhotosByApi` (chậm hơn, khác path).

**Vá đề xuất (#30):** giảm còn **6–12 giờ**. Rủi ro: nếu FB thật sự chặn lâu thì sẽ đập nhiều hơn.
→ Nên hỏi bạn trước khi làm.

### B3. `GRAPHQL` retry **không giới hạn** khi gặp "re-open"
```js
if(x==="retry") return await Ze(), await(await le(this.pageId,!0)).init(this.pageId), this.graphql(e,t,a,!0)
```
`hasRetried=!0` được truyền nhưng **không được kiểm tra** ở nhánh `retry` ⇒ có thể retry vòng.
Đây có thể là nguồn của **203 lần `CANNOT RETRY`** trong log.

**Vá đề xuất (#31):** `if(x==="retry"&&!r)` mới retry; đã retry rồi thì trả lỗi rõ.
→ Giảm spam FB ⇒ **giảm nguy cơ checkpoint**. Tôi đánh giá mục này **quan trọng nhất** trong nhóm B.

---

## C. Vấn đề kiến trúc — **không nên** vá bằng script

### C1. `Sec-Ch-Ua` giả **cứng Chrome 122 / macOS 13.4.1 / viewport 1115**
```js
"Sec-Ch-Ua":'"Chromium";v="122" … "Google Chrome";v="122"',
"Sec-Ch-Ua-Platform":"macOS","Sec-Ch-Ua-Platform-Version":"13.4.1","Viewport-Width":1115,
"X-Asbd-Id":129477, "Sec-Ch-Prefers-Color-Scheme":"dark"
```
Đây là **dấu vân tay giả không khớp** với Chrome thật của bạn (Chrome 1xx trên Windows, viewport
khác). `Sec-CH-UA` là header do **trình duyệt** sinh ra — tự set giá trị cũ là **điểm bất thường
rõ ràng** với hệ thống chống automation của Facebook.

**Đây là nghi phạm số 1 cho checkpoint**, cùng với Referer giả (mục #1 cũ).

**Có nên vá?** Vá bằng cách **bỏ** các header này sẽ khiến FB thấy request *thiếu* header
chuẩn (cũng đáng ngờ). Cách đúng là **lấy giá trị thật** từ `navigator.userAgentData` —
nhưng đó là thay đổi lớn, dễ vỡ. **Đề xuất: không sửa trong script, chỉ ghi nhận.**
Nếu bạn muốn, tôi có thể viết #32 dùng `navigator.userAgentData` (rủi ro trung bình).

### C2. Chỉ giữ **1** `self.pancGlobalWorker` cho **n** tab
```js
chrome.runtime.onConnect.addListener(n => { …; self.pancGlobalWorker = e; … })
```
Mở 2 tab Pancake ⇒ tab **cuối** thắng; `EXTENSION_NOTIFICATIONS`, `REOPEN_BROWSER`,
`REPORT_EXTENSION_STATUS` chỉ tới **1 tab**. Không gây lag, chỉ gây "thông báo mất tích".

**Vá được không?** Được (lưu Map theo tabId) nhưng phải sửa nhiều chỗ gọi `pancGlobalWorker`. **Không nên.**

### C3. Ghi `externalGraphLog` lên storage cho **mỗi** lời gọi log
```js
async log(e,t){ console.log("log_",e,t); … q.getItem(ya) … q.setItem(ya, …) }
```
Mỗi lần log là **1 đọc + 1 ghi** `chrome.storage` (I/O đĩa), rồi khi đủ 30 lần thì **POST lên
`https://pancake.vn/api/v1/pages/extension_log`**.

Log của bạn có **346 dòng** `UPDATE DYNAMIC RULES FOR URL` ⇒ ~700 thao tác storage chỉ để đếm log.
**Đây là chi phí thật, có thể đo được.**

**Vá đề xuất (#33):** gộp trong RAM, chỉ `setItem` mỗi 5 s / hoặc chỉ log khi `count` đạt ngưỡng.
Rủi ro thấp, giảm I/O đáng kể. **Tôi đánh giá đây là mục "tối ưu" đáng làm nhất về lag.**

### C4. `Z()` được `await` ở **23 case** nhưng sau #14 chỉ còn đếm
Sau khi vá #14, `Z()` chỉ tăng `requestCount` — hoàn toàn **không có tác dụng**. 23 lần `await`
trên hot path (mỗi lần 2 thao tác storage).

**Vá đề xuất (#34):** `Z` → no-op (hoặc bỏ hẳn `await Z()` ở các case). Đơn giản, **giảm 46 thao tác
storage mỗi lô**. Rủi ro ~0 vì `requestCount` không còn được dùng để làm gì.

### C5. Log rác: 46 `console.log` + 32 `console.error` + `C.log` cho mọi request
Mỗi dòng console đều serialize object. Trong SW, log nhiều **làm chậm** và giữ object trong RAM.

**Đề xuất:** giảm mức log của `hs()` (`UPDATE DYNAMIC RULES`) và `Z` — hai nguồn log lớn nhất.
Có thể làm cùng #33/#34.

---

## D. Không nên động vào

| Mục | Lý do |
|---|---|
| `generateUsid(){return null}` | Facebook chấp nhận `__usid` rỗng; đổi có thể **hỏng gửi tin** |
| `this.request_count=50` khởi tạo | Chỉ là số ngẫu nhiên trong param `__req`, không phải bug |
| Hard-code `X-Asbd-Id:129477` | Có thể là hằng của bản FB đó; đổi ⇒ FB từ chối |
| `js()` gọi mỗi startup | Cần để tạo offscreen; idempotent (`Zi` kiểm tra đã có) |
| Số `6` trong `loadResources` (tải 6 JS song song) | Đã cân bằng; tăng ⇒ dễ 429 |
| `BATCH_GET_GLOBAL_ID` chunk 50 | Đã có comment "≥50 ⇒ 5 s, còn lại 2 s" — có chủ ý |

---

## E. Tổng hợp ưu tiên

| # | Việc | Lợi ích | Rủi ro | Nên làm |
|---|---|---|---|---|
| **33** | Gộp log storage trong RAM | **Cao** (giảm hàng trăm I/O/lô) | Rất thấp | ⭐⭐⭐ |
| **34** | `Z()` → no-op | **Cao** (46 storage/lô) | ~0 | ⭐⭐⭐ |
| **31** | Retry GraphQL có giới hạn | **Cao** (giảm spam FB → checkpoint) | Thấp | ⭐⭐⭐ |
| **25** | Log khi `ctxFromHtml` thiếu khối | Trung bình (debug) | Rất thấp | ⭐⭐ |
| **26** | Log khi bundle bị 429/5xx | Trung bình (debug doc_id) | Rất thấp | ⭐⭐ |
| **28** | Giới hạn 2 lời gọi offscreen | Trung bình | Thấp | ⭐⭐ |
| **27** | Log khi parse fail ở `makeErrorHandler` | Thấp | Rất thấp | ⭐ |
| **30** | `uploadBlocked` 7 ngày → 12 h | Trung bình | **Trung bình** | hỏi trước |
| **29** | `base_*` dùng được khi `lastLoadHtmlAt` null | Cao (giảm tải HTML) | **Trung bình-cao** (token cũ) | cân nhắc |
| **32** | `Sec-Ch-Ua` lấy từ `navigator.userAgentData` | Cao (giảm dấu vết) | **Cao** (dễ vỡ) | chỉ nghiên cứu |

---

## F. Kết luận

Extension gốc còn **3 nhóm tối ưu lớn** mà bản vá hiện tại **chưa chạm**:

1. **I/O log** (`externalGraphLog` + 78 dòng console) — đây là chi phí lag **đo được**, dễ cắt nhất.
2. **`Z()` thừa** sau khi đã bỏ tác dụng của nó — 46 thao tác storage/lô, cắt gần như miễn phí.
3. **Retry không giới hạn** — không chỉ là lag, mà là **nguy cơ bị Facebook chặn**.

Còn `Sec-Ch-Ua` giả cứng là vấn đề **lớn nhất về rủi ro tài khoản**, nhưng sửa nó **không** phải
việc của một script vá nhỏ — nên cân nhắc kỹ.

Nếu bạn đồng ý, tôi làm ngay **#33 + #34 + #31** (3 mục, rủi ro thấp, lợi ích cao) rồi đo lại
bằng `node patches/tests/run-all.js`.
