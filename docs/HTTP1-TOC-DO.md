# Nếu buộc phải đi HTTP/1.1 — còn đạt được tốc độ như trước không?

> **Trả lời ngắn:** trần của HTTP/1.1 **không phải một con số cố định** — nó là `6 ÷ wait`.
> Đo được `wait` p50 từ **374 ms** (`send100.har`) đến **1 071 ms** (`send400.har`) ⇒ trần tương ứng
> **16,1 → 5,6 tin/s**. Vá 3 chỗ dưới đây sẽ **chạm trần đó** (hiện `send.har` chỉ đạt 4,0/6,4 =
> 62 % trần, tức còn 38 % để lấy lại). **Muốn vượt trần thì chỉ có Socket** — WebSocket không dính
> trần 6 kết nối.
>
> Mọi số dưới đây đo từ HAR trong repo, có tên file + phép tính. Chỗ nào tôi từng nói sai thì
> ghi rõ ở §6.

---

## 1. Trần cứng của HTTP/1.1 là bao nhiêu?

Chrome mở tối đa **6 kết nối TCP cho một host**. Trên HTTP/1.1 mỗi kết nối xử lý **một request
một lúc** (không ghép kênh). Nên:

```
tốc độ tối đa (tin/s) = 6 ÷ wait(giây)        wait = thời gian server trả lời
```

`wait` đo được (chỉ lệnh gửi tin thật, `POST …/conversations/<id>/messages` + `reply_inbox`):

| HAR | ngày | n | `wait` p50 | `blocked` p50 | 6 ÷ wait |
|---|---|---|---|---|---|
| `tinnhan.har` | 10-17 | 13 | 994 ms | 3 ms | 6,0 tin/s |
| `batmesss.har` | 10-19 | 14 | 800 ms | 3 ms | 7,5 tin/s |
| `send100.har` | 12-01 | 5 | 374 ms | 4 ms | 16,1 tin/s |
| `send50.har` | 12-01 | 4 | 448 ms | 5 ms | 13,4 tin/s |
| `send.har` | 11-24 | 51 | 944 ms | 16 676 ms | 6,4 tin/s |
| `send400.har` | 12-01 | 143 | 1 071 ms | 16 876 ms | **5,6 tin/s** |

**Điểm cực kỳ quan trọng — `wait` không tăng theo tải.** Gộp mọi HAR, phân theo số request
đang chiếm server cùng lúc:

| đang cùng bay | n | `wait` TB | `wait` p50 |
|---|---|---|---|
| **1** | 22 | **1 024 ms** | 973 ms |
| 2 | 9 | 826 ms | 994 ms |
| 5 | 28 | 870 ms | 845 ms |
| **6** | 154 | **1 101 ms** | 1 056 ms |

⇒ Từ 1 đến 6 request cùng bay, `wait` gần như **không đổi**. Nghĩa là **6 ống đã là đủ để
dùng hết công suất server**. Mở 96 làn không nhanh hơn — chỉ xếp hàng (đây chính là cái
`blocked` 16 876 ms).

Hệ số tương quan `wait` ↔ số cùng bay: **r = +0,06** (`send400`) và **+0,02** (`send`) ⇒
**không có quan hệ**. Đừng quy kết "server nghẽn vì script bắn nhiều".

---

## 2. Bằng chứng trần 6 ống là thật (không phải suy luận)

Đếm số request **rời khỏi máy** (thời điểm `start + blocked`) trong từng cửa sổ 1 071 ms
(= `wait` p50) ở `send400.har`:

```
6, 6, 6, 5, 5, 5, 6, 5, 6, 7, 6, 5, 6, 6, 4, 6, 7, 6, 5, 6 …
trung bình 5,7  ⇒ đúng bằng trần 6
```

Và số ống bận theo từng giây của `send400.har`:

```
1.9 5.7 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 6.0 5.9 6.0 …
⇒ 89 % thời gian lô, CẢ 6 ống đều bận
```

Tức là: **6 ống đã kín 89 % thời gian**. Không còn ống nào rảnh để "tăng tốc". Đây là điều
khiến câu trả lời là "trần thật", không phải "chưa tối ưu".

---

## 3. Vì sao vẫn còn dư địa? — 3 chỗ đang phí

### 3.1 Lãng phí #1: chính script tự chiếm ống (đo được, sửa được)

`send400.har`, trong toàn bộ cửa sổ gửi:

| dùng ống cho | thời gian | tỉ lệ |
|---|---|---|
| **gửi tin** | 159,9 s | 98 % |
| việc khác (**169 lệnh `fill_admin_name`**) | 3,6 s | 2 % |

Chỉ 2 %, nên bản vá "đuổi việc khác ra khỏi 6 ống" tiết kiệm được rất ít — **nhưng vẫn nên làm**
vì nó miễn phí và ở lô nhỏ tỉ lệ này cao hơn.

### 3.2 Lãng phí #2: gửi rỉ giọt thay vì bão hoà (đây là chỗ ăn tiền)

`send.har` (11-24): số ống bận theo từng giây

```
3.4  6.0  6.0  5.7  5.0  4.3  4.4  4.5  4.4  4.4  2.8  1.0  0.9  0.0  0.0 …
```

Sau giây thứ 4 chỉ còn **4,3 / 6 ống** bận ⇒ tốc độ thực **4,0 tin/s** trong khi trần cho phép
**6,4 tin/s**. Tức mất **~37 %**. Ở `send400` thì hiệu suất là 5,1 / 5,6 = **91 %** ⇒ lô lớn
gần trần, lô vừa (51 tin) thì hở.

**Nguyên nhân:** số ống bận = số tác vụ đang chờ trong làn. Làn 96 với 51 tin thì về lý thuyết
đủ, nhưng luồng phải **chuẩn bị ctx/bind ảnh** xong mới đẩy được request ⇒ có lúc làn rỗng.

### 3.3 Lãng phí #3: burst (đo được nhưng tôi KHÔNG khuyến nghị)

Có 6 request có `HTTP status = 0` (bị huỷ giữa đường) trong `send400.har`. Tăng burst để lấp
6 ống sẽ làm tăng loại này, và **429** (đã ghi trong `console-1796119063831.log`:
`send inbox … max 35 000 ms`, `NO_TIMEOUT ×86`, `CANNOT RETRY ×195`). `send400` hiện **143/143
status 200, 0 lặp chat** ⇒ đường gửi đang sạch. **Đừng đánh đổi.**

---

## 4. Đường nhanh nhất còn lại: WebSocket không dính trần 6

Trần 6 kết nối là của **HTTP**, không áp cho WebSocket (1 kết nối, ghép kênh, đẩy bao nhiêu
khung cũng được). Đo trong repo:

| nguồn | gói | thời gian | tốc độ |
|---|---|---|---|
| `test123.har` (`_webSocketMessages`) | 2 832 | 25,7 s | **110 gói/s**, đỉnh 127 gói/s |
| `send1.har` | 95 | 16,0 s | 5,9 gói/s (socket chỉ vừa ấm) |

Khoảng cách giữa hai gói gửi trong `test123.har`: **p50 = 5 ms**. Nghĩa là **WebSocket không
phải nút cổ chai** — nút cổ chai là **ACK của Facebook** (p50 2 936 ms), và cái đó **không phụ
thuộc giao thức**.

Nói thẳng: **sửa HTTP/1.1 chỉ giúp phần "đẩy request đi"; nó không làm Facebook trả ACK nhanh hơn.**
Nên trần cuối cùng của mọi phương án gửi tin vẫn là ACK của FB.

---

## 5. Ba việc phải làm, xếp theo số đo

| # | việc | số đo chống lưng | lợi ích |
|---|---|---|---|
| 1 | **Đo `wait` mỗi lô** (`responseStart − requestStart`, đã có ở W124) | `wait` 374 ms → 1 071 ms giữa các ngày trên **cùng page** | biết ngay hôm nay trần là 16 tin/s hay 5,6 tin/s, không đoán |
| 2 | **Giữ làn = 6** (W124 đã làm) + **không để làn rỗng**: đẩy ctx/bind ảnh song song với gửi, không đẩy xong cả lô rồi mới gửi | `send.har` 4,3/6 ống · `send400` 5,1/5,6 | +37 % ở lô vừa, +9 % ở lô lớn |
| 3 | **Ưu tiên Socket cho lô lớn** (đã có, nhưng cần số: bao nhiêu % tin đi Socket) | Socket 110 gói/s vs HTTP 6 ống | đây là **con đường duy nhất vượt 10 tin/s** |

Việc #4 **không nên làm**: tăng làn > 6. Đo rồi: `blocked` 16 876 ms, `blocked_queueing` chỉ
2 ms ⇒ 100 % thời gian mất là **chờ ống**, không phải server.

---

## 6. Con số "trước đây" — trả lời thẳng

Câu "trước nhanh hơn nhiều" chỉ đúng **một phần**, và tôi đã đo lại toàn bộ:

| giai đoạn | giao thức | tốc độ đo được |
|---|---|---|
| 10-17 → 10-21 | h1.1 | 0,1 – 0,3 tin/s (`tinnhan`, `batmesss` — lô rỉ giọt 1 tin/lần) |
| **10-28** | **h2** | **10,7 tin/s** (`tinnhanthread`: 24 tin / 2,2 s) |
| 11-24 | h1.1 | 4,0 tin/s (`send`) |
| 12-01 | h1.1 | 5,1 tin/s (`send400`) · 7,2–7,9 tin/s (`send50`, `send100`) |

Trung bình: **h2 = 10,7 tin/s · h1.1 = 4,1 tin/s (cao nhất 7,9)**.

⇒ Nếu "trước" là **10-28** thì đúng: h2 nhanh **gấp 2,6 lần** h1.1 hiện nay, và **không có cách
nào lấy lại trên HTTP/1.1** — trần 6 ống là vật lý.
⇒ Nếu "trước" là **10-17 / 10-19** thì sai: lúc đó chỉ **0,1–0,3 tin/s**, chậm hơn bây giờ rất nhiều.

**Rút lại 2 con số cũ của tôi** (đã sửa trong `docs/GIAI-PHONG-LUOT.md` mục 9):
- `send` ghi "cùng bay max **51**" — sai, đúng là **7** (51 là tổng số lệnh, không phải cùng bay).
- `send400` ghi "cùng bay max **96**" — sai, đúng là **7** (96 là số làn cấu hình, không phải số đang bay thật).
- Ngoài ra `guicau.har` **không có lệnh gửi tin nào** (129 `fill_admin_name` + 155 `contents/facebook`)
  ⇒ con số "10,0 tin/s" của `guicau` trong bảng cũ **phải bỏ**, không được dùng làm mốc.

---

## 7. Bảng trả lời cuối

| câu hỏi | trả lời |
|---|---|
| HTTP/1.1 có trần không? | Có. **6 tin ÷ `wait`**. Hôm nay `wait` 1 071 ms ⇒ **5,6 tin/s**. |
| Có cứu được bằng cách tăng làn? | **Không.** 6 ống đã bận 89 % thời gian; tăng làn chỉ tăng `blocked` (16 876 ms). |
| Vậy tối đa bao nhiêu? | **≈ 16 tin/s nếu `wait` xuống 374 ms** (như `send100`). Ở `wait` 1 071 ms thì **5,6 tin/s**. |
| Làm sao chạm trần đó? | Đo `wait` (đã có W124) + không để làn rỗng (việc #2). |
| Muốn hơn nữa? | **Chỉ có Socket.** HTTP/1.1 không có đường nào khác. |
| Có lấy lại 100 % như h2? | **Không**, trừ khi edge trả lại h2 (script tự phát hiện và mở 96 làn khi thấy `h2`). |
