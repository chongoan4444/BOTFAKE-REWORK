# Tại sao "thỉnh thoảng không gửi được comment" lại phải **gỡ cài lại** extension?

Trả lời ngắn: vì bản gốc 0.5.62 giữ **trạng thái hỏng nằm trong `chrome.storage.local`** và trong
**bộ nhớ service worker**. Gỡ → cài lại xoá sạch cả hai, nên "hết bệnh" — nhưng bệnh quay lại
sau vài ngày. Dưới đây là **đúng 5 chỗ** gây ra chuyện đó, đọc từ source
(`0.5.62_0/assets/background.js-EHsGnyIc.js`), kèm mục vá tương ứng.

---

## 1. `runStringFunction()` treo vĩnh viễn → mọi việc gửi đứng im

```js
async runStringFunction(e,t){await Zi("offscreen.html"); … 
  chrome.runtime.sendMessage({target:"offscreen_tab",message:i})
        .catch(o=>{chrome.runtime.onMessage.removeListener(_listener),s(o)})
}
```

`_listener` **không tồn tại** ⇒ khi `sendMessage` lỗi (offscreen vừa bị đóng, SW vừa khởi động
lại, offscreen chưa tạo xong), nhánh `.catch` ném `ReferenceError` **bên trong chính nó** ⇒
promise **không bao giờ `resolve` cũng không `reject`**.

`ctxFromHtml()` gọi hàm này **7 lần** (MRequestConfig, SiteData, ServerNonce,
WebConnectionClassServerGuess, MercuryServerRequestsConfig, USIDMetadata, LSD).

⇒ Một lần offscreen "chớp" là `init()` / `getPostHtml()` treo ở `await`, và vì `Te.send()` không có
timeout, **comment đó không bao giờ có kết quả**, app hiện đỏ/treo. Không có cách nào tự hồi —
chỉ reload extension (≈ gỡ/cài) mới tạo lại SW + offscreen.

**Bản vá:** sửa chỗ dọn listener, thêm **timeout 3 s**, gộp lời gọi trùng (#13) + đọc context
tại chỗ, không qua offscreen nữa (#19). Sau vá: tối đa 3 s là có kết quả, và đường offscreen
gần như không còn dùng cho comment.

---

## 2. Cache `fb_ui_version` sai **vĩnh viễn** — gỡ cài lại là cách duy nhất "quên" nó

```js
mn="fb_ui_version"; persistData(e,t){ … a[e]=t, q.setItem(mn, JSON.stringify(a)) }   // KHÔNG có TTL
async get(e){ let a=(await this.retrieveFromStorage())[e]; return a ? Promise.resolve(a) : this.check(e)… }
```

`za.get(pageId)` quyết định **URL nào được dùng** để lấy HTML cho page đó
(`…/{pageId}/inbox`, `…/latest/inbox/all`, `…/latest/inbox/messenger`, …).
Một lần dò sai (Facebook trả trang lạ, 429, checkpoint) ⇒ giá trị sai được **lưu vĩnh viễn**, và
code sẽ `return a` ngay, **không bao giờ dò lại**.

⇒ Page kẹt ở "kiểu UI" sai ⇒ `init base` lấy HTML không có `DTSGInitialData`/`LSD`/`fb_dtsg` ⇒
thiếu doc_id ⇒ comment fail **mãi**, đúng kiểu "gỡ đi cài lại thì lại được".
Xoá extension = xoá `chrome.storage.local` = xoá `fb_ui_version` ⇒ dò lại ⇒ hết.

**Bản vá:** không xoá cứng giá trị (dễ hỏng thêm), nhưng mọi lỗi kiểu này giờ **có tên trong log**
(`POST_HTML_LOGIN_OR_CHECKPOINT`, `MISSING_DOC_ID`) ⇒ biết phải xoá đúng key nào (xem mục "3 nút bấm"
bên dưới) thay vì gỡ cả extension.

---

## 3. Cache `base_<pageId>` + `routing_app_config` (đánh dấu "failed" 24 h)

```js
restoreBase(e,t){ … (base.lastLoadHtmlAt) >= now-3600 ? [Object.assign(e,base),…] : (remove base_…) }

// routing app
static isRecentFailure(e){ … e.status==="failed" && Dl // Dl = 24*60*60*1000
```

- `base_<pageId>` chứa `ctx` (fb_dtsg, lsd, jazoest…) đã lưu; nếu nó "còn hạn 1 giờ" nhưng nội dung
  đã hỏng/không còn hợp lệ (token Facebook xoay), mọi request sau đó bị từ chối — mà **không tự
  refresh** vì vẫn được coi là còn hạn.
- `routing_app_config` lưu `status:"failed"` + `failedAt` và **coi là lỗi trong 24 giờ**:
  mọi luồng đổi profile/route app trong ngày đó bị **chặn ngay từ đầu**.

⇒ Cả hai đều là **trạng thái bẩn tồn tại qua các lần reload trang, không tự hết**. Gỡ/cài lại xoá
`chrome.storage.local` ⇒ sạch ⇒ chạy được ⇒ vài ngày sau lại bẩn.

---

## 4. Cache doc_id GraphQL: 5 giờ + `DEFAULT_DOC_IDS` chỉ có 1 entry

```js
yr="GraphQLDocId_docIdsMap", kl=3600*1e3*5;
self.DEFAULT_DOC_IDS=Object.assign({[Be]:"28057323083893741"}, …)  // Be = PrivateReply — KHÔNG có comment create
```

- Doc_id của `useCometUFICreateCommentMutation` cào từ bundle Facebook, **hết hạn sau 5 giờ**.
- Không có fallback cho comment create; `ajaxWithoutException` trả `""` khi FB trả **429/≥500**
  (không throw, không log) ⇒ lần đó **không tìm được doc_id**.
- Bản gốc còn `O.delete(Jt)` khi response lỗi **không phải** rate limit ⇒ xoá cache doc_id "oan",
  làm ca sau cũng thiếu doc.

⇒ Comment fail hàng loạt cho tới khi doc_id được cào lại thành công. Gỡ/cài lại xoá
`GraphQLDocId_docIdsMap` ⇒ cào lại từ đầu ⇒ "hết". **Bản vá** (#9/#10/#11) tải lại 1 lần + báo lỗi rõ.

---

## 5. Rule `declarativeNetRequest` (Referer) bị xoá chéo / trùng id

```js
// gốc: xoá rule theo HEADER (bất kể URL), và id = rules.length + 1
const i=r.find(o=>(o.action.requestHeaders||[]).some(c=>c.header===e&&c.operation==="set")); s=i?[i.id]:[];
… addRules:[{ id: (s.length===1 ? s[0] : r.length+1), … }]
```

Chạy song song 2 request ⇒ cùng `id = rules.length+1` ⇒ `updateDynamicRules` lỗi
"duplicate ID" (bị `catch` + `console.error`, **không ai thấy**), và rule Referer của URL khác bị
xoá. Referer sai ⇒ Facebook trả trang login/checkpoint hoặc từ chối ⇒ comment fail.

Rule rác **tích tụ dần** qua các ngày sử dụng. Gỡ/cài lại ⇒ Chrome xoá hết dynamic rule của
extension đó ⇒ "hết". **Bản vá** (#1/#2/#17): 1 rule/(header+URL), id = hash, không ghi rule rỗng,
không ghi lại toàn bộ rule mỗi lần bật/tắt.

---

## Vì sao "gỡ cài lại" lại hiệu quả (và tại sao nó chỉ là chữa triệu chứng)

Gỡ extension ⇒ Chrome xoá luôn:

| Thứ bị xoá | Hệ quả |
|---|---|
| Service worker (bộ nhớ) | Hết promise treo, hết `La`/`Ta`/`dr` cache trong RAM |
| `chrome.storage.local` | Mất `fb_ui_version`, `base_*`, `routing_app_config`, `GraphQLDocId_docIdsMap`, `post:feedback_id:*` |
| Dynamic rules (DNR) | Hết rule Referer rác/trùng |
| Offscreen document | Tạo lại sạch |

≈ 90% "bệnh" nằm trong 3 thứ đó ⇒ gỡ/cài = reset toàn bộ. Nhưng nó **không sửa code**, nên bệnh
quay lại ngay khi trạng thái bẩn được ghi lại.

---

## Làm gì để **không phải gỡ cài lại** nữa

### a) Với bản vá (đã có sẵn trong repo)
`0.5.62_0-fixed` đã cắt các đường sinh ra trạng thái bẩn ở trên:
mục 13 (treo), 1/2/17 (rule DNR), 5 (cache feedback_id có TTL), 9/10/11 (doc_id), 18/19 (IPC).
Vẫn còn `fb_ui_version` / `base_*` / `routing_app_config` là cache của bản gốc (xem mục tiếp).

### b) Ba nút bấm thay cho "gỡ cài lại" (làm đúng thứ tự)

1. **F5 trang Pancake** — nạp lại content script + port.
2. `chrome://extensions` → card extension → **↻ Reload** — tạo lại SW/offscreen, ≈ 2 giây.
3. Xoá **đúng key** đang bẩn (chỉ cần khi (1)+(2) không đủ):
   SW → **Inspect** → tab **Application → Storage → Extension storage**, xoá:

   | Key | Khi nào xoá |
   |---|---|
   | `fb_ui_version` | page bị "kẹt kiểu UI" (HTML lấy về không có `fb_dtsg`) |
   | `GraphQLDocId_docIdsMap` | log có `MISSING_DOC_ID` / `Missing doc_id` |
   | `base_<pageId>` | log có `restoreBase` rồi request sau đó bị từ chối |
   | `routing_app_config` | log có `ROUTING_APP_*` lặp lại / kẹt đổi profile |
   | `post:feedback_id:<postId>` | comment vào **1 post cụ thể** luôn fail |

   Rồi bấm **↻ Reload** extension. Không cần gỡ, không mất cấu hình Pancake.

### c) Đừng để bản Web Store ghi đè
Bản vá đã **bỏ `update_url`** trong `manifest.json`. Nếu bạn dùng bản gốc trên store thì Chrome tự
cập nhật — mỗi lần vậy là "gỡ cài lại" ngầm và trạng thái có thể lẫn giữa 2 bản.

---

## Cái gì **không** phải nguyên nhân (để khỏi mất công)

- **Không phải tài khoản Facebook bị hạn chế** — nếu vậy cả app Pancake cũng fail, và log sẽ có
  `errors[0].description` (nay bản vá đã hiện ra).
- **Không phải do thiếu quyền trong manifest** — bản 0.5.62 đã có `cookies`, `webRequest`,
  `declarativeNetRequestWithHostAccess`, `scripting`, `offscreen`… Gỡ/cài lại không xin thêm quyền
  nào mới ⇒ nếu nguyên nhân là quyền thì cài lại cũng không hết.
- **Không phải "extension hỏng file"** — `node --check` + `vm.Script` chạy OK trên chính file dump
  này; nếu file hỏng thì nó hỏng **luôn**, không kiểu "thỉnh thoảng".
- **Không phải do nhiều tab Pancake** (content script chỉ chạy `all_frames:false`, mỗi tab 1 port,
  và SW gắn listener theo port) — dù nhiều tab làm **nặng** hơn (mỗi tab 1 vòng keepAlive 10 s).
