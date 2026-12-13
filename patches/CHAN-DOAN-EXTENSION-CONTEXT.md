# "Uncaught Error: Extension context invalidated" + đống lỗi đỏ ở trang Pancake

Bạn gửi vẫn nhanh, vẫn OK ⇒ **không phải extension hỏng**. Đây là **rác của content script
sau khi extension bị reload/cập nhật**, cộng thêm 3 lỗi thật trong log cũ
(`console-1796119063831.log`) mà tôi vừa vá.

---

## 1. "Extension context invalidated" là gì

Chrome nạp content script vào **tab Pancake**. Khi extension bị **reload / cập nhật / gỡ**,
context cũ của tab đó **chết ngay**, nhưng code cũ **vẫn đang chạy** trong tab. Mọi lời gọi
`chrome.*` từ context đã chết đều ném:

```
Uncaught Error: Extension context invalidated.
```

Trong `assets/contentscript.js-9v5GTH37.js` có **3 chỗ** sinh ra lỗi này:

| Chỗ | Code gốc | Vì sao thành "Uncaught" |
|---|---|---|
| keepAlive 10 s | `e=setInterval(()=>{try{E.postMessage({type:"WAKE_UP"})}catch{clearInterval(e)}},1e4)` | `catch` **rỗng** ⇒ dừng timer nhưng không biết là context đã chết; mỗi message của app sau đó lại thử `E.postMessage` |
| xử lý message app | `if(s&&E)try{E.postMessage(_.data)}catch(I){…,T()}` | khi port chết: `O(_.data)` rồi `T()` — `T()` gọi `chrome.runtime.connect()` **không bọc try** ⇒ **ném đồng bộ, thành Uncaught** |
| onDisconnect | `setTimeout(()=>{try{T()}catch{…}},1e3)` | port chết vì extension bị gỡ ⇒ **retry mỗi 1 s, mãi mãi**, mỗi lần 1 uncaught |

⇒ Bạn thấy **hàng chục dòng y hệt nhau**: đúng là vòng lặp đó. Đây **không phải lỗi gửi tin**,
nhưng nó ngốn CPU/main-thread ngay lúc bạn đang bấm gửi, và làm log rác không đọc được lỗi thật.

**Đo được (harness Node, mô phỏng extension bị gỡ rồi bấm gửi 5 lần):**

| | connects | uncaught |
|---|---|---|
| bản gốc | **2** (reconnect khi context đã chết) | **1** `Extension context invalidated` |
| bản vá | **1** | **0** |

Cách vá (#23a/23b/24): phát hiện `chrome.runtime.id` mất ⇒ **dừng hẳn, không reconnect**,
chỉ log 1 dòng `[pancake-ext] context invalidated - khong reconnect, F5 trang Pancake de nap lai`.
Message của app trong lúc đó chỉ vào queue (không ném lỗi).

> **Cách xử lý ngay mà không cần bản vá:** sau khi reload/bật extension, **F5 trang Pancake**
> (hoặc F5 các tab Pancake đang mở). Chỉ reload extension là không đủ — content script cũ vẫn nằm
> trong tab cho tới khi tab nạp lại.

---

## 2. `TypeError: Cannot read properties of null (reading 'error')`

Log thật:

```
at $a.loadPosts (background.js-EHsGnyIc.js:6:105640)
```

Trong `Tt.loadPosts()` (crawler comment/ads của IG + posts quảng cáo) có 1 chỗ **gõ sai tên biến**:

```js
if(a.error){…, his.currentlyRunning=setTimeout(this.loadPosts.bind(this),18e5); return}
```

`his` **không tồn tại** trong file (`let/const/var his` = 0 lần) ⇒ **ReferenceError** ngay khi
response GraphQL có `error`. Vòng crawl chết, và `loadPosts` là **1 trong 39 chỗ** dùng
`this.currentlyRunning` — chỉ chỗ này sai. Vá #20: `his` → `this`, đồng thời **chặn `a.data` null**
(`a.data.page ? … : a.data.node` trước đây ném chính cái TypeError bạn thấy).

---

## 3. `SyntaxError: Unexpected non-whitespace character after JSON at position 43366`

Log thật:

```
Request: Encounter error while fetching POST https://business.facebook.com/api/graphql/
SyntaxError: Unexpected non-whitespace character after JSON at position 43366 (line 2 column 1)
```

`makeParsable()` chỉ cắt tiền tố `for (;;);`, **không cắt rác sau object JSON**. Với response
GraphQL lớn (43 KB), Facebook đôi khi nối thêm dữ liệu ⇒ `JSON.parse` ném ⇒ **cả request bị coi là
fail** (mất luôn dữ liệu đúng phía trước).

Vá #22: parse bình thường trước; nếu ném thì **quét cân bằng ngoặc** (có xử lý chuỗi/escape) để lấy
đúng object JSON đầu tiên, log `[parseFbRes] da cat rac sau JSON tai …`. **Không bao giờ tệ hơn bản
gốc**: ca hỏng hoàn toàn vẫn ném y như cũ.

Kiểm chứng (harness Node, chạy cả `parseFbRes` gốc và vá):

| Input | Gốc | Vá |
|---|---|---|
| `{"a":1}` | OK | OK |
| `for (;;);{"a":1}` | OK | OK |
| `{"a":1}{"b":2}` | **THROW** | `{"a":1}` |
| `{"a":1}<!-- x -->` | **THROW** | `{"a":1}` |
| `{"a":"}not end{","b":[1,2]}` (ngoặc trong chuỗi) | OK | OK (không cắt sai) |
| `not json at all` | THROW | THROW (giữ nguyên) |
| `""` | THROW | THROW (giữ nguyên) |

---

## 4. Ba mục mới trong patch script

| # | Sửa gì | Tác động |
|---|---|---|
| **20** | `loadPosts`: `his` → `this`, chặn `a.data` null | Hết ReferenceError + hết TypeError ở `loadPosts`; vòng crawl comment/ads không chết |
| **22** | `parseFbRes`: cắt rác sau JSON | Response 43 KB không còn bị vứt oan |
| **23a/23b** | content script: cờ `context chết`, bọc `connect` trong try, `onDisconnect` không retry vô hạn | Hết hàng loạt `Extension context invalidated`, hết reconnect loop |
| **24** | content script: message lúc port chết → chỉ xếp hàng | Không sinh uncaught mỗi lần bấm gửi |

Tổng bản vá hiện tại: **31 mục code (background 28 + content script 3) + 1 mục `ctxFromHtml`** = **32**.
Đợt tối ưu #25–#34 (I/O log, retry, offscreen) ghi ở `patches/RA-SOAT-TOI-UU.md`.

---

## 5. Những gì **không** phải lỗi (đừng lo)

- **`Object`** in trần trong log — do `C.error` gọi với 1 object.
- **`FAIL TO GET BIRTHDAY INFO`**, **`CANNOT GET GLOBAL ID WITH PagesManagerInbox…`** — có fallback,
  tự chuyển query khác; chỉ là dấu vết, không chặn gửi.
- **`extension context invalidated` KHÔNG làm mất tin đã gửi** — lỗi nằm ở tab, app Pancake vẫn
  nhận kết quả qua port mới sau khi bạn F5.
- **Không phải do bản vá**: file trong repo là bản dump **gốc** của extension store; chính nó có
  3 lỗi trên. Bản vá chỉ sửa lại.

---

## 6. Cài + kiểm tra

```bash
python3 patches/patch-0.5.62.py      # build 0.5.62_0-fixed (24 mục)
bash patches/verify-patched.sh       # node --check + vm.Script + 22 dấu hiệu
```

Rồi: `chrome://extensions` → tắt bản store → **Load unpacked** `0.5.62_0-fixed` → **F5 mọi tab
Pancake** (bắt buộc, để content script mới được nạp).

Nếu vẫn thấy `Extension context invalidated`: đó là tab **chưa F5** — kiểm tra bằng cách xem có
dòng `[pancake-ext] context invalidated` không, nếu có thì content script **đã là bản vá** và đang
tự dừng đúng cách.
