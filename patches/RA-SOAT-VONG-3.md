# Rà soát vòng 3 — 2 vòng trước đã sạch phần lớn; còn 3 lỗi thật + 2 tối ưu

Sau 38 mục vá, tôi đọc lại theo **luồng dữ liệu** (không đọc lướt) và tập trung vào
những chỗ **parse dữ liệu từ storage / response FB**. Kết quả: **3 lỗi thật** đáng vá,
2 tối ưu nhỏ, và 3 thứ **không nên** động.

---

## 1. LỖI THẬT

### 1.1 `isUploadBlocked()` — `JSON.parse` **không bọc try**, nằm trên đường gửi tin
```js
async isUploadBlocked(e){ let t = await q.getItem("uploadBlocked");
  if(t){ t = JSON.parse(t); const a = t[e]; return (a&&a.expiredAt) > Date.now() } return !1 }
```
`getErrorHandler()` gọi hàm này khi gặp `1545012 / 1545006` — tức **đúng lúc tin nhắn
đang lỗi và cần quyết định retry**. Nếu key `uploadBlocked` trong storage bị hỏng
(ghi dở, format cũ, ai đó sửa tay), `JSON.parse` **ném** ⇒ `getErrorHandler` ném ⇒
`sendInbox` đi vào nhánh exception ⇒ **tin nhắn fail mà không rõ lý do**.

Đây là loại lỗi **"thỉnh thoảng mới xảy ra, phải gỡ cài lại"** — đúng triệu chứng bạn gặp.

**Vá #41:** bọc try, hỏng thì xoá key + log `[UPLOAD_BLOCKED] cache hong - da xoa` và trả `false`.
Hành vi khi cache **tốt** giữ nguyên 100%.

### 1.2 `feedbackFromCache()` / `cachefeedbackId()` — parse không bảo vệ + cache **vĩnh viễn**
```js
U(this,"cachefeedbackId", async()=>{ const e=await q.getItem("postViewShare");
   let t = e ? JSON.parse(e) : {}; t[this.postId]=this.feedbackId; q.setItem("postViewShare", JSON.stringify(t)) });
U(this,"feedbackFromCache", async()=>{ const e=await q.getItem("postViewShare");
   return e && JSON.parse(e)[this.postId] || null });
```
Hai vấn đề:
1. `JSON.parse` **không try** ⇒ storage hỏng là ném.
2. `setItem` **không có chấm dứt**: mỗi post/video thêm 1 entry, **không bao giờ xoá**.
   Shop chạy vài tháng ⇒ object này phình ra, và mỗi lần ghi là **đọc + ghi cả object**
   (`JSON.stringify` toàn bộ). Đây là I/O tăng dần theo thời gian — cùng họ với #33.

**Vá #42:** (a) bọc try cho 2 hàm; (b) giữ tối đa **200 entry** (bỏ entry cũ nhất theo key).
Không đổi key, không đổi format ⇒ app Pancake không thấy gì khác.

### 1.3 Watchdog của `listen()` — vòng poll có thể **không bao giờ dừng**
```js
listen(e){ if(this.shouldStop||!this.ctx.loggedIn) return; …
  this.graphqlbatch(…).always((r,s)=>{ if(s!="success"){ t.currentlyRunning=setTimeout(t.listen.bind(t), Math.random()*200+50); return } … }) }
```
Khi listener bị **stop**, code chỉ đặt `shouldStop=true` + `clearTimeout(currentlyRunning)`.
Nếu `currentRunning` **chưa được gán** tại thời điểm stop (batch đang bay), thì khi batch trả về
nhánh `s!="success"` sẽ **đặt một timeout mới sau khi đã stop** ⇒ vòng poll **sống lại**,
mỗi ~50–250 ms, **mãi mãi** (vì `this.ctx.loggedIn` vẫn true).
Đây là nguồn **CPU + request ẩn** rất khó thấy trong log.

**Vá #43:** trong nhánh retry, kiểm tra lại `if(t.shouldStop) return;` trước khi đặt timeout mới.
Chỉ 1 điều kiện, không đổi hành vi bình thường.

---

## 2. Tối ưu nhỏ (an toàn)

### 2.1 `ctxFromHtml` là `async` nhưng **không bao giờ `return` giá trị**
Đã đếm: **14 chỗ** viết `await this.base.ctxFromHtml(...)` — `await` **vô nghĩa**
(hàm trả `undefined`). Không sai, nhưng gây hiểu nhầm là có kết quả.
Ngoài ra **5 chỗ gọi KHÔNG `await`** (fire-and-forget) — trong đó có 2 chỗ nguy hiểm tiềm ẩn:
* `... ctxFromHtml(c).then(()=>{this.base.persistBase(...)})` — OK vì có `.then`
* `e.base.ctxFromHtml(t); var a=t.match(/gfid=.../)` — **dùng `t` ngay sau khi gọi**, nhưng may là
  `t` là HTML đầu vào chứ không phải kết quả ⇒ **không phải bug**.

→ **Không nên sửa** (chỉ là code style). Ghi nhận để không ai "tối ưu" nhầm.

### 2.2 `Wa.set()` — ghi referer là **đọc + ghi toàn bộ object** mỗi lần
```js
Wa = { set: async(e,t)=>{ const a = await _n(); a[e]=t; await Ic(a); return t },
       get: async e => (await _n())[e] }
```
`_n()` đọc `fb_referer_config` (1 `chrome.storage.local.get`), `Ic()` ghi lại toàn bộ.
`Wa.set` được gọi ở **2 chỗ** (mỗi lần gửi tin/comment đổi referer) ⇒ 2 read + 2 write
cho mỗi lần. Object này cũng **không có giới hạn** (mỗi URL 1 entry, vĩnh viễn).

**Vá #44:** cache trong RAM `self.__refCache`, chỉ ghi storage khi thay đổi thật,
và giới hạn **300 entry**. Rủi ro thấp (referer chỉ dùng để set header).

### 2.3 19 `fetch()` trực tiếp **không có timeout**
Ngoài hàm `la()` (đã có `AbortController` 30 s), còn **19 chỗ `fetch` trần**: LINE, Zalo OA,
`upload_media_by_url`, `FileDownloader`, `Qi()` (ảnh), `Ze()` (đã tự có 10 s)…
Nếu 1 trong số này treo, **không có gì cắt nó**. Với luồng comment/inbox thì không ảnh hưởng
(đều đi qua `la`), nên **không nên vá** — chỉ riêng Zalo/LINE mới dính.

---

## 3. Kiểm tra lại những gì đã vá (không tìm thấy hồi quy)

| Mục | Kiểm tra lại | Kết quả |
|---|---|---|
| #13 | `__rsfRun` còn timeout? | OK — còn `RUN_STRING_TIMEOUT` 3 s |
| #19 | `ctxFromHtml` còn fallback offscreen? | OK |
| #28 | Hàng đợi 2 song song | OK (max=2 trong harness) |
| #33 | `log` gộp RAM | OK (50 dòng → 1 `setItem`) |
| #35 | `ks()` dừng sau 12 lần | OK (harness) |
| #40 | `Ca` giới hạn 50 | OK — và phát hiện `Ca` **đã tự `delete`** sau `finally`, nên giới hạn chỉ là lưới an toàn |
| #23/24 | content script | OK |

→ Sau 3 vòng, **không còn lỗi cấu trúc nào** trong đường gửi tin/comment ngoài 3 mục trên.

---

## 4. Tổng hợp vòng 3

| # | Việc | Loại | Rủi ro |
|---|---|---|---|
| **41** | `isUploadBlocked`: bọc try + xoá cache hỏng | **Lỗi thật** (fail im lặng khi gửi) | Rất thấp |
| **42** | `feedbackFromCache`/`cachefeedbackId`: try + giới hạn 200 entry | **Lỗi thật** + I/O phình dần | Thấp |
| **43** | Watchdog `listen()`: kiểm `shouldStop` trước khi hẹn giờ | **Lỗi thật** (poll sống lại sau stop) | Rất thấp |
| **44** | `Wa.set`: cache RAM + giới hạn 300 entry | Tối ưu I/O | Thấp |

Sau vòng này tôi cho rằng **đã hết chỗ vá có lợi**; các mục còn lại đều thuộc kiến trúc
(đổi profile, `Sec-CH-UA`, `fb_ui_version` không TTL) — sửa sẽ **rủi ro > lợi ích**.
