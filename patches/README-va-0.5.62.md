# Vá trong khuôn khổ — Pancake Extension 0.5.62

Bản `0.5.62_0` là **extension chính thức của Pancake (pancake.vn)**, nên ở đây chỉ vá
**những điểm nhỏ, cục bộ, không đổi giao thức với app Pancake**. Không viết lại extension,
không đổi tên message, không thêm quyền, không sửa `manifest` ngoài việc bỏ `update_url`.

> ## ⚠ ĐỌC TRƯỚC KHI DÙNG — 2026-12-12
> Hai nhóm mục vá của tôi **đã làm hỏng đường gửi tin** trên Chrome thật:
> **#49a** (bật `listen()` trong inbox) và **#52–#60** (thêm `await` vào đường gửi).
> Cả hai nay **MẶC ĐỊNH TẮT**. Chi tiết + cách dựng bản an toàn: `patches/CANH-BAO-TREO-GUI-TIN.md`.
>
> ```bash
> python3 patches/patch-0.5.62.py     # bản an toàn (không có #49a, không có #52–#60)
> ```

## Cách build + cài

```bash
python3 patches/patch-0.5.62.py          # tạo ./0.5.62_0-fixed (mặc định: an toàn)
bash    patches/verify-patched.sh        # node --check + vm.Script + dấu hiệu vá (kiểm theo chế độ)
```

Script in ra từng mục vá, chạy `node --check`, và **bỏ qua** (ghi `KHÔNG khớp`) mục nào không
tìm thấy chuỗi gốc — nếu Facebook/Pancake đổi build, bạn thấy rõ mục nào không áp được chứ
không bị vá nửa vời.

Cài:

1. `chrome://extensions` → bật **Developer mode** → **Load unpacked** → chọn `0.5.62_0-fixed`.
2. **Tắt bản 0.5.62 trên Chrome Web Store** (2 bản cùng nối port `pancake_tab` của app ⇒ tranh nhau).
3. Bản vá đã bỏ `update_url` nên Chrome **không** kéo bản gốc về đè.

Gỡ: tắt bản unpacked, bật lại bản store.

---

## A. Chống LAG / "gửi mãi mới đi" / "phải gỡ cài lại" (mục 13–18)

Đây là phần trả lời câu "đã tối ưu được chưa". Tất cả đều **đọc từ source**, không đoán:

| # | Bản gốc làm gì | Vì sao gây lag / treo | Đã sửa |
|---|---|---|---|
| 13 | `runStringFunction()`: khi `chrome.runtime.sendMessage` lỗi (offscreen vừa bị đóng / SW vừa khởi động lại), nhánh `.catch` gọi `removeListener(_listener)` — biến **không tồn tại** ⇒ ném ReferenceError **bên trong `.catch`** ⇒ promise **không bao giờ settle** | Mọi `ctxFromHtml` cần `MRequestConfig`/`SiteData`/`ServerNonce` đều đi qua đây. Treo = **bấm gửi không có phản hồi, không có lỗi, không timeout**, đúng kiểu "phải gỡ extension cài lại". Ngoài ra mỗi lần gọi tạo 1 listener + 1 vòng sendMessage riêng ⇒ spam offscreen | Không còn ReferenceError; **timeout 3 s**; gộp lời gọi trùng (cùng code+arg) còn **1** lần gửi. Đã test: 3 lời gọi song song ⇒ 1 sendMessage, treo ⇒ reject sau 3.0 s, listener dọn sạch |
| 14 | `Z()`: đếm request **tích luỹ suốt vòng đời SW**; cứ **11 request là reset + `Fs()`** | `Fs()` = tải **HTML đầy đủ `https://facebook.com`** + parse lại ctx. Nghĩa là cứ ~11 request là 1 cú "khựng" giữa lúc đang gửi tin ⇒ chậm, dễ 429, dễ báo đỏ | Chỉ đếm, **không kích `Fs()`** trong luồng gửi |
| 15 | `Fs()`: tải HTML đầy đủ `facebook.com`, có khi cả `m.facebook.com`, để "dò kết nối" | 1 trang Facebook vài trăm KB + parse regex trên chuỗi lớn, chạy ngay trong service worker đang gửi tin | Chỉ cập nhật trạng thái nhẹ, **không tải trang** |
| 16 | `no()`: gọi `js()` + `Fs()` + `ks()` mỗi lần `onInstalled` **và** `onStartup` | Vừa mở Chrome / vừa cài lại là tải HTML Facebook ngay ⇒ 10–20 s đầu rất ì | Bỏ `Fs()` ở 2 chỗ này |
| 17 | `onInstalled` + `onStartup`: `Bs()` xoá **toàn bộ** dynamic rule rồi add lại `Zc` | Ghi lại rule mỗi lần cập nhật/bật-tắt ext ⇒ mất rule Referer trong lúc đang gửi | Chỉ reload khi `reason === "install"` |
| 18 | `getGlobalIdFromInbox(e)`: `(e || !ready) && preloadDocIds(...)` — với `e=!0` (nhánh retry) là **luôn** tải lại HTML inbox + bundle FB | Mỗi lần retry/đổi profile = thêm 1 lượt tải nặng ⇒ lô gửi càng lỗi càng chậm | Chỉ preload khi **thiếu doc_id** thật |
| 19 | `ctxFromHtml()` gọi `runStringFunction()` **6 lần** (MRequestConfig, SiteData, ServerNonce, WebConnectionClassServerGuess, MercuryServerRequestsConfig, LSD) ⇒ **6 vòng** `sendMessage` → offscreen → sandbox cho **mỗi** lần init base (mỗi tin/lần đổi profile) | Đây là phần lớn thời gian "đứng im" mỗi tin | Đọc tại chỗ bằng `JSON.parse` (**0 vòng IPC**), chỉ fallback offscreen khi parse fail. Không dùng `eval`. Tắt riêng bằng `--no-ctx` |

> **Số đo trên source:** `Fs()` 3 → 1 lần; `runStringFunction` trong `ctxFromHtml` 6 → 0 (khi JSON parse được);
> `runStringFunction` khi lỗi: treo vĩnh viễn → reject sau 3 s. Chi tiết: `patches/SO-SANH-goc-vs-va.md`.

### Lỗi rác trong Console (không phải lỗi gửi) — #20–#24

| # | Sửa gì | Bằng chứng |
|---|---|---|
| 20 | `loadPosts`: `his` → `this` (biến `his` **không tồn tại**), chặn `a.data` null | log thật: `TypeError: Cannot read properties of null (reading 'error')` at `$a.loadPosts` |
| 22 | `parseFbRes`: cắt rác sau object JSON đầu tiên | log thật: `Unexpected non-whitespace character after JSON at position 43366` |
| 23a/23b | content script: cờ "context đã chết", bọc `chrome.runtime.connect` trong try, `onDisconnect` không retry vô hạn | ảnh Console đầy `Uncaught Error: Extension context invalidated` |
| 24 | content script: message lúc port chết chỉ xếp hàng, không ném lỗi | harness: gốc 2 connect + 1 uncaught → vá 1 connect + 0 uncaught |

Chi tiết + harness kiểm chứng: `patches/CHAN-DOAN-EXTENSION-CONTEXT.md`.
### Kiểm chứng tự động (trong repo)

```bash
node patches/tests/run-all.js     # 11 phần kiểm tra hành vi: ctxFromHtml 7→2 vòng IPC,
                                  # parseFbRes không tệ hơn gốc, content script 0 uncaught, cú pháp 4 file
python3 patches/audit-current.py  # kiểm ngữ nghĩa: mẫu có hại = 0, fallback còn nguyên
```


### Tối ưu hiệu năng / rủi ro (đợt 2) — #25–#34

| # | Sửa gì | Vì sao |
|---|---|---|
| 25 | `ctxFromHtml` gọi `__ctxAudit()` cuối hàm → `[CTX] thieu token: …` | 6 `catch{}` rỗng trước đây giấu việc thiếu token |
| 26 | Tải bundle bị **429/5xx** → log `[DOCID] tai bundle bi chan: HTTP xxx` | Trước đây `return null` im lặng ⇒ "doc_id tự nhiên mất" |
| 27 | `makeErrorHandler` không nuốt lỗi parse | Giữ tín hiệu `Please re-open browser` |
| 28 | Offscreen tối đa **2** lời gọi song song (hàng đợi RAM) | Hết dồn listener khi SW vừa tỉnh |
| 31a/31b | `graphql()` / `graphqlbatch()` **chỉ retry 1 lần** | `hasRetried` trước đây bị bỏ qua ⇒ có thể retry vòng, spam FB |
| 33 | `externalGraphLog`: gộp trong RAM, ghi storage **mỗi 5 s** | Đo được: 50 dòng log = 0 `setItem` (trước: 50) |
| 34 | `Z()` → no-op | Sau #14 `requestCount` không còn ai đọc; bớt 46 I/O mỗi lô |

**Đo lại (harness `patches/tests/optimizations.js`, tất cả PASS):**

| Kiểm tra | Kết quả |
|---|---|
| 50 dòng log ⇒ số lần `setItem` | **0** ngay, **1** sau 5 s (trước: 50) |
| số lần `getItem` khi log 50 dòng | **1** |
| 6 lời gọi offscreen song song | tối đa **2** cùng lúc, cả 6 đều trả kết quả |
| GraphQL retry | dừng sau **1** lần, có log `da retry 1 lan van loi` |
| `Z()` | `Z=async()=>{}` — không còn `requestCount` |

**Còn để ngỏ (cần bạn quyết):** #29 (`base_*` khi `lastLoadHtmlAt` null — tăng rủi ro token cũ),
#30 (`uploadBlocked` 7 ngày → 12 h), #32 (`Sec-Ch-Ua` giả cứng Chrome 122/macOS — rủi ro cao).


### Rà soát vòng 2 — lỗi thật còn sót (#35–#40)

| # | Sửa gì | Vì sao (đọc từ code gốc) |
|---|---|---|
| 35 | `ks()` **dừng sau 12 lần thử** + cảnh báo | `setTimeout(()=>ks(n,e), e+5e3)` với `e` **không bao giờ tăng** ⇒ retry vĩnh viễn mỗi 5 s, giữ port cũ trong closure, `await so()` (đọc storage) vô hạn |
| 36 | `yc()` bọc `getPlatformInfo` trong catch | `setInterval(chrome.runtime.getPlatformInfo, 25e3)` — Promise reject khi ext bị reload ⇒ **unhandled rejection trong SW** (cùng bản chất `context invalidated` nhưng không hiện ở Console trang) |
| 37 | `la()` log `[REQ] TIMEOUT/ABORT …` | `catch{ console.log(...) }` + trả `null` im lặng; `requestTimeout` của `graphql()` **là code chết** (không truyền xuống `la`) |
| 39 | `no()` bỏ ghi `requestCount` | sau #34 không còn ai đọc ⇒ I/O chết mỗi lần bật extension |
| 40 | cache ảnh `Ca` giới hạn **50 entry (LRU)** | `Map` giữ `ImageData` theo URL, không TTL, không giới hạn. **Đính chính (vòng 4):** `Qi()` có `finally{Ca.delete(n)}` nên entry chỉ tồn tại **khi ảnh đang xử lý** — đây **không phải rò RAM**, chỉ là chặn trần khi bắn song song rất nhiều |

**Harness mới `patches/tests/status-retry.js`** — mô phỏng `so()` luôn thiếu thông tin:
gốc retry mãi, bản vá dừng sau 12 chu kỳ và in `[STATUS] van thieu thong tin sau 12 lan thu - dung`.

**Để ngỏ có chủ ý:**
* `#38` dùng lại kết quả `readMainPage()` trong 3 s theo `pageId` — giảm mạnh số lần tải
  `facebook.com` khi gửi nhiều tin liên tiếp, **nhưng** chạm vùng đổi profile ⇒ cần bạn đồng ý.
* `La`/`Fa` (cache InboxNormal) không bao giờ dọn — dọn sẽ làm chậm lần gửi sau, nên **không** vá.


### Rà soát vòng 3 — parse dữ liệu & watchdog (#41–#44)

| # | Sửa gì | Vì sao |
|---|---|---|
| 41 | `isUploadBlocked`: `JSON.parse` có try, cache hỏng thì **xoá key** + log | Đây là chỗ **quyết định retry khi tin nhắn lỗi** (`1545012/1545006`). Cache hỏng ⇒ ném ⇒ tin fail không rõ lý do ⇒ đúng kiểu "thỉnh thoảng, phải gỡ cài lại" |
| 42a–d | `cachefeedbackId` / `feedbackFromCache` (post + live): parse an toàn, **giới hạn 200 entry** | `setItem` trước đây **không bao giờ xoá** ⇒ object phình theo tháng, mỗi lần ghi là read+write cả object |
| 43 | `listen()`: `if(t.shouldStop) return` trước khi hẹn giờ lại | Stop listener khi batch đang bay ⇒ nhánh lỗi **hẹn giờ mới** ⇒ vòng poll **sống lại mỗi ~50–250 ms mãi mãi** |
| 44 | `Wa` (referer): cache RAM `self.__refCache` + giới hạn **300 entry** | Mỗi lần đổi referer = 1 read + 1 write **toàn bộ** object, không giới hạn |

**Harness `patches/tests/vong3.js`** (đã chạy, PASS):
* cache `uploadBlocked` hỏng ⇒ **không ném**, trả `false`, **xoá key**
* cache tốt còn hạn ⇒ `true`; hết hạn ⇒ `false`; không có cache ⇒ `false`
* ghi **300** feedback ⇒ còn đúng **200** entry, entry mới nhất vẫn còn
* `listen()` không còn nhánh hẹn giờ vô điều kiện
* `Wa` đọc RAM trước, giới hạn 300

**Đã kiểm tra không phá gì:** `RUN_STRING_TIMEOUT`, `__rsfMap`, `__rsfObj`, `__rsfQ`,
`__logCache`, `Z` no-op, `inboxNormals`, `pancGlobalWorker`, `generateUsid(){return null}`,
`Sec-Ch-Ua` gốc, doc_id 5 h, `uploadBlocked` 7 ngày — **tất cả còn nguyên**.

### Rà soát vòng 4 — định danh không khai báo (#45–#50)

Vòng này **không đọc log**, mà **parse AST** (acorn + eslint-scope) toàn bộ
`background.js` rồi hỏi: biến nào đang được **đọc/ghi mà không hề được khai báo**?
Bundle bị minify thành 19 dòng, mỗi dòng 20–90 KB, nên đây đúng là lớp lỗi mà `grep`
và đọc bằng mắt bỏ sót. Kết quả trên **bản gốc**: 8 định danh như vậy.

| # | Sửa gì | Vì sao (đo được) |
|---|---|---|
| 45 | `_n()`: bỏ `data=JSON.parse(n)` (biến không khai báo) | File là ES module ⇒ **strict mode** ⇒ gán vào biến chưa khai báo là `ReferenceError` **ngay**. Hệ quả: `Wa.get` **luôn** `undefined` (cache referer vô dụng) và mỗi `Wa.set` **ghi đè mất** entry của URL khác. Đã chạy `node` xác nhận: trước vá đọc ra `{}`, sau vá đọc ra đúng entry |
| 46 | `ec()`: `logger.ferror` → `C.error` | `logger` **không tồn tại** (logger thật là `C`) ⇒ ném **trong `catch`** ⇒ mất luôn giá trị `[]` mà hàm định trả, và lượt xử lý thread-mapping bị bỏ |
| 47 | `getFacebookThreads()`: `Project.reject()` → `Promise.reject(lý do)` | `Project` không tồn tại ⇒ app chỉ thấy `Project is not defined` thay vì **lý do thật** (response GraphQL hỏng) |
| 48a–c | `Ml.get()` (nút "lấy sản phẩm"): bỏ `this.he`, chặn `exec()` null, chặn regex ảnh không khớp, `productId` → `this.convId` | **4 lỗi trong cùng 1 hàm**: `this.he` không có trong class, `l[1]`/`m[1]` khi `exec()` trả `null`, `productId` không tồn tại ⇒ chức năng này **hỏng 100%** dù trang FB đủ meta |
| 49a | `listen()`: `ctx.loggedIn` → `ctx.userID` | `loggedIn` xuất hiện **đúng 1 lần** trong toàn bộ extension và **chưa bao giờ được gán** ⇒ `!undefined` luôn đúng ⇒ `listen()` **return ngay dòng đầu** |
| 49b–c | `listen()` / `load_list_messages()`: `.always(cb)` → `.then(...).catch(...)` | `.always` **không tồn tại** trên Promise thật (đã grep toàn bộ extension, kể cả `offscreen`/`pancext`/`sandbox.html`: không bluebird, không `Promise.prototype.always`) ⇒ `TypeError` ngay, **không catch nào bao** ⇒ instance nằm lại ở trạng thái chết, bấm "nghe" tiếp không có tác dụng cho tới khi F5 |
| 50 | `sa()`: `Object.keys(obj)` → `Object.keys(n)` | `obj` không tồn tại, **nhưng nhánh này không bao giờ chạy** (`Object.entries` có từ Chrome 54, MV3 ⇒ Chrome ≥ 88). Thuần phòng ngừa, **không đổi hành vi** |

**Harness `patches/tests/vong4.js`** (đã chạy, 20/20 PASS) — chạy **thật** code đã vá,
không chỉ grep:
* `Wa.get` đọc lại được entry đã lưu; `Wa.set` **không xoá** entry của URL khác
* `ec()` đầu vào sai ⇒ **không ném**, trả `[]`; vẫn tìm đúng phần tử lồng nhau
* `getFacebookThreads()` reject bằng `MALFORMED_LOAD_THREADS_RESPONSE` (có lý do)
* og:title khớp ⇒ decode đúng; **không khớp ⇒ `false`, không ném**
* chưa có `userID` ⇒ `listen()` **không** gửi request
* `sa()` chạy đúng

**Quét lại sau khi vá** (acorn + eslint-scope trên bản đã vá): `logger`, `Project`,
`data`, `productId`, `obj`, `his`, `_listener` — **không còn cái nào**. Danh sách còn
lại toàn là global hợp lệ (`chrome`, `self`, `fetch`, `GraphQL`, …).

**Hai mục cần cân nhắc trước khi cài** (đều **tắt được**, xem cột cuối):
`#48` là chỗ **duy nhất** phải suy luận ngữ nghĩa (`convId`) vì không có log/HAR nào
chứa `LOAD_ECOMMERCE_PRODUCT`; `#49` làm **LISTEN_INBOX chạy lại được** (trước đó chết
hẳn) — nếu shop không dùng tính năng "nghe" của extension thì `--no-49` cho chắc.

**Đã kiểm tra không phá gì:** 480 khai báo top-level, 171 message type, 10 chữ ký hàm
chính — **thiếu 0**; `try{` 191→244, `catch` 262→323.

### Vá bổ sung khi gặp lỗi "không gửi được tin nhắn hình ảnh" (#61)

Người dùng báo gửi ảnh không đi. Truy đường gửi ảnh (`REPLY_INBOX_PHOTO` →
`InboxNormal.doUpload` → lỗi ⇒ `getErrorHandler`) thì thấy **không phải lỗi mới**, mà là một
cái bẫy có sẵn trong bản gốc:

| # | Sửa gì | Vì sao gây "không gửi được ảnh" |
|---|---|---|
| 61a | thêm `clearUploadBlocked(pageId)` | `setUploadBlocked()` ghi dấu **7 ngày** (`wl = 6048e5`) mỗi khi upload dính `3252001` / "You're Temporarily Blocked" — nhưng **không có chỗ nào xoá dấu** |
| 61b | `doUpload()`: upload thành công (`payload.metadata[0]`) ⇒ `clearUploadBlocked()` | Dấu cũ còn ⇒ `isUploadBlocked(pageId)` luôn `true` trong 7 ngày ⇒ `getErrorHandler` gặp `1545006`/`1545012` trên tin **có ảnh** sẽ chọn `reuploadPhotosByApi` (đường API `access_token`) thay vì `reuploadPhotos` (đường session đang dùng được) ⇒ **gửi ảnh hỏng, không thử lại đường bình thường** |

**Đo được (`patches/tests/vong6b.js`, 14 kiểm tra, chạy cả 2 bản):**

```
bản gốc: dính 3252001 ⇒ bị coi là đang chặn
bản gốc: sau 200 lần upload thành công VẪN coi là đang chặn   ← dấu không bao giờ được xoá
bản gốc: dấu kéo dài ~168 giờ (7 ngày)
bản vá : sau khi xoá dấu ⇒ KHÔNG còn coi là đang chặn
bản vá : chỉ xoá dấu của đúng page được upload
```

Đối chứng ngược: `vong6b.js` trên bundle gốc ⇒ 2 FAIL, exit 1.

**Nhánh `getErrorHandler` giữ nguyên từng byte** — chỉ làm cờ hết kẹt, không đổi quyết định retry.

### Rà soát vòng 6 — `ctxFromHtml` là `async` nhưng bị gọi **không `await`** (#52–#60)

Vòng này quét theo trục **"promise bị bỏ rơi"**: cắt AST rồi đối chiếu mọi chỗ gọi hàm
`async` mà kết quả không được `await`/`return`/`.then`. Hai vòng quét trước đó trên cùng
trục cho ra 91 và 89 "nghi vấn" nhưng gần như toàn bộ là **nhiễu do trùng tên biến** của
bản minify (`set`, `log`, `send`, `init` xuất hiện ở nhiều class khác nhau). Lần này lọc
theo đúng class/method của extension nên chỉ còn **9 chỗ thật**, tất cả đều đã vá.

| # | Chỗ sửa | Vì sao là lỗi thật |
|---|---|---|
| 52 | `load_html()`: `await this.ctxFromHtml(t)` | Caller dùng `.then(...persistBase…, a())`: bản gốc resolve khi ctx **còn trống** ⇒ `persistBase` ghi lại một base **rỗng** (không `dtsg`, không `userID`) vào `chrome.storage` |
| 53 | `Gl.send()`: `await e.base.ctxFromHtml(t)` | Ngay sau đó đọc `ctx.dtsg`/`ctx.userID` để dựng request gửi sticker ⇒ bản gốc gửi với ctx cũ/rỗng |
| 54 | `Gl.send()`: `await e.base.ctxFromHtml(d)` (bản html thứ 2) | Cùng lý do, trên nhánh đọc `data-commentid` |
| 55 | `Bm.send()`: `await l.base.ctxFromHtml(h)` | `parseFbRes`/`buildHeaders` chạy ngay sau, cần ctx mới |
| 56 | `createPageContext()`: `await u.ctxFromHtml(t)` | `new GraphQL({base:u}).graphql(...)` gọi ngay sau ⇒ GraphQL dựng header từ base rỗng |
| 57 | `handle()`: `return this.unblock(a.id)` | `.then().catch()` ở `BLOCK_FACEBOOK_USER` chỉ bắt được lỗi **khi có `return`**. Bản gốc: `unblock` reject ⇒ lỗi thành unhandledRejection, app vẫn nhận **`BLOCK_FACEBOOK_USER_SUCCESS`** (báo thành công giả) |
| 58 | `loadPosts()`: `return o.trigger_post_to_pancake(...)` | `Promise.all(c)` không chờ việc thật ⇒ service worker bị Chrome kill giữa chừng là **mất lượt rescue_mode** của cả lô, mà `lastModifiedAt` đã bị đẩy lên |
| 59 | `SEND_STICKER_COMMENT`: `.catch` → `SEND_STICKER_COMMENT_FAILURE` | `send()` ném trước `try` (html `null` ⇒ `ctxFromHtml(null)` ném) ⇒ không có message nào ⇒ task treo trên UI |
| 60 | `REPLY_INBOX_PHOTO`: `return $.send(...)` | `Bm.send` là `async`; gọi trần ⇒ reject **rơi khỏi** `.catch` ⇒ không bao giờ có `REPLY_INBOX_PHOTO_FAILURE` |

**Chạy thật để chứng minh (`patches/tests/vong6.js`, 27 kiểm tra, PASS hết):**

| Mục | Bản gốc | Bản vá |
|---|---|---|
| 52 | `dtsg` **còn trống** khi `load_html()` resolve | `dtsg` có ngay |
| 57 | `unblock` lỗi ⇒ `handle()` **RESOLVE** + `unhandledRejection` | `handle()` **REJECT** |
| 58 | **0/3** việc xong khi `Promise.all` resolve | **3/3** |
| 59 | không message nào | `SEND_STICKER_COMMENT_FAILURE` |
| 60 | không message nào | `REPLY_INBOX_PHOTO_FAILURE` |

**Kiểm chứng ngược:** chạy `vong6.js` trên bundle gốc ⇒ **10 FAIL, exit 1**; trên bản vá ⇒
**0 FAIL, exit 0**.

**Không sửa (cố ý):** `u.ctxFromHtml(t)` trong `UiContext` fallback của vòng 2 — tôi đã định
thêm `.catch` nhưng mục #15/#34 đã thay cả vùng `Fs()` đó, nên chuỗi gốc không còn tồn tại;
ép vá nữa là sửa trên code đã đổi. Ghi lại để không ai tưởng nó bị bỏ sót.

### Rà soát vòng 5 — `new Promise(async …)` treo vĩnh viễn (#51)

Vòng này quét **cấu trúc** thay vì định danh: cặp `new Promise(async …)`, Map/Object
phạm vi module, key storage ghi-mà-không-đọc, key trùng trong object, `case` trùng trong
switch, method trùng tên giữa các class.

**Kết quả quan trọng nhất: một chuỗi 3 lỗi cộng hưởng trên đúng đường khởi tạo inbox.**

| # | Sửa gì | Vì sao (đo được) |
|---|---|---|
| 51a | `makeInboxViewUrl()`: thêm `default` | `switch` không có `default` ⇒ nếu `za.get(pageId)` không khớp case nào, hàm trả **`undefined`** ⇒ `k(undefined)` trả `null` ⇒ `ctxFromHtml(null)` ném `TypeError` |
| 51b | `InboxNormal.init()`: bọc **toàn bộ** executor trong `try` | Executor `async` + `await` **ngoài** `try` ⇒ nếu `restoreBase()` reject, lỗi thành **unhandledRejection** của một promise bị bỏ, còn promise `init()` trả về thì **pending mãi mãi** |
| 51c | `sendInbox()`: `await buildSendParams()` vào trong `try` | Cùng bệnh, ngay trên **đường gửi tin**: `findInternalMessage` lỗi ⇒ `sendInbox` treo im lặng, app không bao giờ nhận `SEND_INBOX_FAILURE` |

**Đã chứng minh bằng `node`, không suy đoán:**

```
--- BẢN GỐC ---
  [unhandledRejection] FB trả trang lỗi / mất mạng ← promise ngoài KHÔNG BAO GIỜ settle
kết quả: ### TREO VĨNH VIỄN ###
--- SAU KHI BỌC TRY ---
kết quả: REJECTED: FB trả trang lỗi / mất mạng
```

Đây là lần đầu tiên tìm được lỗi **giải thích được triệu chứng "bấm gửi không có gì
xảy ra, không lỗi, không timeout"** mà không cần tới log người dùng.

**Harness `patches/tests/vong5.js`** (15/15 PASS trên bản vá) — chạy **thật** code:
* `makeInboxViewUrl` với `za.get()` trả `false` ⇒ **không** trả `undefined`; case 3/5/6 **không đổi**
* `restoreBase` reject ⇒ promise **settle** (không treo)
* `makeInboxViewUrl` reject ⇒ promise **settle**
* `ctxFromHtml` ném `TypeError` ⇒ promise **settle** (đúng kịch bản 51a+51b)
* `buildSendParams` reject ⇒ gọi `v({success:!1,message:"BUILD_SEND_PARAMS_ERROR"})`, **không treo**

**Kiểm chứng ngược:** chạy cùng file test trên **bản gốc** ⇒ 2 mục `FAIL` và tiến trình
**chết vì unhandled rejection** — đúng như dự đoán.

**Đã kiểm tra không phá gì:** 480 khai báo, 171 message type — thiếu 0; mọi URL inbox
(`www.facebook.com/<id>/inbox`, `latest/inbox/messenger?asset_id=…`) **giữ nguyên**.

Đánh giá tổng thể bản vá (kể cả các điểm yếu chưa xử lý): `patches/DANH-GIA-BAN-VA.md`.



### Cái gì **vẫn** có thể lag (không sửa được trong khuôn khổ extension)

1. **Không có hàng đợi gửi cho inbox.** Extension nhận `REPLY_INBOX_PHOTO` và bắn ngay; app Pancake
   tự xếp làn. Mục 12 chỉ giãn nhịp cho **bình luận** (0.6–1.8 s). Muốn xếp hàng cho inbox phải
   sửa cấu trúc SW + có thể lệch thứ tự tin ⇒ ngoài phạm vi "vá nhỏ".
2. **Mỗi lần gửi vẫn đổi profile Facebook** (`startCheck(..., true)`) — đây là thiết kế của app.
   Mục 4 chỉ thêm 1 lần retry + cảnh báo rõ. Đổi profile = 1–2 request HTML `facebook.com`
   ⇒ mỗi tin vẫn tốn ~1–2 s. Đây là nguồn lag **lớn nhất còn lại**, thuộc về Pancake.
3. **`timeoutKey` 35 s**: tin nhắn inbox có hạn 35 s (`ro()`), hết hạn trả `execute task timeout`
   ⇒ app hiện đỏ. Không tăng được vì app đã hẹn giờ ở phía nó.
4. **MV3 service worker không có `chrome.alarms`** — chỉ dựa vào port + offscreen keepAlive 20 s.
   Thêm alarms là thêm quyền/bản chất mới ⇒ không làm.
5. **Doc_id "cào" từ bundle Facebook** (cache 5 h) — bản chất dễ vỡ; mục 9/10/11 chỉ làm nó
   **báo lỗi rõ và thử lại 1 lần**, không thể làm nó hết vỡ.
6. Lỗi **bị động từ Facebook**: HAR trong repo có 86+ response
   `error 1545041 "Người này hiện không có mặt"`; tin nhắn chỉ có retry cho `1545012` (qua socket),
   `1545041` rơi vào `cannotRetry`. Đây là hành vi của FB/thiết kế app, không phải bug vá được.

### "Thỉnh thoảng phải gỡ đi cài lại" — nguyên nhân & cách tránh

| Nghi phạm | Đã vá? | Ghi chú |
|---|---|---|
| Promise `runStringFunction` treo vĩnh viễn (mục 13) | ✅ | Trước đây chỉ còn cách tắt/bật ext |
| Rule `declarativeNetRequest` bị ghi đè chéo / trùng id (mục 1) | ✅ | Rule rác tích tụ dần qua các lần gửi |
| doc_id cache 5 h + `post:feedback_id` cache vĩnh viễn (mục 5/9) | ✅ | Hết hạn/không bóc được ⇒ lỗi rõ, tự tải lại |
| Bản Web Store tự cập nhật đè bản đang dùng | ✅ | Đã bỏ `update_url` ở bản vá |

Nếu vẫn thấy "ì" mà **không cần gỡ cài**, làm theo thứ tự:

1. **F5 trang Pancake** (nạp lại content script + port).
2. `chrome://extensions` → card extension → **Reload** (nút ↻) — tương đương gỡ/cài nhưng 2 giây.
3. Nếu vẫn lỗi: mở **service worker → Inspect → Application → Storage**, xoá 3 key
   `GraphQLDocId_docIdsMap`, `fb_ui_version`, `routing_app_config` rồi Reload ext
   (xoá cache doc_id/ui-version là thứ "gỡ cài lại" vẫn làm giúp, nhưng nhanh hơn nhiều).

---

## B. Vá lỗi gửi bình luận (mục 1–12)

| # | Vá | Vì sao (khớp hiện tượng "trượt một số bình luận") |
|---|---|---|
| 1 | `hs()` (rule Referer): **1 rule / (header+URL)**, `id` = hash FNV-1a của `header|url` | Bản gốc xoá rule theo *header* (bất kể URL), cấp `id = rules.length+1` ⇒ 2 request song song **trùng id** (lỗi bị `catch` nuốt) và **xoá rule của URL khác** ⇒ FB nhận request sai/thiếu Referer |
| 2 | `Ec()`: không đặt `Referer: ""` | Rule Referer rỗng làm FB coi request là lạ |
| 3 | `Te.send()`: `catch{}` → **log + trả `message`** | Bản gốc nuốt 100% lỗi comment; app chỉ nhận FAILURE rỗng. **Không tự retry** (tránh gửi trùng) |
| 4 | `startCheck(r=true)`: switch profile **retry 1 lần sau 2 s** + cảnh báo rõ | Ca switch profile fail thoáng qua ⇒ comment đi bằng profile cá nhân ⇒ FB từ chối im lặng |
| 5 | `post:feedback_id` **TTL 6 h** + lỗi rõ | Bản gốc cache vĩnh viễn; post đổi/bị xoá ⇒ mutation lỗi, bị nuốt |
| 6 | `getPostHtml()`: ném `POST_HTML_LOGIN_OR_CHECKPOINT` khi 401/403/429, URL login/checkpoint, hoặc câu "Bạn tạm thời bị chặn" | Trang login trả HTTP 200 ⇒ bản gốc coi là HTML post ⇒ chết ở khâu tìm doc_id |
| 7-8 | `SEND_COMMENT_FAILURE` mang `message` (cả 2 nhánh) | App đã đọc `data.message` ⇒ nay hiện được lý do thật. Bản gốc `g?g():...` ⇒ SWITCH xong rồi **im lặng** |
| 9 | Thiếu `doc_id` ⇒ **tải lại 1 lần** | doc_id cào từ bundle FB; gặp 429/500 thì `ajaxWithoutException` trả `""` im lặng ⇒ bỏ luôn comment |
| 10-11 | Guard `MISSING_DOC_ID` + đọc `errors[]`/`COMMENT_CREATE_NODE_MISSING` | Bản gốc truy cập `c.data.comment_create…` ⇒ **TypeError** bị `catch{}` nuốt; nay biết FB nói gì |
| 12 | Giãn nhịp **0.6–1.8 s** trước mỗi comment | Bản gốc không có limit cho comment (`wa` lock chỉ dùng cho crawl) ⇒ 429 khi bắn lô |

## Cố ý KHÔNG làm (ngoài khuôn khổ extension)

1. **`client_mutation_id: "10"` cố định** — giá trị app Pancake truyền sang; không HAR nào trong
   repo chứng minh FB khử trùng theo trường này ⇒ sửa là đổi hợp đồng dựa trên phỏng đoán.
2. **`reply_comment_parent_fbid = btoa("comment:" + conversationId)`** — cần 1 HAR "gửi được" +
   1 HAR "không gửi được" của tab Bình luận mới dám sửa; đoán sai sẽ hỏng cả ca đang chạy tốt.
3. **Bỏ hẳn switch-profile khỏi đường gửi** — thiết kế của app.
4. **Hàng đợi toàn cục cho inbox**, **`chrome.alarms`**, **`restoreOriginProfile()` sau comment** —
   đổi kiến trúc/quyền, không phải "vá nhỏ".
5. **`scripts/worker.js` bị thiếu trong bản dump** (`pancext.html` trỏ tới nó) — không tự viết
   thay file của Pancake; nó không ảnh hưởng luồng comment/inbox trong service worker.
6. **Không ký lại CRX, không đổi `version`** — để app vẫn nhận diện (`extVersion 269`).

## Cách kiểm chứng sau khi cài

1. `chrome://extensions` → card extension → **service worker** → *Inspect*.
2. Dùng app bình thường 5–10 phút, gửi cả inbox lẫn bình luận.
3. Xem console SW:
   - Không còn `UPDATE DYNAMIC RULE ERROR`, không còn chuỗi `UPDATE DYNAMIC RULES FOR URL …`
     dày đặc (mục 1–2).
   - Comment lỗi nay có lý do: `[SEND_COMMENT] FAIL … MISSING_DOC_ID` / `POST_HTML_LOGIN_OR_CHECKPOINT`
     / `errors[0].description` của FB (mục 3, 6, 11).
   - Không còn khoảng "đứng im" khi gửi (mục 14–18) — so sánh bằng số dòng
     `Time remain send inbox:` trong log cũ (`console-1796119063831.log` có 224 dòng, tức 224 lần
     suýt hết hạn 35 s).
4. Nếu vẫn trượt: giữ log SW + 1 HAR tab Bình luận — lúc đó mới đủ dữ liệu để xét mục C.1/C.2.

## Rủi ro / lưu ý

- Vá trên **bản minify đã build**. Pancake ra `0.5.63+` thì script sẽ báo `KHÔNG khớp` ở mục đổi code
  ⇒ **đừng cài** bản nửa vá nửa không; cập nhật script theo build mới.
- Vá xong vẫn là code của Pancake: khiếu nại vận hành nên kèm log để họ sửa gốc.
- Đừng chạy bản vá **cùng lúc** với bản store trong cùng profile Chrome.
