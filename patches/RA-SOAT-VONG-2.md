# Rà soát vòng 2 — tìm được 4 lỗi thật + 3 điểm tối ưu mới

Đọc lại toàn bộ `0.5.62_0/assets/background.js-EHsGnyIc.js` sau khi đã vá 32 mục.
Tập trung vào **đường đi thật của 1 lần gửi tin/comment**, không phải đọc lướt.

---

## 1. LỖI THẬT (nên vá)

### 1.1 `ks()` — retry vô hạn bằng `setTimeout` lồng nhau ⇒ **timer rác vĩnh viễn**
```js
ks=async(n,e=0)=>{ let t=!0, a=await so();
  for(var r in a) if(a[r]==null){t=!1;break}
  t ? n?.port?.postMessage({type:"REPORT_EXTENSION_STATUS", …})
    : setTimeout(()=>{ks(n,e)}, e+5e3)      // ← e KHÔNG BAO GIỜ tăng
}
```
`e` mặc định `=0` và **không có ai truyền `e` khác**. Nếu `so()` trả về một giá trị `null`
(ví dụ thiếu token/cookie), thì:

* `setTimeout(…, 5000)` **mãi mãi**, mỗi 5 s một lần,
* mỗi lần lại **giữ tham chiếu `n` (port của tab) trong closure** ⇒ port cũ **không được GC**,
* mỗi lần lại `await so()` (đọc storage) ⇒ **I/O vô hạn**.

Đây là loại lỗi **không bao giờ tự dừng** và **không có log**. Trong SW của extension,
timer có thể bị Chrome kill, nhưng khi SW đang sống (đúng lúc bạn gửi tin) nó **vẫn chạy**.

**Vá #35:** giới hạn số lần thử (vd 12 lần ≈ 1 phút), sau đó log
`[STATUS] van thieu thong tin sau N lan thu - dung` và dừng.

### 1.2 `yc()` — `setInterval` gọi `chrome.runtime.getPlatformInfo` **không có `.catch`**
```js
async function yc(n){ const t=setInterval(chrome.runtime.getPlatformInfo, 25e3); … }
```
`getPlatformInfo` trả Promise. Khi extension bị reload/gỡ, promise **reject** và vì không có
`.catch` ⇒ **unhandled rejection** trong SW. Đây là **cùng bản chất** với lỗi
`Extension context invalidated` mà bạn thấy ở content script (đã vá #23/#24), nhưng ở SW
thì nó **không hiện lên Console của trang** — nó nằm ở Console của service worker.

**Vá #36:** `setInterval(()=>{ try{ chrome.runtime.getPlatformInfo().catch(()=>{}) }catch{} }, 25e3)`

### 1.3 `la()` (hàm fetch trung tâm) — **timeout bị bỏ qua, lỗi chỉ `console.log`**
```js
const {timeout:o, …} = t;  const f = o || 3e4;
try{ const _ = await yc(fetch(p,m)); d = await (c?c(_):_) }
catch(_){ console.log("Request: Encounter error while fetching", a, n, _) }
finally{ return clearTimeout(u), d }          // d = null
```
Ba vấn đề:
1. `requestTimeout` của `graphql()` (`timeout:l`) **chỉ được truyền vào `la` khi có** — nhưng
   `graphql` **không truyền** `{timeout:l}` xuống `la`; nó chỉ để trong object params rồi `delete`.
   ⇒ **`requestTimeout` là code chết**: 30 s luôn luôn, không thể chỉnh.
2. Khi timeout/abort, hàm **trả `null`** và mọi caller phải tự đoán. Không log mức `warn`, không
   đếm. `console.log` **không** hiện trong file log bạn gửi (log của bạn là `C.log`/`warning`).
3. `try/catch` **nuốt luôn** lỗi `AbortError` ⇒ không phân biệt "mạng hỏng" với "quá 30 s".

**Vá #37:** log `[REQ] timeout/abort sau Xms: <method> <url>`, và trả `null` như cũ (không đổi
control flow). Kèm ghi chú rằng `requestTimeout` **không có tác dụng**.

### 1.4 `switchProfile` không có khoá ⇒ **nhiều tin cùng lúc ⇒ nhiều lần đổi profile**
`ae.startCheck(pageId, task, …, !0)` được gọi ở **9 case** (`SEND_COMMENT`, `REPLY_INBOX_*`,
`GET_STICKERS`, `SEND_STICKER_COMMENT`, `LOAD_ECOMMERCE_PRODUCT`, `GET_PROFILE_INFO`,
`MAKE_MESSENGER_LINK`, `GET_IG_CONTACT_ID`…). Mỗi lần gọi tạo `new ae(pageId, …)` và
`init()` ⇒ `readMainPage()` ⇒ **GET `https://www.facebook.com/`**.

Không có `acquire/release` cho profile. Gửi 5 tin liên tiếp cho 5 page khác nhau
⇒ **5 lần tải HTML facebook.com song song** (mỗi trang ~1–2 MB).

**Vá #38 (an toàn):** khoá theo `pageId` cho **phần đọc trang** trong `ae`, giữ nguyên hành vi
switch. Nếu đang có 1 lần đọc cho page đó thì lần sau **dùng lại kết quả** trong 3 s.
Rủi ro thấp vì chỉ ảnh hưởng `readMainPage`, không ảnh hưởng kết quả switch.

> Đây là mục **duy nhất** trong vòng 2 chạm vào vùng "đổi profile" — nên tách riêng để bạn
> quyết định. Nếu không muốn, bỏ #38, 3 mục còn lại vẫn an toàn.

---

## 2. Tối ưu nhỏ (an toàn)

### 2.1 `no()` gọi `Fs()` — đã bỏ ở #16, nhưng **`q.setItem("requestCount",0)` vẫn còn**
Sau #34, `Z()` là no-op ⇒ `requestCount` **không còn được đọc ở đâu**. `no()` vẫn ghi nó
mỗi lần `onInstalled`/`onStartup`. Vô hại nhưng là I/O chết. → chung vá **#39**.

### 2.2 Cache `La` / `Fa` (InboxNormal) **không bao giờ bị dọn**
```js
let La={}; self.inboxNormals=La; self.resetInboxNormals=()=>{La={}};
```
`resetInboxNormals` **chỉ được định nghĩa, không ai gọi**. Mỗi page được dùng sẽ nằm lại
trong `La` mãi mãi, cùng `base` (chứa `ctx`, HTML đã parse). Với shop nhiều page + SW sống lâu
⇒ RAM tăng dần.

**Không nên vá** (dọn cache có thể làm chậm lần gửi sau). Ghi nhận.

### 2.3 `Ca` (cache ảnh) dùng `Map` không giới hạn
```js
const Ca=new Map; async function Qi(n){ if(Ca.has(n))return Ca.get(n); … }
```
Cache theo URL ảnh, **không có TTL, không có giới hạn kích thước**, giữ cả `ImageData`.
Mỗi ảnh comment/ảnh inbox được resize sẽ nằm lại trong RAM.

**Vá #40 (nhẹ):** giới hạn 50 entry, xoá entry cũ nhất (LRU) — chỉ 3 dòng, không đổi hành vi.

> ⚠️ **ĐÍNH CHÍNH (vòng 4).** Câu "rò RAM" ở trên là **sai**. Đọc lại đúng chỗ dùng:
> `Qi()` chỉ dùng `Ca` để **dedupe ảnh đang xử lý**, và có
> `finally{ Ca.delete(n) }` — entry bị xoá ngay khi xong. Vì vậy `Ca` chỉ giữ ảnh
> **đang bay**, không tích luỹ theo thời gian. #40 vì thế là **tối ưu thẩm mỹ**
> (chặn trần 50 entry khi bắn song song cực nhiều), **không phải sửa lỗi rò RAM**.
> Mục này vẫn vô hại và vẫn được giữ, chỉ hạ mức độ từ "sửa lỗi" xuống "phòng ngừa".

### 2.4 `REQUEST_COUNT`/`requestCount` không còn ý nghĩa
Sau #14 + #34. Có thể xoá hẳn khỏi `no()`. → chung **#39**.

---

## 3. Những gì **không** nên làm (đã kiểm tra, có lý do)

| Ứng viên | Lý do không làm |
|---|---|
| Dọn `La`/`Fa` định kỳ | làm chậm lần gửi sau (phải tải HTML lại) |
| Bỏ hẳn `Ze()` (check_origin rồi reload rule) | đây là **cơ chế tự phục hồi** khi rule Referer hỏng — bỏ sẽ hỏng nặng hơn |
| Đổi `Sec-Ch-Ua` hard-code | rủi ro cao, cần `navigator.userAgentData` (xem vòng 1, mục C1) |
| Sửa `readMainPage` để không đọc lại | đó chính là #38 — cần cân nhắc |
| Đổi `li=30` (ngưỡng gửi telemetry) | không ảnh hưởng, telemetry vô hại |
| Tăng `stopDelayMs=300` | có chủ ý (chống stop/start nhấp nháy) |

---

## 4. Tổng hợp vòng 2

| # | Việc | Loại | Rủi ro |
|---|---|---|---|
| **35** | `ks()` giới hạn 12 lần thử rồi dừng + log | **Lỗi thật** (timer rác vô hạn, giữ port cũ) | Rất thấp |
| **36** | `yc()` bọc `getPlatformInfo` trong catch | **Lỗi thật** (unhandled rejection trong SW) | Rất thấp |
| **37** | `la()` log khi timeout/abort | Lỗi ẩn (fail im lặng) | Rất thấp |
| **39** | Bỏ ghi `requestCount` trong `no()` | I/O chết | ~0 |
| **40** | `Ca` (cache ảnh) giới hạn 50 LRU | Rò RAM | Thấp |
| **38** | `readMainPage` dùng lại kết quả trong 3 s theo pageId | **Tối ưu lớn về lag** | **Trung bình** |

Đề xuất: làm **#35, #36, #37, #39, #40** ngay (đều là sửa lỗi/I-O, không đổi hành vi),
để **#38** riêng vì nó chạm vùng đổi profile.
