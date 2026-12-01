# Extension Pancake `0.5.62`: lỗi KHÔNG PHẢN HỒI và chuyện "khách đã báo chặn"

Soát mã thật của extension `0.5.62` (bản MV3 đang cài) để trả lời hai câu:

1. **Vì sao `GET_GLOBAL_ID_FOR_CONV` có lúc KHÔNG trả lời gì** (log: `Ext chưa rõ 453 · Ext trả không có
   gid 0`) — tức mỗi chat phải chờ 10 s suông, và đó là 86 % thời gian của lô 19:15.
2. **Có sẵn cơ chế nào của hãng để "đã biết không gửi được thì đừng thử lại"** — đúng như bạn nói:
   khách đã chặn thì cố lại cũng vô ích, chỉ tốn thời gian.

Nguồn: thư mục `0.5.62_0/` **nằm trong `origin/main` của repo này**
(`git show origin/main:0.5.62_0/assets/background.js-EHsGnyIc.js`). Mọi trích dẫn dưới đây là nguyên
văn mã đã rút gọn khoảng trắng, không phải suy đoán.

> Lưu ý về tính đầy đủ của gói: `assets/pancext-DIYjn9YU.js` có `new SharedWorker(chrome.runtime.getURL("scripts/worker.js"))`
> nhưng gói **không kèm thư mục `scripts/`**. Phần chạy trong **service worker**
> (`assets/background.js-EHsGnyIc.js`, 412 772 byte) thì có đủ toàn bộ phần xử lý lệnh, nên kết luận
> dưới đây đứng trên phần đó. Riêng file `scripts/worker.js` (SharedWorker) thì KHÔNG có trong gói ⇒
> không kết luận gì về nó.

---

## 1. Bất đối xứng lớn nhất: khâu GỬI có hạn giờ, khâu DÒ global_id thì KHÔNG

**Lệnh gửi** được bọc trong bộ đếm thời gian `Wc` (hạn 30 s):

```js
const ao = 35e3, Wc = (n, e = ao - 5e3) => { /* ghi mốc now-35s…30s vào taskWithTimeoutTracker */ n(a) };
…
case "REPLY_INBOX_PHOTO": { await Z(), Wc(g => { const { pageId: I, convId: y, … } = r.data;
```

**Lệnh dò global_id** thì gọi thẳng, không có `Wc`, không có hạn giờ nào:

```js
case "GET_GLOBAL_ID_FOR_CONV": {
  const { taskId: _ } = r.data, g = new Ee(r.data),
        I = () => e.port.postMessage({ type: "GET_GLOBAL_ID_FOR_CONV_FAILURE", taskId: _ });
  g.init().then(y => { y ? e.port.postMessage({ type: "GET_GLOBAL_ID_FOR_CONV_SUCCESS", success: !0, globalId: y, taskId: _ }) : I(); })
          .catch(() => { I(); });
  break;
}
```

Đọc kỹ: extension **luôn** trả lời — nhưng chỉ khi `g.init()` **kết thúc**. Nếu `init()` chưa xong thì
`.then/.catch` chưa chạy ⇒ **không có gói nào được post** ⇒ phía trang (và script của ta) chỉ thấy
"quá hạn". Đây chính là `Ext chưa rõ`.

## 2. Vì sao `init()` lâu — `findThread()` quét 200 thread × 4 loại hội thoại

`Ee.init()` chờ `getGlobalIdFromInbox()`:

```js
class Ee { … init(){ return new Promise(async (e,t)=>{ try {
  let a={}; switch(this.convType){ case "INBOX": a = this.getGlobalIdFromInbox(); … }
  const { success: r, globalId: s, threadInfoToRecheck: i } = await a; …
```

`getGlobalIdFromInbox()` thử lần lượt 4 nguồn: `PagesManagerInboxAdminAssignerRootQuery` (`Jt`) →
`PagesManagerInboxQueryUtilCommItemHeaderMercuryQuery` (`Zt`) → `findThread()` → `getUserInboxByName()`.
Với hội thoại **bình thường nhưng mất mapping**, nó rơi vào `findThread()`:

```js
fl = 200, Cn = 20, Ta = {}, dr = new Map;
…
const u = await r.graphqlbatch({ batchName: "MessengerGraphQLThreadlistFetcher",
  graphqlQueries: [{ doc_id: O.get(rt, st), query_params: { limit: Cn, tags: f, before: s, … } }] });
…
case "main": f = ["INBOX"];      case "done": f = ["ARCHIVED"];
case "page_background": f = ["PAGE_BACKGROUND"]; case "spam": f = ["OTHER"];
…
const y = o < fl && x.length && x.length == Cn && !_,   // còn trang ⇒ phân trang tiếp
      b = c === "main" && !_, v = c === "done" && !_, A = c === "page_background" && !_,
      D = c === "spam" && !l && !_;
if (I) return I;
if (y) { const w = x[x.length-1]; return this.findThread({ …e, timeCursor: w.updated_time_precise, count: o + x.length }); }
else { if (b) return this.findThread({ …e, category: "done", … });   // → PAGE_BACKGROUND → OTHER
       …
       if (D) return this.findThread({ …e, category: "main", timeCursor: new Date().valueOf(), isLoadWithCursorNow: !0 }); }
```

Con số cụ thể:

| Hằng | Giá trị | Nghĩa |
|---|---|---|
| `Cn` | **20** | mỗi lượt `graphqlbatch` lấy 20 thread |
| `fl` | **200** | trần mỗi loại ⇒ tối đa 10 lượt/loại |
| loại | **4** | INBOX → ARCHIVED → PAGE_BACKGROUND → OTHER |
| `dr` | `new Map` | **chỉ nhớ thread TÌM THẤY** (`dr.set(...)`), không nhớ thread KHÔNG tìm thấy |

⇒ Với một hội thoại **không còn tồn tại** (khách chặn page / hội thoại bị xoá / thread do app khác
giữ), ext phải chạy hết **~40 lượt** `graphqlbatch` (4 loại × 10 trang), rồi còn một lượt `main` với
con trỏ mới, **rồi mới** trả `{success:!1}` → mới có `GET_GLOBAL_ID_FOR_CONV_FAILURE`. Thời gian thực
tế: **hàng chục giây**. Ta chỉ chờ `extWaitMs = 10 000 ms` ⇒ **không bao giờ kịp thấy câu trả lời**,
và vì adapter của app đã xoá chỗ chờ khi hết hạn, câu trả lời muộn bị **vứt bỏ** ⇒ công của ext thành
vô ích, và ca sau lại quét lại từ đầu (cache chỉ nhớ ca tìm thấy).

Đúng khớp số đo lô 19:15: `Ext chưa rõ 453` · `Ext trả không có gid 0` (không một ca nào nhận được
`FAILURE`) · `dò gid 1 028 ca · TB 20 036 ms`.

**Kết luận 1:** "lỗi phản hồi" ở đây **không phải ext bị treo vĩnh viễn** — nó trả lời, nhưng trả lời
**sau khi đã quét 4 loại hội thoại**, tức luôn muộn hơn hạn chờ của bất kỳ client nào (app cho 30 s,
ta cho 10 s). Với hội thoại đã chết thì đó là **công cố định, vô ích, lặp lại mỗi chat**.

## 3. Chính hãng coi `1545041` / `#551` / `#100` là KHÔNG ĐÁNG THỬ LẠI

Khâu gửi của ext tự phân loại lỗi FB:

```js
async getErrorHandler(e, t, a) {
  const r = [1357004, 1545012, 1545006, 3252001, 1390008];
  if (t?.error === 1545012 && a === 1) return "retryUsingSocket";
  if (!t) return "restartInbox";
  if (t?.payload?.error_payload === true && ["instagram_official","instagram"].includes(this.platform) && !t.error) return "retryUsingSocket";
  if (r.includes(t.error))
    return this.checkCanReuploadPhotos(t) || t.error === 1545006
      ? (await this.isUploadBlocked(e)) ? "reuploadPhotosByApi" : "reuploadPhotos"
      : (t.error === 3252001 || t.error === 1390008) ? "retryUsingSocket" : "restartInbox";
  return "cannotRetry";
}
```

Nghĩa là:

| Mã FB | Ext làm gì |
|---|---|
| `1357004`, `1545006` | thử lại bằng upload lại ảnh (hoặc API) |
| `1545012` (lần 1), `3252001`, `1390008` | `retryUsingSocket` ⇒ **báo về app** `{canRetryUsingSocket:!0, retryReason:"blocked_3252001", fbErrorCode:…}` |
| **mọi mã khác — gồm `1545041` (#551 khách không có mặt), `#10`, `#100`** | **`cannotRetry`** ⇒ trả `{errorDescription, fbErrorCode}` và **dừng** |

Tức: với "khách đã chặn / không có mặt", **extension của chính Pancake cũng không thử lại**. Việc script
ta còn dò gid 10 s + chờ ACK + bù cho nhóm này là **nhiều hơn** mức hãng làm.

## 4. Hãng cũng có "sổ đừng thử lại" — `uploadBlocked`, hạn **7 ngày**

```js
const wl = 6048e5;                       // 604 800 000 ms = 7 ngày
async isUploadBlocked(e){ let t = await q.getItem("uploadBlocked"); if (t) { t = JSON.parse(t); const a = t[e]; return (a && a.expiredAt) > Date.now(); } return !1 }
async setUploadBlocked(e, t){
  if (t.error == 3252001 || ["You’re Temporarily Blocked"].includes(t.errorSummary)) {
    let r = await q.getItem("uploadBlocked"); r ? r = JSON.parse(r) : r = {};
    r[e] = { expiredAt: Date.now() + wl };      // ← nhớ theo page, có hạn
    await q.setItem("uploadBlocked", JSON.stringify(r));
  }
}
```

Đây **đúng là mẫu** cho điều bạn nói: nhớ theo hội thoại/page, **có hạn**, và trước khi thử lại thì
kiểm sổ. Ext áp dụng cho lỗi upload (3252001) — ta áp dụng cho lỗi "không nhận được" (551/100/1545041),
hạn **24 h** (ngắn hơn nhiều, vì khách có thể nhắn lại).

## 5. Ngoài ra: transport có thể NUỐT lệnh (không phản hồi vì lệnh không tới nơi)

`assets/contentscript.js-9v5GTH37.js` (cầu nối trang ↔ service worker) có hàng đợi **và tự vứt task cũ**:

```js
const O = _ => { const S = { event: _, createdAt: Date.now() }; A.push(S) };
const C = () => { const _ = A.shift(); return _ ? (Date.now() - _.createdAt) / 1e3 >= 29
      ? (console.log("prun task", _.event.type, "after: ", (Date.now() - _.createdAt) / 1e3), null)   // ← VỨT
      : _.event : null };
…
if (s && E) { try { E.postMessage(_.data) } catch (I) { … T() } } else O(_.data), E || T();   // SW chưa sẵn sàng ⇒ xếp hàng
…
E.onMessage.addListener(_ => { if (_.type === "PANCAKE_SW_READY") { for (s = !0; A.length;) { const S = C(); S && E.postMessage(S) } return } … });
…setInterval(() => { try { E.postMessage({ type: "WAKE_UP" }) } catch { clearInterval(e) } }, 1e4)
```

Ba hệ quả:

1. Lệnh gửi khi service worker **chưa** `PANCAKE_SW_READY` bị **xếp hàng**, không báo lỗi.
2. Task nằm trong hàng đợi **≥ 29 s** bị **vứt im lặng** (`prun task … after: …`) ⇒ client chờ mãi.
3. Mỗi tab chỉ 1 port; `postMessage` lỗi thì phải `T()` nối lại port — trong lúc nối lại, lệnh vẫn xếp hàng.

⇒ Có những ca "không phản hồi" **không phải lỗi của lệnh** mà do hàng đợi của ext. Không client nào
phân biệt được hai nguyên nhân này từ phía trang ⇒ **càng phải có hạn chờ và cầu dao** (đã làm ở
`v1.93.13`: C1/C2), và càng phải **nhớ** ca đã chết để lượt sau khỏi chờ.

## 6. Đã áp dụng vào script (`v1.93.14-w200.125`)

| # | Việc | Vì sao (căn cứ ở trên) |
|---|---|---|
| **N1** | Sổ bền `ssb_dead_conv_v1` (localStorage): `convId → { at, why }`, TTL **24 h**, trần 20 000 mục, dọn mục cũ nhất | mục 4 — mẫu `uploadBlocked` của chính hãng |
| **N2** | Chỉ ghi sổ khi lý do **DỨT KHOÁT**: `1545041` / `(#551)` / `(#100)` / `uploadBlocked` / `CHẶN PAGE`. **Cố ý KHÔNG ghi `#10 ngoài 24 h`** | mục 3 — danh sách `cannotRetry` của ext; `#10` có thể mở lại khi khách nhắn |
| **N3** | `resolveGlobalId` đọc sổ **trước** mọi nhánh dò: có trong sổ ⇒ trả `null` ngay (0 ms), đánh `gidDiscoveryState='dead-known'` ⇒ đi làn **API bằng conversation_id** | mục 1–2 — ext sẽ quét ~40 trang rồi trả lời muộn, ta chờ 10 s là chờ suông |
| **N4** | Vẫn **gửi 1 lần** qua API và **chốt theo câu trả lời thật** của FB; sổ **không** tự chốt ✅/❌; `forceFind` (dò lại có chủ đích) được tôn trọng; in số ra dòng `🧭 Chẩn đoán globalId` | không đánh đổi độ đúng: sổ chỉ bỏ phần **chờ** |

## 7. Cố ý KHÔNG làm

1. **Không bỏ hẳn việc gửi** cho ca trong sổ: vẫn thử API 1 lần (rẻ, ~0,5 s) để nếu khách quay lại
   thì vẫn gửi được. Sổ chỉ cắt phần chờ.
2. **Không ghi sổ từ `#10` (ngoài 24 h)**: cửa sổ 24 h mở lại ngay khi khách nhắn ⇒ ghi sổ là bỏ oan.
3. **Không hạ `extWaitMs` xuống dưới 10 s** cho nhóm chưa biết: ext trả lời đúng trong ~1–6 s với hội
   thoại còn sống (61 ca `Ext` của lô trước) ⇒ hạ nữa là mất gid thật.
4. **Không đóng vĩnh viễn** đường dò Ext: đã dùng cơ chế **tạm đóng có hạn** (C1, 30→180 s) + mở lại
   ngay khi ext trả lời.
5. **Không sửa** `manifest.json`/gói ext: ta chỉ đọc.

## 8. Nghiệm thu

```bash
node fixed-1.93.12/test-verify.mjs    # kỳ vọng: 464 kịch bản (thêm nhóm N1–N4)
```

Đọc ở lô sau, dòng `🧭 Chẩn đoán globalId …`:

| Số | Kỳ vọng |
|---|---|
| `đã biết FB không nhận: sổ bền N mục` | lượt đầu của ngày: nhỏ; các lượt sau: tăng dần tới cỡ nhóm `#551` của bạn |
| `bỏ dò M ca` | > 0 ngay từ lượt thứ 2 trở đi — **mỗi ca bỏ được 10 s chờ** |
| `ghi mới K ca` | xấp xỉ số ca `#551`/`#100`/`1545041` của lượt đó |

Muốn **xoá sổ** (ví dụ vừa gỡ chặn cho khách): mở console trên tab Pancake và chạy
`localStorage.removeItem('ssb_dead_conv_v1')`, rồi F5. Sổ cũng tự hết hạn sau 24 h.
