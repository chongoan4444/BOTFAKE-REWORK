# CẢNH BÁO: hai mục vá của tôi đã làm HỎNG đường gửi tin

Ngày: 2026-12-12 · Người báo: chủ repo ("mấy bản vừa rồi đều bị lỗi gửi không được",
kèm lỗi Facebook **#10 — "Không gửi được tin nhắn do một ứng dụng khác hiện đang kiểm soát
thread này"**).

Tôi đã làm hỏng. Ghi lại đầy đủ để không ai lặp lại.

---

## 1. Nguyên nhân thứ nhất — #49a, tôi "sửa" một dòng chết thành dòng sống

Bản gốc, class `Oc` (listener inbox):

```js
listen(e){ if(this.shouldStop || !this.ctx.loggedIn) return; ... }
```

`ctx.loggedIn` **không được gán ở bất kỳ đâu** (đúng 1 lần xuất hiện trong toàn bộ bundle)
⇒ `!undefined === true` ⇒ **`listen()` return ngay dòng đầu, mãi mãi**. Đây là code chết.

Vòng 4 tôi đổi thành `ctx.userID` với ý "làm điều kiện dừng có thật". Nhưng:

* trong `Oc`, `ctx.userID` **chỉ** được gán khi html `/inbox/` có `"USER_ID"`;
* khi nó có ⇒ **`listen()` SỐNG**, tự gọi `api/graphqlbatch/` liên tục (200 ms → 3 phút),
  và `startInstance` tạo `Oc` **mới** mỗi lần `start()` bị gọi lại ⇒ nhiều listener chạy song song;
* những request đó dùng `this.ctx.userID`/`dtsg` **của riêng nó**, không phải base đã persist
  ⇒ tranh phiên với chính đường gửi tin và với app Pancake.

Đó chính là hình dạng của lỗi **#10**: Facebook thấy một "ứng dụng/phiên khác" đang giữ thread.

**Chứng minh (`node`):**

```
html có USER_ID=true  | GỐC  (#49a: ctx.loggedIn) => DỪNG NGAY
html có USER_ID=true  | VÁ   (#49a: ctx.userID)  => chạy
html có USER_ID=false | GỐC  (#49a: ctx.loggedIn) => DỪNG NGAY
html có USER_ID=false | VÁ   (#49a: ctx.userID)  => DỪNG NGAY
=> Bản gốc: listen() KHÔNG BAO GIỜ chạy (nên không bao giờ lỗi).
```

**Đã sửa:** #49a **mặc định TẮT**. Bật lại bằng `--listen-fix` (chỉ khi bạn tự đối chứng được).

---

## 2. Nguyên nhân thứ hai — #52…#60 (vòng 6), tôi thêm `await` vào đường gửi

Vòng 6 tôi thêm `await` trước `ctxFromHtml(...)` ở `Bm.send`, `Gl.send`, `load_html`…
ý là "chờ ngữ cảnh nạp xong rồi mới gửi". Nhưng `ctxFromHtml` **có thể không bao giờ settle**:
nó `await K(t)` (runStringFunction → offscreen) ở những chỗ **không có `try`**.

Trong khi đó bản gốc **không chờ** ⇒ nếu `ctxFromHtml` chậm/treo/reject thì request gửi
**vẫn đi** với ngữ cảnh sẵn có.

**Chứng minh (`patches/tests/…`, dựng lại bằng Node):**

```
ctxFromHtml=ok     | không await (gốc)  => SENT
ctxFromHtml=ok     | await (bản vá #55) => SENT
ctxFromHtml=reject | không await (gốc)  => SENT        ← gốc vẫn gửi
ctxFromHtml=reject | await (bản vá #55) => FAIL: runStringFunction timeout 3s
ctxFromHtml=hang   | không await (gốc)  => SENT        ← gốc vẫn gửi
ctxFromHtml=hang   | await (bản vá #55) => *** TREO ***  ← app không nhận SUCCESS/FAILURE nào
```

**Đã sửa:** #52–#60 **mặc định TẮT**. Bật lại bằng `--risky`.

---

## 3. Những gì VẪN BẬT và KHÔNG đụng đường gửi

Đã kiểm từng method, **giống bản gốc từng byte**:

| Method | Trạng thái |
|---|---|
| `Bm.send()` — gửi tin thường | **giống bản gốc** |
| `InboxNormal.sendInbox()` — chỉ khác phần bọc `try` của #51c (chỉ chạy khi build params lỗi) | an toàn |
| `Gl.send()` — gửi sticker comment | **giống bản gốc** (#53/#54 tắt) |
| `InboxNormal.doUpload()` — gửi ảnh | chỉ khác **một** chỗ: `#61b` xoá dấu "upload bị chặn" khi upload thành công |
| `listen()` (inbox listener) | **giống bản gốc** (`ctx.loggedIn`, tức vẫn chết im lặng) |

`#61b` là mục duy nhất còn lại đụng đường gửi ảnh. Nó **chỉ** gọi `clearUploadBlocked()`
sau khi response upload đã có `payload.metadata[0]` (tức upload thành công), và hàm đó
tự bọc `try` nên không thể làm hỏng luồng. Nếu vẫn nghi, chạy `--skip 61` để loại nốt.

---

## 4. Cách dựng bản an toàn nhất (khuyến nghị)

```bash
# bản mặc định: KHÔNG có #49a, KHÔNG có #52-#60
python3 patches/patch-0.5.62.py
# => Vá được 59+1/70 mục, bỏ qua 10

bash patches/verify-patched.sh      # in rõ: đường gửi TẮT (mặc định, an toàn)
node patches/tests/run-all.js 0.5.62_0-fixed   # TẤT CẢ OK
```

Nếu vẫn gặp lỗi gửi, tối giản tiếp — chỉ giữ phần chống lag và chống báo sai trạng thái:

```bash
python3 patches/patch-0.5.62.py --skip 44,48,49,50,51,61
```

Còn nếu muốn **đúng như bản bạn đang chạy được** (commit `31eb9e5`), thì dùng thẳng thư mục
`0.5.62_0` gốc — bản vá này không có gì bắt buộc phải dùng.

---

## 5. Bài học tôi phải nhớ

1. **"Code chết" không đồng nghĩa "code sai".** Sửa một nhánh chưa bao giờ chạy là **thêm
   một nhánh mới vào hệ thống đang chạy được** — rủi ro cao hơn nhiều so với nó trông.
2. **`await` không phải lúc nào cũng là sửa lỗi.** Chờ một promise có thể treo là biến
   "gửi được nhưng ngữ cảnh cũ" thành "không gửi được gì cả" — tệ hơn hẳn.
3. **Phải có cờ tắt cho mọi mục đụng đường gửi.** Trước đây tôi chỉ có `--skip` thủ công.
4. **Harness xanh không chứng minh gì trên Chrome thật.** Cả #49a lẫn #52-#60 đều PASS
   harness cũ, vì harness chỉ kiểm "đã sửa đúng như tôi định", không kiểm "hệ thống còn gửi được".
