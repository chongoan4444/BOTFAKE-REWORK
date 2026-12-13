# Rà soát vòng 4 — 0.5.62

Vòng này không đọc log, không đọc lại 3 file báo cáo cũ. Cách làm khác hẳn 3 vòng trước:
**parse toàn bộ bundle bằng AST** (acorn + eslint-scope) rồi hỏi *"biến nào đang được
đọc/ghi mà không hề được khai báo?"* — đây là lớp lỗi mà `grep` và đọc bằng mắt bỏ sót
gần như 100%, vì mã nguồn đã bị minify thành 19 dòng, mỗi dòng 20–90 KB.

Chạy trên **bản gốc** (`0.5.62_0`), kết quả: **8 định danh không khai báo mà bundle
thật sự dùng**, trong đó 4 cái là lỗi thật (ném `ReferenceError` khi chạy), 2 cái là
nhánh chết, 2 cái là rác vô hại.

> Ranh giới: vòng này **không** đụng đường inbox/message khi gửi bình thường, **không**
> đổi message type, **không** đổi doc_id. Hai mục #46/#47 có nằm trên đường inbox —
> đọc kỹ phần "vì sao vẫn an toàn" trước khi cài.

---

## 1. Bốn lỗi thật (ReferenceError khi chạy)

### 1.1 `#45` — `_n()`: cache referer **không bao giờ đọc được**, ghi thì ghi đè

```js
const Xi="fb_referer_config",
_n=async()=>{try{const n=await q.getItem(Xi);
  return n?(data=JSON.parse(n),data||{}):{}}catch{return{}}},
Ic=async n=>{try{await q.setItem(Xi,JSON.stringify(n))}catch{}},
Wa=function(){return{set:async(e,t)=>{const a=await _n();return a[e]=t,await Ic(a),t},
                    get:async e=>(await _n())[e]}}();
```

`data` **không tồn tại ở đâu trong bundle** (đã kiểm bằng AST: chỉ có đúng một chỗ
"ghi" vào `data`, chính là dòng này). File là **ES module** (manifest:
`"type":"module"`, `service-worker-loader.js` chỉ có `import …`), tức **strict mode**.
Trong strict mode, gán vào biến chưa khai báo ⇒ `ReferenceError` **ngay lập tức**,
không tạo biến global.

Hệ quả thực tế, mỗi lần gửi bình luận / mở hội thoại:

| Bước | Chuyện gì xảy ra |
|---|---|
| `Wa.set(url, referer)` | `_n()` ném ⇒ `catch` của `_n` trả `{}` ⇒ `a[url]=t` rồi `Ic(a)` **ghi đè toàn bộ** `fb_referer_config` bằng đúng 1 entry |
| `Wa.get(url)` | `_n()` ném ⇒ luôn trả `{}` ⇒ `get` **luôn `undefined`** |
| `Ec()` (đặt referer cho `declarativeNetRequest`) | nhận `undefined`, rơi về `e` (referer mặc định của caller) hoặc bỏ qua |

Nghĩa là: **cache referer trong storage là vô dụng** (luôn rỗng khi đọc) **và**
mỗi lần ghi là **xoá sạch** các entry của URL khác. Đây đúng là triệu chứng "thỉnh
thoảng request bị 403/… rồi lần sau lại được" mà không ai giải thích được.

Tôi đã kiểm bằng `node` thật, không suy đoán:

```
$ node t4/a.mjs          # store đã có fb_referer_config
đọc sau khi có key: {}   # phải là {"https://a/":"ref"}
```

**Vá #45:** khai báo biến cục bộ đúng nghĩa.

```js
return n?(()=>{const data=JSON.parse(n);return data||{}})():{}
```

Không đổi key, không đổi format, không đổi giá trị trả về khi dữ liệu tốt.
Đây là **sửa lỗi**, không phải tối ưu: sau bản vá, `Wa.get` mới thật sự trả referer
đã lưu. Nếu shop đang chạy ổn thì hành vi gần như không đổi (vì trước đó `get` luôn
`undefined` ⇒ luôn dùng referer mặc định; giờ dùng referer đã lưu — cùng một URL,
chỉ khác ở chỗ có `Referer` đúng hơn). Nếu muốn giữ nguyên 100% hành vi cũ thì
**đừng cài #45** (`--no-45`).

### 1.2 `#46` — `ec()`: nhánh `catch` gọi `logger.ferror` (không tồn tại)

```js
function ec(n,e){try{ … return t}
  catch(t){return logger.ferror("Encounter error while findAllBlockActions",t),[]}}
```

`logger` **không tồn tại** trong bundle; logger thật là `C` (`self.Logger=C`, class `xc`
có `error(e,t)`). Vì vậy nhánh `catch` này **ném thêm một `ReferenceError`** — đúng
kiểu "lỗi trong lúc xử lý lỗi", và mất luôn giá trị `[]` mà hàm định trả.

`ec` là hàm đệ quy dùng ở `extractThreadMapingStore2` (thread-mapping của
`business.facebook.com` inbox) và ở `findAllBlockActions`. Nó chỉ ném khi
dữ liệu vào không phải mảng/không có `.length`, hoặc khi `JSON.parse` bên trong hỏng.
Hiếm, nhưng khi xảy ra thì **mất luôn cả lượt xử lý** chứ không phải chỉ mất log.

**Vá #46:** `logger.ferror(...)` → `C.error(...)`. Chỉ đổi tên, không đổi luồng.

### 1.3 `#47` — `getFacebookThreads()`: `Project.reject()`

```js
try{return a[0].data.viewer.message_threads.nodes}
catch(r){return C.error("MALFORMED LOAD THREADS RESPONSE",r),Project.reject()}
```

`Project` **không tồn tại**. Đây là di chứng của một lần đổi tên class (bản gốc chắc
từng tên `Project`), sót lại đúng 1 chỗ. Khi response GraphQL hỏng, thay vì trả một
promise rejected (để `BATCH_GET_GLOBAL_ID_FAILURE` bắn về app), nó ném
`ReferenceError` **ra ngoài** `getFacebookThreads` ⇒ `.init()` reject bằng
`ReferenceError` ⇒ app chỉ thấy `FAIL TO BATCH GET GLOBAL ID. REASON: Project is not defined`,
không biết là do response hỏng. Đúng như triệu chứng "quét global id thất bại, không rõ lý do".

**Vá #47:** `Project.reject()` → `Promise.reject(...)` kèm lý do thật. Vẫn reject như
ý định ban đầu, chỉ khác là lý do đọc được.

### 1.4 `#48` — `Ml.get()` (LOAD_ECOMMERCE_PRODUCT): 3 lỗi cùng lúc, hỏng 100%

```js
class Ml{constructor(e,t,a,r,s){this.pageId=t,this.worker=e,this.convId=a,
                                this.accessToken=r,this.taskId=s}
  async get(){ … const l=o.exec(i),d=c.exec(i),
      f=l[1]?this.he.decode(l[1]):!1,        // (a) this.he KHÔNG tồn tại
      h=d[1]?this.he.decode(d[1]):!1;        // (b) l[1] khi l===null ⇒ TypeError
    if(f&&h){ …
      let p=m[1];                            // (c) m có thể null ⇒ TypeError
      …
      _={product_id:productId,…};            // (d) productId KHÔNG tồn tại
```

Bốn chỗ sai trong **một** hàm, và hàm này là toàn bộ thân của `get()`:

* `this.he` — class `Ml` không có field `he`, không class nào gán `this.he=`. Nếu
  `og:title` khớp, `this.he.decode` ném `TypeError` ngay.
* `l[1]` / `d[1]` khi `o.exec(i)` trả `null` ⇒ `TypeError`.
* `m[1]` khi không có `CommerceProductItemImageBrowser.react` ⇒ `TypeError`.
* `productId` không tồn tại ⇒ nếu tới được dòng cuối thì `ReferenceError`.

Nghĩa là **"Lấy sản phẩm từ bài viết" (LOAD_ECOMMERCE_PRODUCT) không thể chạy đúng
trong bất kỳ trường hợp nào** — dù trang FB có đủ meta đến đâu. Shop bấm nút này chỉ
thấy im lặng hoặc lỗi trong service worker.

**Vá #48:** giữ nguyên toàn bộ hình dạng call (cùng URL, cùng body field), chỉ:
bọc `exec` bằng kiểm `null`, thay `this.he.decode` bằng `decodeURIComponent` (đây là
việc mà `this.he` định làm: decode HTML entity/URL của `og:title`), `productId` →
`this.convId` (field duy nhất trong class mang đúng ý "sản phẩm của hội thoại này";
`convId` đã có sẵn từ message `LOAD_ECOMMERCE_PRODUCT`), và bọc cả `get()` trong
`try` để lỗi trang FB không làm chết callback.

> ⚠️ Đây là mục **duy nhất** phải *đoán* ngữ nghĩa (không có log/HAR nào chứa
> `LOAD_ECOMMERCE_PRODUCT` để đối chiếu). Tôi đã để nó **tách riêng** và **tắt được**
> bằng `--no-48`. Nếu shop không dùng nút "lấy sản phẩm" thì cứ tắt.

---

## 2. Hai nhánh chết (không phải lỗi đang chạy, nhưng là bom hẹn giờ)

### 2.1 `#49` — `listen()` / `load_list_messages()`: `.always()` không tồn tại

```js
listen(e){ if(this.shouldStop||!this.ctx.loggedIn) return; …
  this.graphqlbatch(Dc,Tc,a).always((r,s)=>{ … }) }
```

`graphqlbatch` trả `Ce(...)` = `async` ⇒ **Promise thật**. Trên bundle không có
chỗ nào định nghĩa `.always` (đã grep toàn bộ `0.5.62_0/`, kể cả `offscreen`,
`pancext`, `sandbox.html`; không có bluebird, không có `Promise.prototype.always`).
Promise thật không có `.always` ⇒ **`TypeError: ....always is not a function`**.

Nghĩa là chức năng **"Nghe tin nhắn mới" (LISTEN_INBOX)** hiện **không chạy được chút nào**:
`startup()` chạy xong, tới `listen()` là ném, và **không có `catch` nào bao** ⇒
instance nằm lại trong `va.instances[pageId]` ở trạng thái chết, mọi lần bấm "nghe"
tiếp theo đều `return` vì `instances[t]` đã tồn tại ⇒ phải F5 mới thử lại được.

Cũng vì thế, chính `this.ctx.loggedIn` (chỗ #43 dựa vào) **chưa bao giờ được set** —
nó là `undefined` ở mọi lúc. Tôi đã kiểm: `loggedIn` xuất hiện **đúng 1 lần** trong
toàn bộ extension, chính là biểu thức điều kiện này. Nói cách khác:
`!this.ctx.loggedIn` **luôn đúng** ⇒ `listen()` **luôn `return` ngay dòng đầu**.

Vậy là **hai** lớp chặn, không phải một.

**Vá #49 (2 phần, đều nhỏ):**

1. `loggedIn` → `userID` (field thật, được `startup()`/`ctxFromHtml()` gán). Nếu
   không lấy được `userID` thì `listen()` vẫn dừng như ý định ban đầu.
2. `.always(cb)` → `.then(ok)` + `.catch(→ cb(null,"error"))` + thêm một
   `try{cb(...)}catch` để callback ném không thành unhandled rejection.

Không đổi doc_id, không đổi `query_params`, không đổi việc gọi `trigger_to_pancake`.
Sau khi vá, LISTEN_INBOX **có thể chạy lại** — đây là thay đổi hành vi *theo hướng
tích cực* nhưng vẫn là thay đổi hành vi, nên **tắt được bằng `--no-49`**. Tôi khuyến
nghị cài (chức năng nghe tin nhắn hiện đang chết hẳn), nhưng nếu shop không dùng
tính năng "nghe" của extension (vì Pancake app tự lo phần đó) thì tắt cho chắc.

### 2.2 `#50` — `sa()`: fallback `Object.keys(obj)` chết

```js
sa=n=>Object.entries?Object.entries(n):Object.keys(obj).map(e=>[e,n[e]])
```

`obj` không tồn tại. Nhưng `Object.entries` **có** từ Chrome 54, extension này chạy MV3
(Chrome ≥ 88) ⇒ nhánh fallback **không bao giờ được chạy**. Không sửa hành vi gì;
chỉ đổi `obj` → `n` để nếu có ai đó chạy trên môi trường lạ thì không nổ.
**Đây là mục duy nhất trong vòng 4 thuần phòng ngừa, không có triệu chứng nào.**

---

## 3. Đã kiểm và **không** phải lỗi (ghi lại để khỏi rà lại lần sau)

| Nghi vấn | Kết luận |
|---|---|
| `extractObjectFromString` / `convertStringToObject` đọc trần | **Đúng, nhưng không phải lỗi**: `self.extractObjectFromString=G` được gán ở offset 19 688, `self.convertStringToObject=K` ở 18 574 — cả hai **trước** chỗ dùng (278 053). Trong module, `self.x=` tạo thuộc tính global thật, đọc trần sau đó là hợp lệ. |
| `GraphQL` đọc trần trong `createPageContext` | **Không phải lỗi**: một lần dùng duy nhất, ở offset 379 244, còn `self.GraphQL=J` ở 38 129 — đứng trước. |
| `this.Env.compat_iframe_token` trong `getCompatIframeSource` (ứng viên #45 của vòng 3) | **Không phải lỗi**: cả 2 chỗ gọi đều đã có guard `this.base.Env&&this.base.Env.compat_iframe_token` **trước khi** gọi hàm này. Chỉ vào được hàm khi `Env` khác null. Rút lại ứng viên. |
| `his.currentlyRunning` trong `loadPosts` của `Tt` (IG comment) | Đã vá ở **#20** từ vòng 1. Bản gốc có 1 chỗ, bản vá còn 0. |
| `chrome.storage` ghi không `await`/không `catch` (8 chỗ) | Vô hại: `chrome.storage.local.set` trả promise không bao giờ reject trong thực tế (quota `unlimitedStorage`), và không chỗ nào đọc kết quả. Không sửa. |
| `setInterval` không `catch` | Chỉ còn 1 (`yc()`), đã vá ở **#36**. |
| `this.postsCacheDb` có thể `null` | Không: cả 2 đường (`start()` và `replyComment`) đều gọi `init()` trước. |
| `Ks.scheduleCrawl` sau `stop()` | **Không phải lỗi**: `start()` mở đầu bằng `if(!this.currentlyRunning)` và `scheduleCrawl()` set `currentlyRunning` trước, nên không có vòng lặp thứ 2. |
| `Lm.acquire` giữ lock vĩnh viễn nếu không `release` | 2 chỗ dùng đều có `.finally(()=>wa.release(g))`. |

---

## 4. Tổng kết

| Mục | Loại | Mức độ | Tắt được |
|---|---|---|---|
| #45 `_n()` / `data` | lỗi thật | referer cache vô dụng + ghi đè mất entry | `--no-45` |
| #46 `ec()` / `logger` | lỗi thật | ném trong `catch`, mất lượt xử lý | không (vô hại) |
| #47 `getFacebookThreads` / `Project` | lỗi thật | mất lý do lỗi thật khi GraphQL hỏng | không (vô hại) |
| #48 `Ml.get()` | lỗi thật | nút "lấy sản phẩm" hỏng 100% | `--no-48` |
| #49 `.always` + `loggedIn` | nhánh chết | LISTEN_INBOX không chạy | `--no-49` |
| #50 `sa()` / `obj` | phòng ngừa | fallback chết (không bao giờ chạy) | không |

Sau vòng 4: **50 mục** (49 background + 1 ctxFromHtml) + 3 content script.
