# Vá trong khuôn khổ — Pancake Extension 0.5.62

Bản `0.5.62_0` là **extension chính thức của Pancake (pancake.vn)**, nên ở đây chỉ vá
**những điểm nhỏ, cục bộ, không đổi giao thức với app Pancake**. Không viết lại extension,
không đổi tên message, không thêm quyền, không sửa `manifest` ngoài việc bỏ `update_url`.

## Cách build + cài

```bash
python3 patches/patch-0.5.62.py          # tạo ./0.5.62_0-fixed từ ./0.5.62_0
```

Script in ra từng mục vá, chạy `node --check` để chắc cú pháp không hỏng, và **bỏ qua**
(ghi `KHÔNG khớp`) mục nào không tìm thấy chuỗi gốc — nên nếu Facebook/Pancake đổi build,
bạn sẽ thấy rõ mục nào không áp được chứ không bị vá nửa vời.

Cài:

1. `chrome://extensions` → bật **Developer mode** → **Load unpacked** → chọn `0.5.62_0-fixed`.
2. **Tắt bản 0.5.62 trên Chrome Web Store** (nếu không, 2 bản cùng nối port `pancake_tab`
   của app → tranh nhau trả lời, và bản store tự update đè hành vi).
3. Bản vá đã bỏ `update_url` nên Chrome **không** kéo bản gốc về đè.
   (Thư mục `_metadata/` giữ nguyên, Chrome bỏ qua khi load unpacked.)

Gỡ: tắt bản unpacked, bật lại bản store.

## Đã vá gì (12 mục, đều ≤ 1 dòng ngữ nghĩa)

| # | Vá | Vì sao (khớp hiện tượng "trượt một số bình luận") |
|---|---|---|
| 1 | `hs()` (rule Referer): **1 rule / (header+URL)**, `id` = hash(FNV-1a) của `header|url` trong `[1000, 2^31)` | Bản gốc xoá rule theo *header* (bất kể URL) và cấp `id = rules.length+1` ⇒ 2 request song song **trùng id** (`updateDynamicRules` lỗi, bị `catch` nuốt) và **xoá rule của URL khác** ⇒ FB nhận request thiếu/sai Referer |
| 2 | `Ec()`: không đặt `Referer: ""` khi không có referer | Rule Referer rỗng làm FB coi request là lạ |
| 3 | `Te.send()`: `catch{}` → **log + trả `message`** | Bản gốc nuốt 100% lỗi comment. App chỉ nhận `SEND_COMMENT_FAILURE` rỗng nên không hiện được lý do. **Không tự retry** (tránh gửi trùng) |
| 4 | `startCheck(r=true)`: switch profile **retry 1 lần sau 2 s**, vẫn lỗi thì chạy `t()` như cũ | Chống ca "switch profile fail thoáng qua" ⇒ comment gửi bằng profile cá nhân ⇒ FB từ chối im lặng. Không đổi hành vi khi thành công |
| 5 | `post:feedback_id:<id>` có **TTL 6 h** + ném lỗi rõ khi không bóc được | Bản gốc cache **vĩnh viễn**; post đổi/bị xoá ⇒ feedback_id cũ ⇒ mutation lỗi, bị nuốt |
| 6 | `getPostHtml()`: ném `POST_HTML_LOGIN_OR_CHECKPOINT` khi status 401/403/429, URL `login|checkpoint`, hoặc đúng câu "Bạn tạm thời bị chặn" | Trang login/checkpoint trả HTTP 200 ⇒ bản gốc coi là HTML post ⇒ chết ở khâu tìm doc_id, không lý do |
| 7-8 | `SEND_COMMENT_FAILURE` mang `message` (cả nhánh `b.message` lẫn nhánh `catch`) | App đã đọc `f.data.message` (`executeByExtOnce`) ⇒ nay UI app hiện được lý do thật. Bỏ `g?g():` để không gọi 2 lần |
| 9 | Thiếu `doc_id` sau `loadCommentDocs` ⇒ **thử tải lại 1 lần** (`get_SEND_COMMENT_DOC_NAME` + `loadCommentDocs`) | Doc_id cào từ bundle FB, cache 5 h; gặp 429/500 thì `ajaxWithoutException` trả `""` im lặng ⇒ bản gốc bỏ luôn comment đó |
| 10 | Guard `if(!O.has(xt)) return {success:false, message:"MISSING_DOC_ID:…"}` trước mutation | Thay vì `throw "Missing doc_id …"` → reject → FAILURE rỗng |
| 11 | Đọc `errors[]` / node thiếu của `comment_create` ⇒ trả `message` + `code` | Bản gốc `c.data.comment_create…` ném **TypeError** rồi bị `catch{}` nuốt; nay biết FB nói gì (rate limit, không có quyền, comment bị chặn…) |
| 12 | Giãn nhịp **0.6–1.8 s** trước mỗi lần gửi bình luận | Bản gốc không có hàng đợi/limit cho comment (`wa` lock chỉ dùng cho crawl) ⇒ bắn lô ⇒ FB 429, trượt lác đác |

Kết quả build hiện tại: **12/12 mục áp được**, `node --check` OK, `412,772 → 414,382` bytes.

## Cố ý KHÔNG làm (nằm ngoài khuôn khổ extension)

Đây là những thứ **phải sửa ở phía app Pancake / phải chấp nhận**, không nên tự chế trong extension:

1. **`client_mutation_id: "10"` cố định** — giá trị này app Pancake gửi sang cho extension
   (`executeByExtOnce` → `SEND_COMMENT`), và chính app cũng dùng hằng số (`edit` = `"4"`,
   `privateReply` = `"1"`). Đổi nó là **đổi hợp đồng với app**, và ta không có HAR nào cho thấy
   FB thực sự khử trùng theo trường này (các HAR comment trong repo không chứa
   `client_mutation_id`). ⇒ **không sửa** cho tới khi có bằng chứng.
2. **`reply_comment_parent_fbid = btoa("comment:" + conversationId)`** — dùng id hội thoại Pancake
   thay vì id bình luận FB. Sửa đúng cần biết app gửi `conversationId` gì trong từng ca
   (1 HAR "gửi được" + 1 HAR "không gửi được"). Đoán sai sẽ làm **hỏng cả ca đang chạy được**.
3. **Bỏ hẳn switch-profile khỏi đường gửi comment** — app thiết kế để gửi bằng profile page
   (`startCheck(..., true, true)`), bỏ đi là đổi hành vi sản phẩm. Bản vá chỉ thêm 1 lần retry.
4. **Hàng đợi toàn cục cho comment (1–2 đồng thời/page)** — cần sửa cấu trúc SW; bản vá chỉ
   giãn nhịp 0.6–1.8 s ở mục 12.
5. **`restoreOriginProfile()` sau khi gửi comment** — bản gốc không làm; thêm vào sẽ đổi trạng thái
   profile Facebook của người dùng giữa các luồng khác (app tự quản). Chỉ luồng routing-app /
   invite-like-page mới restore.
6. **`scripts/worker.js` bị thiếu trong bản dump này** (`pancext.html` trỏ tới nó) — không tự viết
   thay file của Pancake. Nó chỉ ảnh hưởng page `pancext.html`, **không** ảnh hưởng luồng comment
   trong service worker.
7. **Ký số / `verified_contents.json`** — load unpacked bỏ qua chữ ký, không đụng.
8. **Không đổi `version` trong manifest**, để app Pancake (`CHECK_EXTENSION_VERSION`, `extVersion 269`)
   vẫn nhận diện bình thường.

## Cách kiểm chứng sau khi cài

1. `chrome://extensions` → card extension → **service worker** → *Inspect* (mở console của SW).
2. Vào app Pancake, gửi 10–20 bình luận (cả ca bình thường lẫn ca hay trượt).
3. Đọc console SW:
   - `[SEND_COMMENT] FAIL postId=… commentId=… convId=… <lý do>` ⇒ nay **đã có lý do**.
     - lý do chứa `MISSING_DOC_ID`/`POST_HTML_LOGIN_OR_CHECKPOINT` ⇒ đúng nhóm 6/9/10.
     - lý do là `errors[0].description` của FB ⇒ đúng nhóm 11 (quyền/rate limit/comment bị chặn).
   - không còn `UPDATE DYNAMIC RULE ERROR` khi bắn song song ⇒ mục 1 chạy đúng.
4. Trong app: message lỗi bình luận nay có nội dung thay vì rỗng (mục 7/8).
5. Nếu vẫn trượt: **giữ nguyên log SW + 1 HAR của tab Bình luận** rồi đối chiếu mục 2/3 ở trên —
   lúc đó mới đủ dữ liệu để quyết định có nên sửa `client_mutation_id` / `parent_fbid` hay không.

## Rủi ro / lưu ý

- Vá trên **bản minify đã build**; nếu Pancake ra bản mới (`0.5.63+`), script sẽ báo `KHÔNG khớp`
  ở các mục có code đổi ⇒ **đừng cài** bản nửa vá nửa không, hãy cập nhật script theo build mới.
- Vá xong vẫn là code của Pancake: mọi khiếu nại vận hành nên kèm log để họ sửa gốc.
- Đừng chạy bản vá **cùng lúc** với bản store trong cùng profile Chrome.
