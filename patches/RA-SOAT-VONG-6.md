# Rà soát vòng 6 — "promise bị bỏ rơi"

Ngày: 2026-12-12 · Bundle gốc: `0.5.62_0/assets/background.js-EHsGnyIc.js` (412.772 B)
Bản vá: `0.5.62_0-fixed` (420.107 B) · Script: `patches/patch-0.5.62.py` (68 mục)

Vòng này tôi quét theo một trục **mới**: **hàm `async` được gọi mà không `await`/`return`.**
Không phải trục "biến không khai báo" (vòng 4) hay "promise treo" (vòng 5) nữa.

---

## 1. Kết quả: 9 lỗi thật, tất cả đã vá

Câu hỏi trung tâm: `ctxFromHtml(e)` được khai báo **`async`** (bên trong nó `await`s
`runStringFunction` cho `MRequestConfig`, `SiteData`, `ServerNonce`, …). Nhưng nó được gọi ở
**27 chỗ**, và **8 chỗ gọi trần không `await`**.

Hệ quả không phải "treo" như vòng 5, mà là **dùng base khi nó còn rỗng**:

| # | Chỗ sửa | Hậu quả cụ thể ở bản gốc |
|---|---|---|
| 52 | `load_html()`: thêm `await this.ctxFromHtml(t)` | Caller là `this.base.load_html(i).then(() => { this.base.persistBase(...); a() })`. Vì `load_html` resolve ngay khi `ctxFromHtml` **chưa chạy xong**, `persistBase` ghi vào `chrome.storage` một base **rỗng** (`dtsg`, `userID`, `Env` đều chưa có). Lần sau `restoreBase()` đọc đúng cái base rỗng đó ⇒ request gửi thiếu token. |
| 53 | `Gl.send()`: `await e.base.ctxFromHtml(t)` | Ngay sau là `e.base.ctx.dtsg` / `e.base.ctx.userID` để dựng request gửi sticker ⇒ bản gốc gửi với ctx **cũ** (hoặc rỗng). |
| 54 | `Gl.send()`: `await e.base.ctxFromHtml(d)` | Cùng lý do, trên bản html thứ 2 (đọc `data-commentid`). |
| 55 | `Bm.send()`: `await l.base.ctxFromHtml(h)` | `l.base.parseFbRes(h)` và `buildHeaders()` chạy ngay sau, cả hai đọc ctx. |
| 56 | `createPageContext()`: `await u.ctxFromHtml(t)` | `new GraphQL({base:u, pageId:e})` gọi ngay sau ⇒ GraphQL dựng header từ base rỗng, `graphql()` fail với lỗi trông như "FB từ chối". |
| 57 | `handle()`: `return this.unblock(a.id)` | Ở `case "BLOCK_FACEBOOK_USER"`: `new $s(r.data).handle().then(SUCCESS).catch(({errorCode,errorDescription})=>FAILURE)`. Bản gốc **không return** nên promise của `handle()` resolve ngay; `unblock()` reject 3 giây sau đó ⇒ lỗi thành **unhandledRejection**, và app Pancake đã nhận **`BLOCK_FACEBOOK_USER_SUCCESS`** — **báo thành công giả**. |
| 58 | `loadPosts()`: `return o.trigger_post_to_pancake(...)` | `await Promise.all(c)` không chờ việc thật (đã đo: **0/3**). Nếu service worker bị Chrome kill trong khoảng đó — rất hay xảy ra vì `setTimeout(..., 3e5)` giữ SW — thì **mất lượt `rescue_mode`** của cả lô, trong khi `lastModifiedAt` đã bị đẩy lên ⇒ các bài đó **không bao giờ được rescue lại**. |
| 59 | `SEND_STICKER_COMMENT`: `.catch` phát `SEND_STICKER_COMMENT_FAILURE` | `send()` ném **trước** `try` (html `null` ⇒ `ctxFromHtml(null)` ném, hoặc `a` không match `gfid`) ⇒ không có message nào ⇒ task treo trên UI, user chỉ thấy "đang gửi". |
| 60 | `REPLY_INBOX_PHOTO`: `return $.send(...)` | `Bm.send` là `async`; gọi trần ⇒ reject **rơi khỏi** `.catch` của chính chuỗi đó ⇒ **không bao giờ** có `REPLY_INBOX_PHOTO_FAILURE`. |

Ghi chú quan trọng về #57: `handle()` cũng được gọi ở nơi khác, nhưng chỉ ở đây mới có
`.then(SUCCESS)` không kèm điều kiện. Vì vậy đây là lỗi "báo sai trạng thái", không phải lỗi
"không gửi được" — tôi xếp nó vào nhóm nghiêm trọng nhưng **khác bản chất** với #51.

---

## 2. Chứng minh bằng `node`, không suy đoán

`patches/tests/vong6.js` — **27 kiểm tra**, mỗi mục đều chạy **cả hai bản** để thấy khác biệt:

```
52)  bản vá : dtsg có ngay khi load_html() resolve
     bản gốc: dtsg CÒN TRỐNG khi load_html() resolve   ← lỗi cũ
57)  bản vá : unblock lỗi ⇒ handle() REJECT (app nhận FAILURE)
     bản gốc: unblock lỗi ⇒ handle() RESOLVE (SUCCESS giả)
     bản gốc: lỗi unblock bị BỎ RƠI (unhandledRejection) — ["graphqlFailed"]
58)  bản vá : cả 3/3 việc xong trước khi Promise.all resolve
     bản gốc: 0/3 việc xong khi Promise.all resolve
59)  chạy thật: lỗi ⇒ có SEND_STICKER_COMMENT_FAILURE — ["SEND_STICKER_COMMENT_FAILURE"]
60)  bản vá : lỗi ⇒ app nhận REPLY_INBOX_PHOTO_FAILURE
     bản gốc: KHÔNG có message nào ⇒ UI im lặng
```

Kết quả:
* bản vá ⇒ **0 FAIL**, exit 0
* bản gốc ⇒ **10 FAIL**, exit 1

Lệnh:
```bash
node patches/tests/vong6.js 0.5.62_0-fixed   # TẤT CẢ OK
node patches/tests/vong6.js 0.5.62_0         # 10 kiểm tra THẤT BẠI
```

---

## 3. Những gì tôi **đã quét và kết luận là KHÔNG có lỗi**

Bảng này quan trọng ngang phần trên: nó cho biết vòng này **không** phải chỉ đi tìm cho có.

| Trục quét | Số hit thô | Kết luận |
|---|---|---|
| Catch-block đọc biến chỉ khai báo trong `try` (TDZ) | 0 | sạch |
| Câu lệnh sau `return`/`throw`/`break`/`continue` | 0 | sạch |
| `for(;;)` không có `break`/`throw`/`return` | 7 | cả 7 đều có lối thoát (`configureWithRetry` ném khi `Ol[e]` undefined) |
| Tham số che biến ngoài cùng tên và không dùng | 16 | **toàn nhiễu minify** (`e,t,a,r,i,c,o,s,l…`) |
| `await` một hàm được cho là không `async` | 91 | **quét KHÔNG hợp lệ** — tên `K`, `le`, `t` được dùng lại cho 5+ hàm khác nhau, trong đó có `async function K`. Không dùng kết quả này. |
| `.map(async …)` / `.forEach(async …)` bỏ rơi promise | 0 | sạch |
| Gọi hàm `async` bằng lời gọi trần (mọi nơi) | 89 | sau khi lọc theo class/method của extension còn **9** ⇒ chính là #52–#60 ở trên |
| `JSON.parse` trên chuỗi từ network không `try` | đã rà | các chỗ còn lại đều nằm trong `try` hoặc đã vá ở #45/#48b |
| `Map`/`Set` phạm vi module phình trên đường nóng | đã rà | #40/#44 đã chặn trần (`__caSet` 50, `__refCache` 300) |
| `setTimeout`/`setInterval` không bao giờ `clear` | đã rà | các timer định kỳ đều có `clear` (#33/#35), trừ `setTimeout(3e5)` của `loadPosts` — **cố ý** (nhịp polling) |
| `this.waitBetweenRequest()` không `async` nhưng bị `await` | 1 | **không phải lỗi**: hàm trả `new Promise(...)` trực tiếp, `await` một promise là hợp lệ |
| `s.length==i.length` trong `loadPosts` | 1 | **không phải lỗi**: cả hai là number |
| `c=>(f&&await t(),f=!0,n(p))` trong `S_` | 1 | **không phải lỗi**: đúng chủ ý — trang đầu không chờ, các trang sau chờ |

---

## 4. Ba chỗ tôi tự làm sai trong vòng này (và cách sửa)

1. **Lần quét đầu tiên báo "0 hai-lần" là sai.** `scan6f.js` thoát sớm ngay khi thấy câu cuối
   là `await …`, nên bỏ qua đúng cái tôi cần tìm: `await Promise.all(c)` trong `loadPosts` là
   câu cuối, còn lời gọi bị bỏ rơi nằm **bên trong** arrow của `.map`. Viết lại (`scan6i.js`,
   chỉ tìm `ExpressionStatement` gọi hàm async, không quan tâm câu cuối) mới ra #58.
2. **Hai lần quét trước trên cùng trục cho kết quả rác.** 91 và 89 hit gần như toàn bộ là nhiễu
   do bản minify dùng lại tên (`set`, `log`, `send`, `init`). Tôi đã suýt báo "89 chỗ bỏ promise"
   — nếu báo vậy là sai hoàn toàn. Phải lọc theo **class/method khai báo trong chính bundle**
   mới có nghĩa.
3. **Định thêm mục #61 nhưng rồi bỏ.** `it.ctxFromHtml(a)` trong `Fs()` không có `.catch` ⇒
   reject thành unhandledRejection. Nhưng mục #15/#34 **đã thay cả vùng `Fs()`** đó, nên chuỗi
   gốc không còn tồn tại trong bản vá; ép thêm mục nữa là sửa trên code đã đổi. Script in
   `[!] 61 … KHÔNG khớp (0 lần) ⇒ bỏ qua` — tôi xoá mục đó thay vì nới lỏng điều kiện khớp.

---

## 5. Ảnh hưởng tới những gì — nói rõ để không hiểu nhầm

* **Có tác động tới đường gửi inbox**: #55 (`Bm.send`) và #60 (`REPLY_INBOX_PHOTO`).
* **Có tác động tới sticker comment**: #59, #53, #54 (`Gl.send`).
* **Có tác động tới rescue_mode/`loadPosts`**: #58 — đây là đường "cào bài TODO" của luồng
  invite-like và comment, không phải đường gửi tin.
* **Có tác động tới block/unblock user**: #57 — sửa **báo cáo sai trạng thái**, không sửa hành vi.
* **Không đụng tới**: giao thức message với app Pancake (95 message type trước và sau **giống
  nhau**), URL inbox (5 + 3 + 2 + 5 chỗ, **giữ nguyên**), danh sách doc_id, thứ tự switch profile.

Kiểm tra toàn vẹn sau khi vá: **54 class** (không đổi), **95 message type** (không đổi),
`node --check` OK cho cả 4 file JS, `update_url` đã bỏ.

---

## 6. Điểm số

| | Trước vòng 6 | Sau vòng 6 |
|---|---|---|
| Số mục vá | 59 | **68** |
| Mục có bằng chứng chạy-thật | 28 | **38** |
| Harness | 5 | **6** (`vong6.js`, 27 kiểm tra) |
| Dấu hiệu trong `verify-patched.sh` | 55 | **69** |
| Phần trong `run-all.js` | 9 | **10** — `TẤT CẢ OK` |
| Lỗi "báo thành công giả" | 1 (#49b/49c `.always`) | **2** (thêm #57) |
| Lỗi "mất dữ liệu khi SW bị kill" | 0 | **1** (#58) |

Điều tôi **không** làm được và không nhận là đã làm: **chưa chạy trên Chrome thật.** Mọi kết
luận ở đây là chạy đoạn code đã trích ra trong Node với đối tượng giả lập, không phải đo trên
extension đang sống. Nếu anh/chị muốn bước tiếp theo có sức nặng nhất, đó là: cài bản vá, bắn
một lô 20–30 tin, rồi so log `[INBOX_INIT]`, `[SEND_INBOX]`, `[STICKER_COMMENT]` giữa hai bản.

---

## 7. Bổ sung sau khi người dùng báo "không gửi được tin nhắn hình ảnh"

Truy đường gửi ảnh thì ra một lỗi **khác hẳn** 9 mục ở trên, và **có sẵn trong bản gốc**
(không do vòng 6 gây ra):

`setUploadBlocked(pageId, response)` ghi `{expiredAt: now + 6048e5}` (**7 ngày**) vào
`chrome.storage` mỗi khi response upload có `error == 3252001` hoặc `errorSummary ==
"You're Temporarily Blocked"`. **Không có một chỗ nào đọc lại rồi xoá dấu.**

Dây chuyền hậu quả nằm đúng trên đường gửi ảnh:

```
doUpload()  →  response có 3252001  →  dấu 7 ngày
                                          ↓ (7 ngày sau đó)
sendInbox() →  FB trả 1545006 / 1545012  →  checkCanReuploadPhotos(t) đúng
                                          ↓
getErrorHandler(): await this.isUploadBlocked(e)
                     ? "reuploadPhotosByApi"        ← API access_token
                     : "reuploadPhotos"             ← đường session bình thường
```

Nghĩa là **một lần** FB chặn upload (rất hay gặp khi bắn lô ảnh) làm mọi tin có ảnh trong
**7 ngày** sau đó bị đẩy sang đường `reuploadPhotosByApi` — sai đường, và nếu `accessToken`
không dùng được thì `.catch(()=>{v()})` **kết thúc promise mà không có lý do** ⇒ app Pancake
không nhận `REPLY_INBOX_PHOTO_FAILURE` ⇒ UI coi như đang gửi.

Vá (#61a/#61b): thêm `clearUploadBlocked(pageId)`, gọi nó ngay khi `doUpload` thấy
`payload.metadata[0]` (tức upload **thành công**). Nhánh `getErrorHandler` **giữ nguyên từng
byte** — chỉ làm cờ hết kẹt.

Đo bằng `patches/tests/vong6b.js` (14 kiểm tra, chạy cả 2 bản): bản gốc sau **200 lần upload
thành công liên tiếp** vẫn trả `isUploadBlocked === true` với 168 giờ còn lại; bản vá thì
không. Đối chứng ngược trên bundle gốc: 2 FAIL, exit 1.

### Điều tôi KHÔNG nói

Tôi **không** chứng minh được đây chính là nguyên nhân ca của bạn. Đó là suy luận có căn cứ
trên đúng đường code, và là lỗi thật đáng vá. Nhưng "gửi ảnh không đi" còn nhiều khả năng khác
mà **chỉ log của bạn mới phân biệt được** — xem mục 8 dưới đây.

---

## 8. Cần log của bạn để chỉ đúng chỗ (tôi không đoán thay)

Trong Console của **service worker** (chrome://extensions → bản vá → "Inspect views:
service worker"), khi bấm gửi một tin **có ảnh**, đọc theo đúng thứ tự sau:

| Bước | Log / thông báo cần tìm | Nếu thấy ⇒ thủ phạm |
|---|---|---|
| 1 | `SEND_INBOX` / `Time remain send inbox:` **không xuất hiện** | tin không vào tới extension ⇒ sai pageId/port, không phải lỗi upload |
| 2 | `[UPLOAD_BLOCKED] …` (bản vá mới in khi xoá dấu) hoặc lỗi `3252001` | bị FB chặn upload — #61 giúp gỡ kẹt, nhưng vẫn phải chờ FB hết chặn |
| 3 | `InboxNormal: Encounter error while sendInbox` + object lỗi | đọc `H.error` / `errorDescription`: `1545012`, `1545006`, `1357004`, `1390008` ⇒ xem bước 5 |
| 4 | `REPLY_INBOX_PHOTO_FAILURE` có `error:` | app **có** nhận lỗi ⇒ UI phải báo đỏ; nếu UI vẫn im ⇒ lỗi phía app Pancake, không phải extension |
| 5 | **không** có `REPLY_INBOX_PHOTO_FAILURE` mà cũng **không** có `SUCCESS` | đúng nhánh `reuploadPhotosByApi().catch(()=>{v()})` — promise kết thúc **không lý do**. Đây là chỗ #61 nhắm tới, và là chỗ tôi **nên vá tiếp** nếu bạn gặp |
| 6 | `CAN_NOT_LOAD_FILE_TO_UPLOAD` | `ca(url)` không tải được ảnh: URL ảnh hết hạn / chặn CORS / ảnh trên host cần cookie ⇒ lỗi tải file, không phải lỗi gửi |
| 7 | `[INBOX_VIEW_URL]` / `[INBOX_INIT]` | đường khởi tạo inbox hỏng (vòng 5, #51) |

Nếu ở **bước 5**, đó là một lỗi nữa tôi đã thấy và **cố ý chưa sửa**: hai nhánh
`reuploadPhotos` / `reuploadPhotosByApi` trong `sendInbox` kết thúc promise bằng `v()` **trần**
— app Pancake không nhận được `REPLY_INBOX_PHOTO_FAILURE`, UI treo ở "đang gửi". Vá nó là
thay đổi hành vi báo lỗi (thêm message), nên tôi để bạn quyết.
