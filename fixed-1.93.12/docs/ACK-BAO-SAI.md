# "Gửi được mà báo KHÔNG gửi được" — đọc ACK Socket sai và cái giá của nó

Câu hỏi: tin **đã tới** Messenger nhưng script **chốt không thành công**, rồi mất thời gian thử lại và
kéo dài cả lượt. Tài liệu này chỉ ra đúng chỗ quyết định, ba kiểu đọc sai, và những gì đã sửa ở
`v1.93.15-w200.126`.

---

## 1. Quyết định "đã gửi / chưa gửi" nằm ở đâu

Toàn bộ nằm trong `classify()` (userscript, hàm phân loại gói `/ls_resp` của FB):

```js
const replaced = helper.findAllBlockActions(resp.step, 'replaceOptimsiticMessage') || [];
const failed   = helper.findAllBlockActions(resp.step, 'markOptimisticMessageFailed') || [];
if (failed.length && !replaced.length) { … return { kind: 'rejected' }; }
```

Đây **không phải** quy ước của riêng script — app Pancake đọc y hệt (`_app-9331d46f21a84eb1.v6.js`
@832722):

```js
let _ = JSON.parse(g.payload),
    y = this.findAllBlockActions(_.step, "replaceOptimsiticMessage"),
    b = this.findAllBlockActions(_.step, "markOptimisticMessageFailed");
if (b?.length > 0 && y?.length == 0) return { success: !1, sendBy: "socket", response: _ };
```

Và `findAllBlockActions` (app @821875) trả về **cả mảng con chứa tên action**, không phải "của request":

```js
findAllBlockActions(e,t){ if(!Array.isArray(e)) return []; if(e.some(x=>x===t)) return [e];
  let n=[]; for(let a=0;a<e.length;a++) n=n.concat(this.findAllBlockActions(e[a],t)); return n }
```

Tức: nó quét **toàn bộ `step`** của gói trả lời. Mà một gói `/ls_resp` là trả lời cho **một frame
`/ls_req` chứa nhiều task**.

## 2. Ba kiểu "báo sai" và mức độ nguy hiểm

### F1 — Block lỗi của TASK KHÁC bị tính cho tin của ta  ⟵ **nguyên nhân chính, đã sửa**

Frame gửi của script (bản `w200.125` trở về trước) có tới **3 task** trong cùng một `/ls_req`:

| Task | label | Nội dung |
|---|---|---|
| ảnh | `46` | `attachment_fbids` + `send_type: 3` |
| chữ | `46` | `text` + `mark_thread_read: 1` + `send_type: 1` |
| **mark-read** | **`21`** | `last_read_watermark_ts` (app cũng gửi task này) |

`classify` không phân biệt block nào của task nào. Nếu FB trả `markOptimisticMessageFailed` cho task
**mark-read** (hoặc cho tin **trước** trong cùng hội thoại) mà tin chữ của ta lại chưa có
`replaceOptimsiticMessage` trong **cùng gói** ⇒ `failed.length && !replaced.length` ⇒ **`rejected`**
dù tin đã đi. Đây đúng hiện tượng bạn thấy.

Nguy hiểm ở chỗ **`rejected` không có bước kiểm chứng nào sửa lại**:

* `onRejected()` ⇒ `noteFbRejected()` ⇒ **chặn mọi lần bù** trong lượt (`isFbRejected`);
* log `FB từ chối lần 1 — không bắn lại Socket`, chốt ❌, và **❌ thì không đi đường đọc lại lịch sử**
  (chỉ ⚠ mới đi `historyVerdict`).
* ⇒ đọc sai **một lần** là chốt ❌ vĩnh viễn cho chat đó trong lượt, đồng thời tắt luôn đường cứu.

Nghĩa là: đây là loại lỗi **không tự sửa được**, khác hẳn ⚠ (có nền kiểm chứng ⚠→✅).

### F2 — ❌ oan còn kéo theo cả chuỗi thời gian

Một ca `rejected` còn bị đem đi: dò Ext cho ca FB từ chối (`extTry1545`), rồi khi 0 cứu được thì
đóng ngân sách, rồi ca đó vẫn nằm trong sổ chờ tới cuối lượt để chốt bảng. Ở lô 19:15 điều này hiện
thành `1834` ca `FB từ chối lần 1` + `🛟 0 cứu` — và cộng dồn vào **169,2 s** đuôi.

### F3 — Ảnh + chữ: lỗi ảnh nhưng chữ đã đi

`if (hasPhoto && hasText && failed.length > 0 && replaced.length > 0) return { kind: 'photo_failed_text_ok' }`
⇒ script **upload lại fbId mới và bắn lại phần ảnh**. Nếu ảnh thực ra đã đi (FB vẫn báo lỗi task ảnh),
khách nhận **2 ảnh**. Chưa sửa ở bản này — cần mẫu thô (mục 4) để biết block lỗi ảnh có kèm
`message_id` hay không.

## 3. Đã sửa (P1–P4)

| # | Việc | Vì sao đúng |
|---|---|---|
| **P1** | **Bỏ task `label:'21'` (mark-read)** khỏi frame | task chữ đã có `mark_thread_read: 1` (đúng như app gửi kèm) ⇒ mark-read là **dư**; bỏ nó là bỏ một nguồn lỗi không liên quan tới tin, **không đổi payload gửi, không đổi số lệnh** |
| **P2** | Ghi lại `otid` + `task_id` của **mọi** task trong frame (`myIds`), và `myTaskCount` | để quy block lỗi về đúng task |
| **P3** | `blockMentionsAny(block, myIds)`: frame **≥ 2 task** thì chỉ tính block lỗi **có nhắc tới mã của ta**; lỗi không thuộc task nào ⇒ **`noack` (⚠ + kiểm chứng nền)**, **KHÔNG `rejected`** | `noack` đi đường an toàn: không bắn lại mù, có kiểm chứng sửa lại được. Frame **1 task** (đa số ca gửi chữ) giữ **nguyên đường nhanh** như cũ |
| **P4** | Lưu **3 mẫu thô** của ACK `rejected` (cắt 700 ký tự) + in `🧪 ACK rejected mẫu #n: …` cuối lượt; TỔNG HỢP in thêm `🧯 Bỏ qua N ACK báo lỗi của TASK KHÁC` | lô sau trả lời được "block lỗi đó là của task nào" **bằng dữ liệu**, không bằng suy đoán |

Không đổi: hạn chờ ACK (12 s nghe), payload `send_type`/`source`/`sync_group`/`thread_id`, mọi đường
chốt ✅, danh sách gửi tay, ngân sách `extTry1545`.

## 4. Lô sau đọc gì để biết đã đúng

| Dòng log | Ý nghĩa | Kỳ vọng |
|---|---|---|
| `🧯 Bỏ qua N ACK báo lỗi của TASK KHÁC (không chốt ❌ oan)` | số ca **đã cứu khỏi ❌ oan** trong frame nhiều task | N > 0 ⇒ F1 có thật và P3 đã chặn |
| `🧪 ACK rejected mẫu #1: …` (tối đa 3) | gói `/ls_resp` thô | tìm trong chuỗi: `task_id`, `otid`, `error`/`error_code`, `message_id` |
| `📡 ACK OK/rejected/no-ACK` | tỉ lệ chốt | `rejected` phải **giảm** so với 1 834 của lô trước |
| `⏳ Đuôi chờ xác nhận … lâu nhất X s` | đuôi lượt | giảm theo |

**Cách đọc mẫu:** nếu block `markOptimisticMessageFailed` trong mẫu có `task_id` **không** thuộc
frame của ta (hoặc là task `21` cũ) ⇒ đúng F1. Nếu block đó có `task_id`/`otid` của ta **và** kèm
`message_id` ⇒ đó là ca "FB báo lỗi nhưng vẫn tạo tin" — khi đó bước tiếp theo là: coi `message_id` là
bằng chứng ✅ (chỉ đọc, không gửi lại).

## 5. Đã cân nhắc, CỐ Ý không làm ở bản này

1. **Không cho ❌ đi đường kiểm chứng lịch sử** để "sửa lại" ca rejected: mỗi ca phải đọc lại hội
   thoại ⇒ đúng thứ làm đuôi lô dài ra (bạn đang phàn nàn). Sửa ở gốc (P1–P3) rẻ hơn nhiều.
2. **Không bỏ hẳn `rejected`**: khi block lỗi đúng là của ta thì FB nói dứt khoát tin chưa đi, phải
   chốt ngay (giữ 1 834→nhanh như cũ cho nhóm thật).
3. **Không tự chốt ✅ khi thấy `message_id`** trong block lỗi — chưa có mẫu thô để chứng minh ý nghĩa
   của trường đó trong ngữ cảnh `markOptimisticMessageFailed`. Đợi mẫu `🧪` rồi mới đổi (mục 4).
4. **Không đổi hạn chờ ACK**: `ackListenMs = 12 000` đã phủ max ACK đo được; tăng chỉ làm chậm.

## 6. Nghiệm thu

```bash
node fixed-1.93.12/test-verify.mjs    # kỳ vọng: 481 kịch bản (thêm nhóm P1–P4)
```

Nhóm P kiểm bằng cách chạy **`blockMentionsAny` thật** trên các block mẫu (có otid của ta / chỉ có
task_id / của task khác / object vòng tham chiếu / danh sách mã rỗng) + kiểm dây nối trong code:
frame không còn task `21`, có `myTaskCount`, nhánh lọc chỉ chạy khi `myTaskCount > 1`, lỗi lạ ⇒
`noack` chứ không `rejected`.
