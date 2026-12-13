# Đánh giá bản vá hiện tại (0.5.62_0-fixed, 70 mục / **59+1 bật mặc định**)


> **RÚT LẠI MỘT PHẦN (2026-12-12):** #49a và #52–#60 **mặc định TẮT**. Trên Chrome thật chúng
> làm **gửi tin không đi** (kèm lỗi FB #10). Xem `patches/CANH-BAO-TREO-GUI-TIN.md`.
> Các con số dưới đây tính trên **bản mặc định** trừ khi ghi khác.

Ngày: 2026-12-12 · Nguồn: `0.5.62_0` (gốc, 412.772 B) → `0.5.62_0-fixed` (420.511 B, **+1,87 %**)
Script: `patches/patch-0.5.62.py` · Kiểm tra: `patches/verify-patched.sh`, `patches/audit-current.py`

---

## 1. Chấm điểm tổng quát

| Tiêu chí | Điểm | Ghi chú |
|---|---|---|
| **Đúng nguyên tắc "sửa trong khuôn khổ"** | 9/10 | Không đổi tên message, không đổi doc_id, không đổi URL, không đổi giao thức với app Pancake; `manifest.version` vẫn `0.5.62`, chỉ bỏ `update_url` |
| **Khả năng truy vết (mỗi mục có bằng chứng)** | 9/10 | **40/70** mục có dòng log/HAR/user-report/chạy-thật làm chứng (10 mục vòng 6 đều có harness chạy thật); phần còn lại là suy luận từ code, và từ vòng 4 là **bằng chứng máy đọc được** (quét AST + chạy runtime trong `patches/tests/`) |
| **An toàn khi áp dụng** | 8/10 | Khớp **đúng 1 lần** mới sửa, lệch là bỏ qua + in cảnh báo; `node --check` + `vm.Script`; idempotent (#19); có `--no-ctx` để tắt riêng mục rủi ro nhất |
| **Đã kiểm chứng hành vi** | 8/10 | 7 harness chạy thật, 11 phần trong `run-all.js` (chi tiết §3). **Chưa** test trên Chrome thật → mọi "nhanh hơn" là đếm lời gọi, không phải mili-giây |
| **Bao phủ vấn đề lag** | 6/10 | Cắt được phần lớn IPC + tải HTML thừa, nhưng **không** đụng vào nguồn lag lớn nhất: đổi profile mỗi tin |
| **Bao phủ lỗi comment** | 7/10 | Hết "im lặng", có retry, có lý do; nhưng doc_id vẫn là điểm yếu cấu trúc (cào từ bundle FB) |
| **Chất lượng tài liệu** | 9/10 | 4 tài liệu: phân tích comment, so sánh gốc↔vá, tại sao phải gỡ cài lại, chẩn đoán context invalidated |
| **Khả năng bảo trì** | 7/10 | 1 script Python, dễ đọc, nhưng phụ thuộc chuỗi nguyên văn của bundle đã minify ⇒ mỗi bản Pancake mới phải làm lại từ đầu |

**Tổng: 7.5/10** — dùng được cho mục đích "chữa cháy có kiểm soát", chưa phải bản production cho nhiều người.

---

## 2. Bản vá làm được gì (đo được, không phải suy đoán)

| Chỉ số | Gốc | Vá |
|---|---|---|
| `his.` (biến **không tồn tại** trong file) | 1 | **0** |
| `r.length+1` làm id rule Referer (gây trùng id) | 1 | **0** |
| `chrome.tabs.sendMessage` (không gọi được từ SW) | 0 | 0 |
| Số lời gọi offscreen cho 1 trang HTML đủ 7 khối | **7** | **2** (harness, §3.4) |
| `runStringFunction` khi `sendMessage` lỗi | treo vĩnh viễn | reject sau 3 s |
| 3 lời gọi trùng cùng code+arg | 3 vòng IPC | **1** |
| Content script: extension bị gỡ rồi user bấm gửi 5 lần | 2 connect + **1 uncaught** | 1 connect + **0 uncaught** |
| `parseFbRes` với `{"a":1}{"b":2}` | **THROW** | `{"a":1}` |
| `parseFbRes` với input hỏng hoàn toàn / rỗng | THROW | THROW (**giữ nguyên**) |
| Cú pháp 4 file JS của bản vá | — | `node --check` + `vm.Script` **OK** |

Không có mục nào làm bản vá "không chạy được": nếu một mục không khớp, script **in cảnh báo và bỏ qua**, build vẫn ra sản phẩm.

---

## 3. Những gì tôi đã **thực sự chạy thử**

1. **`node --check` + `vm.Script`** trên `background.js`, `contentscript.js`, `offscreen.js`, `pancext.js` → OK
   (giống cách Chrome nạp file).
2. **`runStringFunction` (#13)**: offscreen giả không bao giờ trả lời → 3 lời gọi trùng ⇒ **1** `sendMessage`;
   reject sau **3.0 s** `RUN_STRING_TIMEOUT`; sau đó `onMessage` listener = **0**; lời gọi khác vẫn chạy được.
3. **`parseFbRes` (#22)**: 7 ca (JSON hợp lệ, `for(;;);`, rác sau JSON, rác text, ngoặc trong chuỗi,
   hỏng hoàn toàn, rỗng) → chỉ 2 ca "rác sau JSON" thay đổi hành vi, **không ca nào tệ hơn**.
4. **`ctxFromHtml` (#19)**: harness nạp nguyên văn `class Uc` + `G` + `ctxFromHtml` từ file thật, cho ăn
   1 chuỗi HTML chứa đủ 7 khối (`MRequestConfig`, `SiteData`, `ServerNonce`,
   `WebConnectionClassServerGuess`, `MercuryServerRequestsConfig`, `USIDMetadata`, `LSD`):
   * gốc: **7** lời gọi offscreen
   * vá: **2** (LS rơi vào đường `K()`; `USIDMetadata` parse trực tiếp)
   * giá trị đọc ra **giống nhau** ở cả 2 bản (lsd, msgrRegion, usid).
5. **Regex của `ctxFromHtml` trên response Facebook thật** (`network-log2.har`, blob 2.05 MB):
   `MRequestConfig`, `SiteData`, `ServerNonce`, `WebConnectionClassServerGuess`, `LSD` →
   **regex khớp + `JSON.parse` OK** trên dữ liệu thật.
   `MercuryServerRequestsConfig`, `USIDMetadata` **không có** trong trang đó ⇒ tự rơi vào fallback offscreen (đúng như thiết kế).
6. **Content script (#23/#24)**: mô phỏng `chrome.runtime.id` mất sau khi đã có phiên → gốc reconnect vào
   context đã chết (**uncaught**), vá thì dừng và chỉ log 1 dòng.

---

## 4. Điểm yếu & rủi ro (nói thẳng)

### 4.1 Rủi ro kỹ thuật còn lại

| Mục | Rủi ro | Mức |
|---|---|---|
| **#22** cắt rác sau JSON | Nếu Facebook trả **nhiều object JSON nối tiếp** và object thứ 2 mới chứa dữ liệu cần → chỉ lấy object đầu. Với GraphQL thì gần như luôn 1 object, nhưng **chưa xác minh** rác ở `position 43366` là gì | **Trung bình** — có log, chưa rõ bản chất |
| **#13** timeout 3 s cứng | Máy yếu / offscreen chậm > 3 s ⇒ reject **dù có thể thành công** ⇒ thêm một kiểu "lỗi đỏ" mới | **Trung bình** — đánh đổi để hết treo vĩnh viễn |
| **#19** đọc tại chỗ | Nếu giá trị là JS literal **không phải JSON** (vd `new (function(){})()`), `__rsfObj` trả `null` → fallback offscreen. Nếu JSON parse ra object **khác nghĩa** so với `eval` → **sai âm thầm** | **Thấp** (5/5 khối có mặt trong HTML thật đều parse OK) |
| **#23/#24** | Khi extension sống lại, content script **không tự khôi phục** — bắt buộc **F5 tab**. Cố ý, nhưng nếu người dùng không biết sẽ tưởng "vẫn lỗi" | **Thấp** — đã ghi trong tài liệu + log |
| **#12** giãn nhịp comment | Gửi lô comment **chậm hơn** 0.6–1.8 s/bình luận | **Thấp** — đánh đổi có chủ ý |
| **#20/#22** | Chỉ test hàm rời, **chưa** chạy trong SW thật với vòng `loadPosts` đầy đủ | **Thấp–TB** |

### 4.2 Vấn đề **không** giải quyết được (và không nên giả vờ)

1. **Đổi profile Facebook mỗi tin nhắn** (`startCheck(...,true)`) — nguồn lag lớn nhất, thuộc thiết kế app.
2. `fb_ui_version` lưu **vĩnh viễn, không TTL** → page kẹt "kiểu UI" sai là kẹt mãi.
3. `base_<pageId>` coi là "còn hạn 1 giờ" dù token đã cũ.
4. `routing_app_config` đánh dấu **failed 24 h**.
5. `timeoutKey` 35 s do app quyết.
6. Không có `chrome.alarms` giữ SW (thêm quyền ⇒ ngoài phạm vi).
7. Lỗi bị động của FB (`1545041` không được retry — code chỉ retry `1545012`).

### 4.3 Rủi ro vận hành

* Bản vá và bản store **cùng port `pancake_tab`** ⇒ phải tắt bản store.
* Bản store tự cập nhật; bản vá đã bỏ `update_url` nên **không** bị kéo về.
* Sau khi cài/bật bản vá **phải F5 mọi tab Pancake**, nếu không sẽ thấy lại `context invalidated`.

---

## 5. Chất lượng quy trình

**Điểm mạnh**
* Mỗi mục vá khớp **đúng 1 lần**; lệch ⇒ bỏ qua + cảnh báo (không build ra file nửa vời).
* `verify-patched.sh` kiểm 3 lớp: cú pháp → parse bằng `vm.Script` → 22 dấu hiệu nội dung.
* `audit-current.py` kiểm **ngữ nghĩa** (đếm mẫu có hại, kiểm "vẫn còn đường fallback").
* Có đường lùi: `--no-ctx` tắt riêng #19; `--skip 48,49,51` tắt các mục phải suy luận ngữ nghĩa / đổi hành vi.
* Mọi bootstrapping đều idempotent (chạy 2 lần không hỏng).

**Điểm yếu**
* Không có test trong CI (repo không có workflow). Nhưng từ giờ harness **đã nằm trong repo**:
  `node patches/tests/run-all.js` → 13 kiểm tra, tất cả PASS (đã chạy).
* Phụ thuộc chuỗi nguyên văn của bundle minify ⇒ **mỗi bản Pancake mới phải map lại từ đầu** (0.5.63 sẽ gãy gần hết anchor).
* Chưa có cách đo thời gian thật (ms) trong Chrome; muốn có số phải dùng Performance panel.

---

## 6. Việc nên làm tiếp (theo thứ tự ưu tiên)

1. ~~Chuyển harness vào `patches/tests/`~~ — **đã làm**: `patches/tests/{run-all,ctxfromhtml,parsefbres,contentscript}.js`.
2. **Đo thật trên Chrome**: 10 tin + 10 comment, ghi `performance.now()` quanh `ctxFromHtml` trước/sau ⇒ có số ms.
3. **Xác minh #22**: lấy đúng response 43.366 byte trong HAR, xem rác là gì trước khi tin tưởng mục này.
4. **Cho `#13` timeout thành 5 s** (hoặc cấu hình được) nếu thấy lỗi `RUN_STRING_TIMEOUT` xuất hiện nhiều.
5. **Thêm TTL cho `fb_ui_version`** (vd 6 h) — rủi ro thấp, trị đúng cái "kẹt UI sai mãi".
6. Nếu muốn giảm lag thật sự: tấn công **đổi profile mỗi tin** (cache base theo page + chỉ switch khi Referer sai) — nhưng đây là thay đổi lớn, cần đo trước.

---

## 7. Kết luận

Bản vá hiện tại **an toàn để dùng thử**, **không đổi giao thức**, và sửa đúng những chỗ có **bằng chứng**
(log, HAR, lỗi cú pháp thật). Nó loại bỏ 3 lớp lỗi rõ ràng (treo promise, `his` ReferenceError,
`context invalidated` loop) và cắt phần lớn IPC + tải HTML thừa.

Nhưng nó **không phải thuốc chữa lag toàn diện**: nguồn lag lớn nhất (đổi profile mỗi tin) và 4 loại
cache "bẩn" không TTL vẫn còn. Kỳ vọng đúng: **bớt lag + hết im lặng khi lỗi + hết lỗi rác Console**,
chứ không phải "gửi nhanh gấp đôi".
