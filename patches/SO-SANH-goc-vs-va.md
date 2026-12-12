# Bản gốc 0.5.62 ↔ bản vá: khác gì, cải thiện gì

Đo trực tiếp trên `0.5.62_0/assets/background.js-EHsGnyIc.js` (gốc, 412.772 byte)
và `0.5.62_0-fixed/assets/background.js-EHsGnyIc.js` (vá, 415.4xx byte).
Không có suy đoán nào dưới đây: mỗi mục ghi rõ **hàm nào, đổi cái gì, đổi được gì**.

---

## 1. Con số đo được

| Chỉ số trong source | Bản gốc | Bản vá | Ý nghĩa |
|---|---|---|---|
| Số lần gọi `Fs()` (tải HTML facebook.com) | **3** | **1** (chỉ còn ở `CHECK_EXTENSION`) | Bớt 2 đường tải trang nặng: trong luồng gửi (`Z`) và lúc mở Chrome/cài ext (`no`) |
| `ctxFromHtml()` gọi `runStringFunction` (1 vòng IPC/offscreen) | **6** | **0** khi JSON parse được (fallback offscreen nếu fail) | Mỗi lần init base cho 1 page / 1 lần đổi profile bớt ~6 vòng message → sandbox |
| `runStringFunction` khi `sendMessage` lỗi | **treo vĩnh viễn** (ReferenceError `_listener` trong `.catch`) | reject sau **3 s**, listener dọn sạch, gọi lại được | Nguyên nhân "bấm gửi không đi, không báo gì" |
| `runStringFunction` gọi trùng cùng code+arg | N vòng IPC cho N lời gọi | **1** vòng (gộp + cache promise) | Giảm tải offscreen khi parse nhiều trang |
| `Z()` đếm request | tích luỹ **suốt vòng đời SW**, cứ 11 ⇒ reset + `Fs()` | chỉ đếm, **không** kích `Fs()` | Hết cú "khựng" định kỳ giữa lúc gửi |
| `getDynamicRules()` khi set Referer | đọc lại + xoá rule theo **header** (bất kể URL), `id = rules.length+1` | 1 rule/(header+URL), `id` = hash FNV-1a | Không còn trùng id / xoá chéo rule khi chạy song song |
| `preloadDocIds` ở `getGlobalIdFromInbox` | gọi cả khi retry (`e=!0`) ⇒ luôn tải lại HTML inbox | chỉ khi **thiếu doc_id** | Mỗi lần đổi profile không còn thêm 1 lượt tải nặng |
| `onInstalled` / `onStartup` | `js()+no()+Bs()` — ghi lại **toàn bộ** rule mỗi lần | `Bs()` chỉ khi `reason==="install"` | Không mất rule Referer lúc đang gửi |
| Comment lỗi trả về app | `FAILURE` **rỗng** (`message: undefined`) | `FAILURE` có `message` (MISSING_DOC_ID / login-checkpoint / lỗi FB) | App hiện được lý do thay vì "đỏ không hiểu vì sao" |
| Comment thiếu doc_id | ném `Missing doc_id` ⇒ bị nuốt | tải lại 1 lần → nếu vẫn thiếu mới trả lỗi rõ | Bớt ca trượt sau khi FB đổi bundle |
| Nhịp gửi bình luận | bắn ngay, không giới hạn | giãn **0.6–1.8 s** trước mỗi comment | Giảm 429 khi bắn lô |
| `post:feedback_id` | cache **vĩnh viễn** | TTL **6 h** | Post đổi/xoá không dùng id cũ |
| `update_url` trong manifest | có (Chrome tự cập nhật về bản gốc) | **bỏ** | Bản vá không bị store đè |

---

## 2. Với LAG: gốc gây lag ở đâu, vá cắt được gì

Chuỗi lag thật của bản gốc (mỗi bước đều là request/IPC):

```
gửi 1 tin  → startCheck → đổi profile
           → GET https://www.facebook.com/ (HTML đầy đủ)
           → init base → ctxFromHtml
                → runStringFunction ×6  ← 6 vòng IPC sang offscreen/sandbox
           → le(pageId) → GET https://…/inbox (HTML đầy đủ)
                → ctxFromHtml → runStringFunction ×6  ← thêm 6 vòng IPC
           → (mỗi 11 request) Z() → Fs() → GET facebook.com lần nữa  ← cú khựng
           → POST /messaging/send/
```

| Nguồn lag | Gốc có | Vá | Kết quả |
|---|---|---|---|
| 6 vòng IPC mỗi `ctxFromHtml` | ✅ (×2 lượt mỗi tin ⇒ ~12) | **#19** đọc tại chỗ bằng `JSON.parse` | **~12 vòng IPC → ~0** cho mỗi tin (fallback nếu parse fail) |
| `Fs()` tải HTML facebook.com | ✅ 3 đường gọi | **#14/#15/#16** | Còn 1 đường (chỉ khi app hỏi `CHECK_EXTENSION`) |
| `runStringFunction` treo vĩnh viễn | ✅ | **#13** timeout 3 s + sửa ReferenceError | Không còn promise "chết" giữ cả hàng đợi |
| `preloadDocIds` lặp lại | ✅ | **#18** | Mỗi lần retry/đổi profile không tải lại HTML |
| Rule DNR bị ghi đè khi song song | ✅ | **#1/#2** | Hết lỗi Referer "ma" làm FB trả trang lạ |
| Ghi lại rule mỗi lần bật/tắt ext | ✅ | **#17** | Bớt 1 cú reset rule |

**Ước lượng tác động (theo số vòng IPC đã cắt, không phải benchmark):** mỗi tin nhắn bớt
**~6–12 vòng IPC** + **1 lượt tải HTML facebook.com** (khoảng vài trăm KB + parse regex trên
chuỗi lớn trong service worker). Đây đúng là phần "đứng im" người dùng thấy.

---

## 3. Với "lỗi phản hồi chậm / báo đỏ": gốc vs vá

| Triệu chứng người dùng | Nguyên nhân trong gốc | Bản vá xử lý |
|---|---|---|
| Bấm gửi, **mãi không đi, không báo lỗi** | `runStringFunction` reject sai chỗ ⇒ promise treo | #13 timeout 3 s ⇒ luôn có kết quả (thành công hoặc lỗi) |
| Báo **lỗi đỏ, không rõ lý do** | `Te.send()` `catch{}` nuốt lỗi; `FAILURE` rỗng | #3, #7, #8, #10, #11 ⇒ app nhận `message` thật |
| Trượt **một số** bình luận | doc_id hết hạn / bị xoá sau 429 | #9 tải lại 1 lần, #10 guard, #11 log `errors[]` |
| Trượt sau khi Facebook đổi bundle | doc_id cache 5 h + `ajaxWithoutException` trả `""` im lặng | #9 (thử lại) + #11 (báo lý do) — **không thể** làm hết vỡ, nhưng hết im lặng |
| Trượt khi gửi nhanh nhiều comment | không giới hạn nhịp | #12 giãn 0.6–1.8 s |
| Gửi được nhưng **chậm gấp nhiều lần** | 6 IPC + HTML facebook mỗi lượt | #19, #13, #18 |
| **Thỉnh thoảng phải gỡ cài lại** | treo promise (#13) + rule DNR rác (#1) + cache vĩnh viễn (#5) + store tự update | #13, #1, #5, bỏ `update_url` |

### Vẫn còn lag — thuộc về Pancake/app, không vá được trong khuôn khổ
1. **Mỗi tin vẫn đổi profile Facebook** (`startCheck(...,true)`) ⇒ vẫn 1–2 request HTML. Đây là
   nguồn lag **lớn nhất còn lại**. Muốn bỏ phải đổi thiết kế app.
2. **Không có hàng đợi inbox** trong extension (app tự xếp làn). #12 chỉ áp cho bình luận.
3. **`timeoutKey` 35 s** ở phía app ⇒ quá hạn là "red".
4. **Không có `chrome.alarms`** giữ service worker (thêm quyền ⇒ ngoài phạm vi).
5. **Lỗi bị động Facebook** (HAR có 86+ `1545041 "Người này hiện không có mặt"`; code chỉ retry
   `1545012`) — hành vi của FB, không phải bug.

---

## 4. Về an toàn của mục #19 (mục mới, đáng chú ý nhất)

`ctxFromHtml` là **hàm lõi**: sai là mọi request Facebook hỏng. Vì vậy mục #19 được làm theo
kiểu "không bao giờ tệ hơn bản gốc":

- Đọc `["MRequestConfig",[],<json>,…]` bằng **`JSON.parse`**; thành công ⇒ dùng luôn (không IPC).
- Không parse được ⇒ **giữ nguyên** đường cũ `await this.runStringFunction(...)`.
- Giá trị parse ra **không phải object** ⇒ coi như thất bại, fallback.
- Không dùng `eval`/`new Function` (MV3 CSP chặn) — khác với đường `K()` của bản gốc (đường đó
  vẫn tồn tại và vẫn hoạt động như cũ, chỉ là không dùng cho 6 khối này).

Nếu muốn **tắt riêng mục này** (ví dụ thấy lạ), chạy:

```bash
python3 patches/patch-0.5.62.py --no-ctx     # build 18 mục, giữ nguyên ctxFromHtml gốc
```

---

## 5. Cách kiểm chứng "nhanh hơn" mà không cần đoán

1. Cài bản vá, mở **service worker → Inspect**.
2. Gửi 10 tin + 10 bình luận.
3. So với log cũ `console-1796119063831.log`:
   - Số dòng `Time remain send inbox:` (bản gốc: **224** lần suýt hết hạn 35 s) — ở bản vá
     phải giảm rõ rệt.
   - Số dòng `UPDATE DYNAMIC RULES FOR URL …` (bản gốc: **346**) — bản vá chỉ ghi rule khi cần.
4. Nếu bình luận vẫn trượt: log sẽ có `[SEND_COMMENT] FAIL …` kèm lý do — lúc đó mới đủ dữ liệu
   để xét 2 điểm còn treo (`client_mutation_id`, `reply_comment_parent_fbid`).
