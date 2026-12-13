# Rà soát vòng 5 — 0.5.62

Vòng này đổi trục lần nữa. Bốn vòng trước quét **định danh** (biến/biến toàn cục).
Vòng 5 quét **cấu trúc**: cặp `new Promise(async …)`, Map/Object giữ ở phạm vi module,
key storage ghi-mà-không-đọc, key trùng trong object, `case` trùng trong switch,
method trùng tên giữa các class (so sánh bản nào có guard, bản nào không).

Kết quả: **6 phát hiện**, trong đó **1 chuỗi 3 lỗi cộng hưởng trên đúng đường khởi tạo
inbox** — đây là vòng đầu tiên tìm được lỗi có khả năng giải thích triệu chứng
"im lặng, không lỗi, không phản hồi" mà không cần tới log.

> Ranh giới: vòng này **không** đổi message type, **không** đổi doc_id, **không** đổi URL.
> #51 chạm đường khởi tạo inbox (không phải đường gửi tin đã ổn định) — đọc kỹ mục 1 trước khi cài.

---

## 1. Chuỗi 3 lỗi cộng hưởng trong `InboxNormal.init()` (#51)

Đây là hàm chạy **mỗi lần** extension cần một "base" cho một page: `le(pageId)` → `init()`.
Nó nằm trên đường khởi tạo inbox, và cũng là đường `sendInbox` đi qua khi retry.

```js
init(e,t=!1){
  return this.reset(), new Promise(async(a,r)=>{

    // ①  await NGOÀI try. Nếu reject ⇒ promise ngoài KHÔNG BAO GIỜ settle.
    const s = await this.base.restoreBase(this.base,e);

    if(!t && (s?.length)==3){ … a() }
    else{
      // ②  await NGOÀI try, và makeInboxViewUrl có case KHÔNG return (xem ③)
      let i = await ee.makeInboxViewUrl(e);
      …
      try{ … }catch{ r() }          // ← try chỉ bọc phần sau
    }
  })
}
```

### ① `new Promise(async …)` + `await` ngoài `try` ⇒ promise treo vĩnh viễn

Đây là **anti-pattern kinh điển**: executor của `Promise` là `async`, nên nếu nó ném
(reject) thì **không ai bắt** — `new Promise` chỉ bắt được lỗi ném **đồng bộ**, mà
executor `async` thì mọi lỗi đều thành rejection của một promise **khác** bị bỏ đi.
Promise mà `init()` trả về ở lại trạng thái **pending mãi mãi**.

`restoreBase()` là async và **có thể reject** ở những chỗ rất đời thường:
`Object.assign(new us, s.webSession)` khi `s.webSession` không phải object hợp lệ,
`JSON.parse` dị dạng, hoặc `chrome.storage` lỗi (storage full, extension context invalidated).

**Tôi đã chạy đúng cơ chế này bằng `node`** (không suy đoán):

```
--- BẢN GỐC ---
  [unhandledRejection] FB trả trang lỗi / 403 / mất mạng ← promise ngoài KHÔNG BAO GIỜ settle
kết quả: ### TREO VĨNH VIỄN ###
--- SAU KHI BỌC TRY ---
kết quả: REJECTED: FB trả trang lỗi / 403 / mất mạng
```

Hệ quả người dùng thấy: bấm gửi → **không có gì xảy ra, không lỗi, không timeout**.
Đúng mô tả "phải F5 / phải gỡ cài lại mới gửi được".

### ② `await` ngoài `try` lần 2 — cùng bệnh, và lần này trigger dễ hơn nhiều

`makeInboxViewUrl()` chứa:

```js
static async makeInboxViewUrl(e,t=!1){
  const a = await za.get(e);        // za.get() có thể trả false
  switch(a){ case 1: case 2: case 5: … case 3: … case 4: … case 6: … case 7: … }
  // ③  không có default, không có return ở cuối ⇒ trả undefined
}
```

Nếu `za.get(pageId)` trả `false` ⇒ **rơi khỏi `switch`** ⇒ hàm trả `undefined`.
Rồi `init()` gọi `makeInboxViewUrl` **ai cũng chờ được** (`await` không ném), nên
lỗi chuyển sang chỗ khác: `const o = await k(i)` với `i === undefined`.
`k` → `la` bọc `try` nên nuốt lỗi và trả `null`; nhưng dòng ngay sau
`await this.base.ctxFromHtml(o)` **ném `TypeError`** (đọc `.match` trên `null`) —
và đó là lỗi **đồng bộ trong executor async**, tức lại rơi vào ①.

Nói cách khác: **chỉ cần `za.get()` không xác định được phiên bản UI** là `init()`
treo vĩnh viễn. Đây là lý do ①② phải vá **cùng nhau** — vá ① mà để ③ thì lỗi chỉ
đổi từ "treo" thành "reject với thông báo vô nghĩa".

### ③ `makeInboxViewUrl` trả `undefined` khi `za.get()` không khớp case nào

Đã nêu ở ②. Vá: thêm `default` trả về URL inbox cổ điển (`www.facebook.com/<pageId>/inbox`),
đúng như các `case 1/2` đang làm. **Không đổi URL của bất kỳ case nào đang chạy tốt.**

### Vá #51 (3 phần)

| Mục | Sửa |
|---|---|
| 51a | `makeInboxViewUrl`: thêm `default` ⇒ **không bao giờ** trả `undefined` |
| 51b | `init()`: bọc **toàn bộ** thân executor trong `try{…}catch{ r() }` ⇒ promise luôn settle |
| 51c | `sendInbox()`: bọc phần `await` trước `try` hiện có (`buildSendParams`, `Wa.set`) ⇒ không treo khi build params lỗi |

51b/51c **không đổi luồng khi mọi thứ bình thường**: `try` chỉ bắt thêm lỗi, còn `a()`
và `r()` được gọi đúng như cũ.

---

## 2. `sendInbox()` có cùng bệnh, ngay trên đường gửi tin (#51c)

```js
return new Promise(async(b,v)=>{
  if(c==="facebook"&&!i) return this.getGlobalUserId(…).then(…);   // có catch
  const A = await this.buildSendParams(e);      // ← await NGOÀI try  ⚠️
  var D=new FormData; …
  this.refererUrl && await Wa.set(y,this.refererUrl);              // ← await NGOÀI try ⚠️
  …
  try{ … de(y,T,…) … }catch{…}                  // try chỉ bọc phần gửi
})
```

`buildSendParams()` là async và có `await this.findInternalMessage(...)` **bên trong**
(nhánh trả lời tin cụ thể). Nếu lời gọi đó reject, `sendInbox()` **treo im lặng** —
không `catch`, không message `SEND_INBOX_FAILURE`, app Pancake cứ chờ.

Đây chính là kiểu "gửi không đi, không báo gì" mà các vòng trước chỉ *suy đoán*.
Giờ đã chỉ được **đúng dòng**.

Vá: bọc hai `await` đó trong `try`, `catch` thì `v(lý do)` — app nhận FAILURE có lý do
thay vì im lặng. Không đổi request, không đổi thứ tự tham số.

---

## 3. Ba mục nhỏ

| # | Vấn đề | Đo được | Xử lý |
|---|---|---|---|
| 52 | `_n()` ghi biến `data` cục bộ nhưng **không khai báo** đã bị vá ở #45, nhưng tôi phát hiện thêm: khối `try/catch` **lồng trong** đó bắt cả `RangeError` của `JSON.parse` — hành vi đúng, giữ nguyên | — | **không sửa**, ghi lại để khỏi rà lại |
| 53 | `sa()` fallback `Object.keys(obj)` đã vá #50 | — | **không sửa** |
| 54 | Key storage `"country"` **chỉ được ghi, không nơi nào đọc** (`PRELOAD_DOC_IDS`) | 1 chỗ ghi, 0 chỗ đọc | **không sửa**: app Pancake đọc qua `chrome.storage` trực tiếp có thể không nằm trong bundle này ⇒ xoá là rủi ro vô ích |
| 55 | `this.cachedPosts` (Map) **không bao giờ bị xoá** — nhưng `updatePostCache` chỉ `set` cho bài **thực sự đổi**, còn `savePostCaches` đã ghi xuống IndexedDB | `cachedPosts` chỉ để dedupe trong 1 phiên SW | **không sửa**: mỗi lần SW restart Map mới; thêm LRU sẽ làm mất cache trong phiên dài (hại nhiều hơn lợi). Khác hẳn #42 (`postViewShare` ghi **xuống storage** và không bao giờ dọn — cái đó mới là rò) |

---

## 4. Đã quét và **không** có lỗi (ghi lại để khỏi rà lại)

| Phép quét | Kết quả trên bản gốc |
|---|---|
| Trường `this.X` đọc mà **không nơi nào gán** | 6 kết quả, **0 lỗi thật**: `this.Encryptor`/`this.Decryptor` (CryptoJS mode, hợp lệ), `this.add`/`this.clear` (xem mục 5), `this.he` (**đã vá #48a**), `this.req` (đọc có guard `this.req&&`) |
| Key trùng trong object literal | **0** |
| `case` trùng trong `switch` | **0** |
| Method trùng tên trong cùng class | **0** |
| Key storage ghi mà không đọc | 1 (`country`) — xem #54 |
| Key storage đọc mà không ghi | **0** |
| Key xoá mà không ai ghi/đọc | **0** |
| Map/Object phạm vi module không giới hạn | 5, **0 lỗi thật** (đều là cache trong 1 phiên, reset khi SW restart) |
| `new Promise(async …)` + `await` ngoài `try` | 18 chỗ; **2 chỗ thật sự có hại** (① InboxNormal.init, ② sendInbox) — 16 chỗ còn lại hoặc đã có `try` bọc toàn bộ, hoặc chỉ `getChannel`/`setResponseMode` của LINE (không nằm trên đường gửi) |

---

## 5. Ba chỗ tôi tự làm sai trong chính vòng này (ghi lại để không lặp)

1. **`this.add` / `this.clear`**: quét `this.X` thấy 2 field này không được gán ở đâu và
   **suýt** kết luận là lỗi. Đọc kỹ thì đó là field hợp lệ — báo cáo giữ lại để lần sau
   không mất thời gian.
2. **Anchor `#51a` ban đầu nhắm nhầm hàm**: `case 7:return …` xuất hiện **hai lần** trong
   bundle (`makeInboxViewUrl` và `makeUrl`), khác nhau chỉ ở `${e}` vs `${this.pageId}`.
   Bản vá đầu tiên rơi vào `makeUrl` (index 31 507) thay vì `makeInboxViewUrl` (126 502).
   Phát hiện nhờ test runtime (case 3 vẫn đúng nhưng `false` vẫn trả `undefined`).
   **Bài học: `count==1` không đủ khi 2 anchor khác nhau ở 1 ký tự — phải kiểm bằng test chạy thật.**
3. **Template string chứa ký tự xuống dòng**: bản vá đầu tiên đặt `\n` giữa `return` và
   giá trị, làm câu lệnh `return` trả `undefined` **mà `node --check` vẫn pass**. Đây là
   loại lỗi chỉ test runtime bắt được, không có lint nào thấy.

---

## 6. Tổng kết vòng 5

| Mục | Loại | Mức độ | Tắt được |
|---|---|---|---|
| **#51a** `makeInboxViewUrl` thiếu `default` | lỗi thật | trả `undefined` ⇒ TypeError ở dòng sau | `--skip 51` |
| **#51b** `init()` treo vĩnh viễn | lỗi thật | **im lặng hoàn toàn**, đúng triệu chứng "phải F5" | `--skip 51` |
| **#51c** `sendInbox()` treo khi build params lỗi | lỗi thật | gửi không đi, không báo lỗi | `--skip 51` |
| #52–55 | đã kiểm, **không sửa** | — | — |

Sau vòng 5: **55 mục** (54 background + 1 ctxFromHtml) + 3 content script.

> Số "#52–55" ở bảng trên là cách đánh số **cũ, tạm thời** của vòng 5 (chỉ để đánh dấu 4 chỗ
> đã xem mà chưa sửa). Vòng 6 sau đó dùng dải **#52–#60** cho 9 lỗi thật — xem
> `patches/RA-SOAT-VONG-6.md`. Hiện không còn mục nào mang số #52–55 theo nghĩa cũ.
