# Phục hồi ca "mất ACK" khi ACK về chậm — logic, lỗ hổng, và bản sửa v1.93.12

Tài liệu này trả lời đúng câu hỏi: *"ACK về chậm thì có cứu được không, logic đã kín chưa"* — kèm
những lỗ đã tìm ra và đã vá. Đối chiếu hợp đồng extension nằm ở
`docs/SEND-PATH-EXT-VS-SCRIPT.md`; số đo log nằm ở `docs/LOG-HAR-CROSSCHECK.md` và
`docs/LO-2119-DON-EXT.md`.

---

## 1. Trả lời ngắn

**Có cứu được — bằng 3 lớp, và lớp quan trọng nhất đã bị hở ở MỘT NỬA số đường gửi.**

| Lớp | Chạy khi nào | Điều kiện | Hành động | Có gửi thêm lệnh không? |
|---|---|---|---|---|
| **1. Nghe tiếp trong cửa sổ ACK** | ACK về **sau** hạn giữ slot (`ackWaitMs` 1,2–6 s) nhưng **trước** hết cửa sổ nghe (`ackListenMs` = 12 s) | gói `/ls_resp` tra đúng `request_id` của chính lần bắn | `classify(..., lateMode)` → `lateApply`: **ok** ⇒ `markDelivered('socket')`, huỷ mọi ý định bù (✅) · **rejected** ⇒ ghi "FB từ chối" + bù **1 lần** qua kênh khác | **KHÔNG** (chỉ đọc gói đã về) |
| **2. Kiểm chứng lịch sử** | hết 12 s mà im lặng thật (`mySilent`) ⇒ `scheduleSocketVerify` | đọc lại lịch sử 3–4 lần (cách 2/4/6 s) + đọc `snippet` hội thoại | thấy đúng tin ⇒ ✅ · **chứng minh vắng mặt** (hội thoại không đổi ≥ 14 s) ⇒ GỬI CỨU 1 lần qua Extension · còn lại ⇒ giữ ⚠ | **CHỈ** khi đã chứng minh vắng mặt (và chưa bị FB từ chối) |
| **3. Watchdog nền** | 90 s chưa có kết luận | `pendingBg` còn treo | chốt ⚠ "không rõ" để bảng TỔNG HỢP kết thúc, nhả khoá | KHÔNG |

Nguyên tắc xuyên suốt: **ACK muộn KHÔNG BAO GIỜ được dùng để bắn thêm.** Nó chỉ được dùng để
**chốt ✅** (hoặc ❌ khi FB nói dứt khoát "chưa đi"), tức chỉ có thể *giảm* số lần gửi, không thể
sinh tin trùng. Đây là lý do lớp 1 an toàn tuyệt đối về mặt chống lặp câu.

---

## 2. Dòng thời gian một lần bắn Socket (số thật trong code)

```
publish /ls_req  ──────────────────────────────────────────────────────────────►
│                    │                                    │
│  ackWaitMs         │  ackListenMs (12 000 ms)           │  (sau 12 s: entry bị xoá)
│  = clamp(p90×3,    │  giữ CHỖ NHẬN, không giữ GHẾ       │
│    1 200, 6 000)   │                                    │
▼                    ▼                                    ▼
ACK về ──► classify(ok/rejected) ──► chốt sổ ngay (giữ ghế tới đây)
│
└─ không có ACK trong ackWaitMs ──► ⚠ tạm + GIỮ entry tới 12 s
                                    │
                                    ├─ gói về trong 12 s ──► LỚP 1 (lateApply)
                                    └─ im lặng hết 12 s ──► LỚP 2 (kiểm chứng lịch sử)
```

Điểm dễ hiểu sai: `ackWaitMs` **chỉ** là hạn giữ GHẾ trong làn (tốc độ); `ackListenMs` là hạn giữ
CHỖ NHẬN (độ chắc chắn). Bắn-nhả (fire-and-forget) giải phóng ghế ở `ackWaitMs` nhưng chỗ nhận vẫn
sống tới 12 s — đó là lý do bắn-nhả không làm mất ACK.

---

## 3. Bốn lỗ hổng đã tìm ra (và đã vá ở v1.93.12)

### H1 — Đường **chờ ACK** (không bắn-nhả) VỨT gói muộn 🟠

`sendViaSocket` có hai đường:

* **bắn-nhả** (`ctx.sockFired`, dùng cho lô lớn): gọi `socketPublishSend(..., firedCb, { lateApply: onLateAck, … })` ⇒ có lớp 1.
* **chờ ACK** (lô nhỏ, làn bù ưu tiên, `isSocketRetryPass`, bù ảnh…): gọi `socketPublishSend(helper, pageId, gid, text, attFbIds)` — **thiếu hẳn `opts.lateApply`**.

Hệ quả kép: (a) không có `lateApply`; (b) nhánh xử lý gói muộn của đường này chỉ **đếm** rồi bỏ:

```js
// bản ≤ 1.93.11
if (!mySilent) {
  lateP.then((resp) => {
    sendDiag.sockLateAck++;          // đếm
    sendDiag.sockLateUnapplied++;    // …rồi VỨT. Tên bộ đếm chính là lời thú nhận.
  });
}
```

Tức: FB đã trả lời rõ ràng, script vẫn để chat ở ⚠, vẫn chạy lớp 2 (đọc lịch sử) và vẫn có thể
bắn cứu ⇒ đúng nguồn "bù oan ⇒ lặp câu" mà lớp 1 sinh ra để chặn.

**Đã sửa:**
* `socketPublishSend(..., null, { lateApply: onLateAck, onRejected: … })` ở đường chờ ACK.
* Nhánh muộn: `if (lateApply) classify(resp, true); else sockLateUnapplied++` — dùng lại đúng đường
  `classify(lateMode)` đã có, không viết logic phân xử thứ hai.

### H2 — ACK muộn = **rejected** trên đường chờ ACK: chuỗi bù bị chính khoá của mình chặn 🟡

Đường chờ ACK giữ `outboundLock[conv.id]` khi kết quả là `sent:'maybe'`. Khi gói muộn nói
**rejected** (FB khẳng định tin chưa đi), `onLateAck` xếp chuỗi bù ngay — nhưng `scheduleBuRetry`
thấy `outboundLock` ⇒ `acquireOutbound()` trả false ⇒ bù bị bỏ và bị ghi là *"đang chờ xác nhận
Socket"*, dù FB vừa nói rõ **chưa có tin nào đi**.

**Đã sửa:** `releaseOutbound(conv.id)` ngay trước `scheduleBuRetry` trong nhánh `rejected` của
`onLateAck` (idempotent với đường bắn-nhả — nơi khoá đã được nhả ở `finalizeSockBg`).

### H3 — `.catch` chốt Socket **nuốt** lý do lỗi 🟡

`settleAndFinalize(...).catch(() => { … })` không nhận tham số lỗi ⇒ mọi lỗi bất ngờ thành một ca
⚠ **không có một chữ nào trong log** (đây chính là cách `hasExt1545 is not defined` ẩn được qua
nhiều lô). **Đã sửa:** nhận `eSockFinal`, in `logFailGrouped(..., 'lỗi nội bộ khi chốt kết quả
Socket: <message> …')` + đếm `sendDiag.sockFinalizeErr`. Phán quyết **không đổi**: vẫn ⚠, vẫn
không bắn lại.

### H4 — `settle` trả `"maybe"` trong khi ACK muộn vừa chốt ✅ ⇒ 1 chat bị ghi CẢ ✅ LẪN ⚠ 🟡

`lateApply` chạy nền ngay khi gói muộn về, có thể **trước** khi `settleSocketResult` trả về. Khi đó
`sendViaSocket` vẫn trả `{sent:'maybe', noAck:true}` cho nơi gọi ⇒ nơi gọi đánh ⚠ **đè lên** ✅ vừa
ghi ⇒ lệch sổ (một chat nằm trong cả `okSocket` và `unsure`), và chat có thể bị đẩy vào danh sách
gửi tay dù FB đã xác nhận.

**Đã sửa:** trước khi trả kết quả của đường chờ ACK, nếu `deliveredIds[conv.id]` đã có ⇒ trả
`{ok:true, sendBy:'socket', sent:true}` (đúng sự thật đã được FB xác nhận).

---

## 4. Vì sao KHÔNG nới cửa sổ nghe lên 30 s (đã cân nhắc và từ chối)

Nghe lâu hơn chỉ tốn 1 entry nhỏ trong `PENDING_MESSAGES` (không giữ ghế làn), nên tưởng là "miễn
phí". Nhưng có một ràng buộc cứng trong chính repo:

> `BU_PROOF_NOT_BEFORE_MS` (cổng chứng minh vắng mặt trước khi bắn cứu) **phải đứng sau cửa sổ nghe
> + 1 s** — kiểm bằng test **A4** trong `tools/test-verify.mjs`.

Nâng cửa sổ nghe lên 30 s ⇒ cổng thành 31 s ⇒ **mọi ca được cứu chậm thêm ~17 s ở đuôi lô**, đúng
cái đuôi mà 1.93.4–1.93.11 vừa cắt (người dùng phản ánh "đoạn cuối dài quá"). Đổi lại lợi ích rất
nhỏ: các lô gần đây có `buckets ≥5 s = 0` (xem chú thích `ACK_HOLD_CEIL_MS`) — ca no-ACK là **im
lặng thật**, không phải ACK chậm. Vì vậy giữ 12 s và ghi lý do ngay cạnh `ackListenMsFor()`.

Muốn đổi về sau thì phải đổi **đồng thời**: `ackListenMsFor` + `BU_PROOF_NOT_BEFORE_MS` + test A4,
và chấp nhận đuôi dài hơn. Đó là quyết định về đánh đổi, không phải sửa lỗi.

---

## 5. Nghiệm thu sau khi chạy (đọc đúng 5 con số)

Dòng `🔔 CỬA SỔ NGHE ACK` (in cuối mỗi lượt) nay có thêm 2 số:

| Số | Kỳ vọng | Nếu sai thì nghĩa là |
|---|---|---|
| `ACK về MUỘN đã phân xử (trong đó ✅ x · FB từ chối y)` | > 0 ở lô có ACK chậm | 0 mãi ⇒ không có ca muộn nào (bình thường) hoặc entry bị xoá quá sớm |
| `áp dụng` | ≥ ✅ + từ chối | — |
| `muộn-không-payload` | nhỏ | gói về muộn mà không có `payload.step` (đếm riêng, không kết luận) |
| `bỏ-vì-thiếu-đường` (`sockLateUnapplied`) | **= 0** | > 0 ⇒ có lối gọi MỚI quên nối `lateApply` ⇒ đúng lỗi H1 tái sinh |
| `lỗi chốt Socket` (`sockFinalizeErr`) | **= 0** | > 0 ⇒ có exception trong `finalizeSockBg`; đọc dòng ⚠ ngay cạnh (đã in kèm tên lỗi) |

Thêm hai dòng của lớp 2 (đã có từ trước): `🔎 kiểm chứng: tin ĐÃ đến nơi (Socket chỉ mất ACK)` và
`🛟 … GỬI CỨU 1 lần qua Extension`.

---

## 6. Test chống tái phát

`npm test` (dependency-free, chạy trong CI) có nhóm **I1–I7** cho đúng các lỗi này — mỗi test đều
**đã được kiểm là FAIL trên bản 1.93.11** (mutation check), nên không phải test hình thức:

| Test | Bắt được gì |
|---|---|
| I1 | `hasExt1545` dùng ngoài khối khai báo (quét ngoặc nhọn giữa chỗ khai và chỗ dùng; bộ đếm xuống âm ⇒ ngoài phạm vi) |
| I2 + I7 | `waitForSocketSynced` không còn coi "chưa có socket" là "chết" **và chạy đúng hành vi** (chờ tới khi socket xuất hiện; socket chết ⇒ trả ngay; page không bao giờ có socket ⇒ có van 4 s) |
| I3 | đường chờ ACK có `lateApply` + `onRejected`; gói muộn được `classify(..., true)` (áp dụng, không chỉ đếm); ACK muộn = rejected nhả khoá trước khi bù; không trả "maybe" khi đã chốt ✅ |
| I4 | `BATCH_GET_GLOBAL_ID` 30 s, `MAKE_MESSENGER_LINK` không còn 5 s |
| I5 | `message` form-encoded không lọt literal `"undefined"` |
| I6 | `.catch` chốt Socket in lý do |

Kiểm tra phạm vi biến toàn file (công cụ đã dùng để tìm `hasExt1545`, cần `acorn`):

```bash
npm i --prefix /tmp/tools acorn acorn-walk
node /tmp/tools/scopecheck2.mjs scripts/pancake-send-lite.user.js   # kỳ vọng: "0 ca."
```

---

## 7. Rủi ro còn lại (đã biết, không giấu)

1. **ACK về sau 12 s** ⇒ entry đã bị xoá (app cũng xoá ở 30 s) ⇒ chỉ còn lớp 2. Nếu lịch sử chưa
   kịp hiện tin (server trễ vài giây) thì ca đó giữ ⚠ tới watchdog. Đây là đánh đổi có chủ ý ở §4.
2. **Lớp 2 có thể bỏ sót** khi lịch sử chỉ trả 25 tin cũ nhất của thread dài — code đã nhận biết
   (`histTruncatedOld`) và chuyển sang kiểm bằng `snippet`, nhưng vẫn có thể 'unknown' ⇒ giữ ⚠.
3. **Không có lớp nào bắn lại khi chưa chứng minh vắng mặt** — kể cả khi người dùng thấy "chắc chắn
   chưa đi". Đây là lựa chọn chống lặp câu (đắt hơn nhiều so với một ca ⚠).
