# Giải phóng trạng thái lượt cũ — 1.93.18-W200.133

**Yêu cầu:** "mỗi lượt gửi xong thì sẽ giải phóng hết tất cả dữ liệu cũ tránh gây lỗi ảnh hưởng lượt sau".

**Bản vá:** `scripts/pancake-send-lite.user.js` — thêm **một** hàm `releaseRunCarryover(where)`
và **hai** điểm gọi. Không thêm lệnh gửi nào, không đổi phán quyết ✅/❌/⚠ của bất kỳ chat nào.

---

## 1. Vì sao phải làm cơ chế này, không phải "thêm vài dòng reset"

Đếm trong chính file: **303 khai báo cấp module**; khối reset đầu lượt cũ (`logAllReset()` …
`render()`, @13591–13760) dọn **47 sổ**; còn **80 biến khai trước nó không được chạm tới**.

Trong 80 biến đó, phần lớn là hằng số/cache phải giữ. Nhưng **20 nhóm** là *trạng thái sống*
quyết định lượt sau đi kênh nào và nhanh hay chậm. Ba cái nguy hiểm nhất, đo trên chính mã:

| Biến | Dòng | Vì sao nguy hiểm |
|---|---|---|
| `sockRoute` | L7802 | **Không có lệnh xoá, không TTL.** `pageSocketUsable()` trả `false` khi `lostSock ≥ 2` ⇒ page bị né Socket **vĩnh viễn**. Hiện `lostSock` chỉ tăng từ hook test nên ngòi đã bị tháo — nhưng đó là may, không phải thiết kế. |
| `socketLaneFloor` | L7470 | Chú thích cũ ghi thẳng *"cầu dao giữ tới hết phiên"*. Log 16:52 (7 073 chat) chốt `Socket/page limits cuối [16×1]` ⇒ cả lô sau chạy **1/24 cấu hình**. |
| `convCtxCache` | L2755 | Cache `{ad_clicks, gid, fetched}` theo convId, **không có đường xoá nào trong file**. Chứa cờ `ctx-7-days` và global_id ⇒ lượt sau dùng lại phán đoán của lượt trước. |

Danh sách đầy đủ 20 nhóm (kèm lý do từng cái) nằm ngay trong khối chú thích của
`releaseRunCarryover()` — để lần sau không ai phải suy luận lại.

---

## 2. Cơ chế

```
releaseRunCarryover(where)     // ~40 dòng code, mọi nhóm đi qua wipe() có try/catch riêng
   ├── ① sockRoute                 (né Socket vĩnh viễn)
   ├── ②③④⑤ pageAckDeadAt / pageAckTimeoutRun / pageAckDeadProbeAt / pageLastAckWait
   ├── ⑥ socketPageLaneCtl.fastOk/slowAck/noAckStreak
   ├── ⑦ socketLaneFloor → SOCKET_LANE_MIN   (TÔN TRỌNG sàn người dùng đặt)
   ├── ⑧ extSendCtl (openUntil/openStreak/timeoutStreak/fastStreak; GIỮ latSamples)
   ├── ⑨ extSendLane → BUS_PARALLEL_EXT
   ├── ⑩⑪⑫ gidBreaker / extTry1545 / apiBlockedPages  (3 cầu dao "đóng rồi không mở")
   ├── ⑬ channelHints (+ HUỶ timer ghi trễ 400 ms)
   ├── ⑭ pageBlockStreak / apiThreadBlockStreak
   ├── ⑮ ctx7Retried / buLateRetryCount
   ├── ⑯ uncertainReasonById / extMsgIdByConv
   ├── ⑰ convCtxCache   ⑱ touchIdsByPage   ⑳ preBoundFbIds
   └── ⑲ docIdStats / extLateStats / gidExtCtl / gidHttpCtl.coolUntil / batchSeedConv
          / socketNoAckStreak / socketLastPublishAt / updatedGidConvSet / lastBgConvById
          / ackLatSorted + ackLatPctCache
```

**Hai điểm gọi — cần cả hai, và đây là lý do:**

| Điểm | Vị trí | Vì sao cần |
|---|---|---|
| Đầu lượt | trong `sendToAll`, ngay sau khối reset cũ, **trước** `warmUpSockets`/`BATCH_GET_GLOBAL_ID` | Lượt trước có thể bị F5 / đóng tab / bấm Dừng ⇒ **không bao giờ chạy được bước dọn cuối**. Đầu lượt là chỗ duy nhất bảo đảm "lượt mới luôn bắt đầu từ 0". |
| Xong lượt | cuối `updateBatchSummaryUI()`, **sau khi** `flushBatchSummaryUI()` đã in bảng TỔNG HỢP | Để trạng thái không nằm lại khi người dùng không chạy lượt kế tiếp. Đặt **sau** bước in để không làm sai một con số nào trong báo cáo. **Có cổng "1 lần/lượt"** (`runCarryoverDoneSeq`) và chỉ chạy khi **thật sự xong**: `loopFinished` + `pending === 0` (hết cả kiểm chứng nền) hoặc `stopRequested`. |

Cả hai lời gọi đều bọc `try/catch` riêng, và mỗi nhóm đi qua `wipe()` có `try/catch` riêng ⇒
một nhóm lỗi không chặn nhóm khác, và dọn dẹp không bao giờ làm hỏng lượt gửi.

---

## 3. CỐ Ý **KHÔNG** dọn (xoá là đổi hành vi hoặc mất tin)

| Giữ | Vì sao |
|---|---|
| `deliveredIds`, `finalFailedIds`, `uncertainIds`, `manualResendList/Ids/ById`, `pendingBg`, `sockVerifyPending`… | Sổ phán xử. Đã được dọn đúng ở khối @13591; dọn thêm **sau** khi chốt bảng sẽ làm sai số và có thể mở đường gửi lặp. |
| `state.sentIds` / `SSB_SENT_IDS` | "Chat đã gửi" **phải** sống qua lượt — đó chính là tính năng chống gửi trùng. Đã có luật dọn riêng cuối `sendToAll`. |
| `persistentGidMap`, `fbMsgCache`, `socketWarmPromises`, `socketReconnectPromises`, `batchGidPromises`, `batchGidFetchedPages`, `docPreloadSent/EverSent`, `docSeedPages`, `nameSearchEnabled`, `syncThreadIdTried` | Cache/promise **CHỈ ĐỌC**, có trần hoặc có TTL. Xoá chỉ làm lượt sau dò lại từ đầu (chậm hơn), không an toàn hơn. |
| `ackLatRing` | Giữ qua lượt là **cố ý**: `LANE_CARRY_CLAMP` (@13621) dùng p95 lượt trước để quyết định hạ làn đầu lượt. Xoá là mất chốt an toàn đó. |
| `extSendCtl.latSamples` | Độ trễ **thật** của Extension (trần 24 mẫu) nuôi `extTimeoutMs()`; xoá làm hạn chờ tụt về sàn 2,5 s oan. |
| `socketFloorUserSet` | Sàn do người dùng đặt bằng `__botfakeSetSockPageFloor__` phải được tôn trọng. |

---

## 4. Nghiệm thu

`npm test` → **601/601 ✓** (thêm **54** kịch bản; trước bản vá là 547).

Test **chạy thật** hàm `releaseRunCarryover()` được trích nguyên văn từ userscript, trên một
bộ trạng thái đã được "làm bẩn" (page `lostSock=3`, ACK chết, sàn tụt 16, Ext đang nghỉ 45 s,
3 cầu dao đã đóng, 1 chat đã "thắng" Ext trong `channelHints`…), rồi đọc lại **từng biến**.

Kiểm chứng test không "xanh rỗng" bằng **mutation** (sửa nguồn rồi chạy lại, đều ĐỎ đúng chỗ):

| Mutation | Kết quả |
|---|---|
| bỏ dọn `sockRoute` | ✗ 2/600 đỏ |
| bỏ lời gọi **cuối lượt** | ✗ 2/600 đỏ |
| xoá `ackLatRing` (thứ cố ý giữ) | ✗ 2/600 đỏ |
| bỏ huỷ timer `channelHints` | ✗ 1/601 đỏ |

`npm run check` ✓. `scripts/pancake-send-stable.user.js` **không bị chạm** (đối chiếu md5 với
bản trên origin: giống hệt) — `npm run check:stable` vẫn đỏ **có chủ ý** vì stable đứng ở bản base
cũ, và `@version` của stable chỉ được so BASE trong `tools/test-verify.mjs`.

---

## 5. Số đo cần đọc ở log lô sau

Mỗi lượt phải có **đúng 2 dòng** `🧼 Giải phóng lượt cũ` — một `(đầu lượt)`, một `(xong lượt)`
hoặc `(dừng lượt)`. Dòng chỉ dài ~35 ký tự: `🧼 Giải phóng lượt cũ (xong lượt): 32 sổ`.

> **Sửa lỗi W131 (log 18:12):** bản W131 gọi thẳng ở `updateBatchSummaryUI()` nên **mỗi lần bảng
> tổng hợp vẽ lại** (mỗi ca ⚠→✅) là một dòng 🧼 ⇒ **22 dòng "cuối lượt"** cho cùng một lô 739 chat,
> và lần dọn đầu tiên nổ khi còn **11 ca đang kiểm chứng nền**. Nay có cổng `runCarryoverDoneSeq`
> (1 lần/lượt) + điều kiện `pending === 0` thay cho `pendingSend === 0`.

Kiểm tiếp:

1. **Lượt 2 không thừa kế:** `🧭 Chẩn đoán globalId` của lượt 2 phải có `ACK p50/p90` tính từ mẫu
   của **chính lượt 2** (không phải số của lượt 1), và `chọn kênh: … Socket bị né` = **0**.
2. **Sàn làn không dính:** dòng `🌊 WAVE … Socket/page cap` của lượt 2 phải bắt đầu ở `64–256`
   (trừ khi người dùng tự đặt sàn — khi đó log ghi `(sàn tự đặt)`).
3. **Ext không khởi đầu trong trạng thái nghỉ:** 15 giây đầu lượt 2 **không** có
   `🧯 Extension … tạm ngừng bắn Ext`.
4. **Không đổi tỉ lệ gửi:** ✅/⚠/❌ của lượt 2 phải tương đương lượt 1 cùng quy mô — nếu ✅ **giảm**
   thì phải xem ngay, vì mọi thứ bị xoá đều là bộ nhớ *để dành*, không phải bộ nhớ *đã gửi*.

---

## 6. W200.132 — sửa hồi quy "gửi sót và gửi chậm" của W130/W131

Người dùng chạy W131 rồi báo: *"bản này ảnh hưởng tới đường gửi, gửi sót và gửi chậm"*.
**Đúng.** Lỗi nằm ở **luật dọn**, không phải ở ý tưởng dọn: W130/W131 xoá chung hai loại
trạng thái khác hẳn nhau về bản chất.

| Loại | Ví dụ | Đúng phải |
|---|---|---|
| **Bộ đếm TRONG LƯỢT** — chỉ có nghĩa trong một lô | `socketPageLaneCtl.fastOk`, `pageBlockStreak`, `ctx7Retried`, `buLateRetryCount`, `docIdStats`, `touchIdsByPage` | **XOÁ** mỗi lượt |
| **Kiến thức về ĐƯỜNG TRUYỀN** — là kết quả đo, còn giá trị tới khi đường truyền đổi | `ackLatRing/Sorted`, `sockRoute.lostSock`, `pageAckDeadAt`, `socketLaneFloor`, `channelHints`, `convCtxCache` (phần tốt), `preBoundFbIds`, `extMsgIdByConv` | **GIỮ** (đã có TTL/đường tự hồi riêng) |

### 6.1 Ba chỗ hỏng, kèm số đo

**(A) `ackLatSorted` bị xoá nhưng `ackLatRing` được giữ — đây là chỗ chậm 2,0×.**

```js
// W131 xoá:  ackLatSorted.length = 0;  ackLatPctCache = null;
// W131 giữ:  ackLatRing        (vì LANE_CARRY_CLAMP cần p95 lượt trước)
```

`sockAckP90()` đọc `latencyPctFromSorted()`, tức đọc `ackLatSorted` — **mảng vừa bị xoá**.
Nhưng nó chỉ rơi vào nhánh "chưa đủ mẫu ⇒ 3 000 ms" khi `ackLatRing.length < 20`; ring thì
vẫn đủ 1 000 mẫu ⇒ hàm trả **0**. Đo bằng cách trích nguyên văn các hàm thật từ userscript:

```
[trước khi dọn] p90 = 988 ms → hạn GIỮ SLOT = 2 964 ms
[sau khi dọn W131] p90 = 0   → hạn GIỮ SLOT = 6 000 ms     ← ACK_HOLD_MIN_MS
⇒ mỗi slot giữ lâu hơn 2,0× ⇒ phát lệnh chậm đi ~2,0×
⇒ p95 = 0 (giả) nên rampAllowed() = true ⇒ làn leo 384 BẤT CHẤP p95 thật
```

Slot là **mẫu số của tốc độ**. Và `rampAllowed()` thấy `p95 = 0` nên cho nới làn vô điều
kiện — đúng cái bẫy mà chú thích `@7685` đã ghi: p95 cao mà vẫn nới làn ⇒ dồn ACK ⇒ sập lô.
Ca ACK về muộn hơn hạn chờ bị chấm `noack` → kiểm chứng nền → không kịp trả lời trước khi
chốt bảng ⇒ **⚠ "không rõ"** — đúng hình dạng "gửi sót" người dùng thấy.

> Trạng thái đó là **nửa vời**: xoá mảng dùng để tính phân vị mà giữ cửa sổ mẫu. Hoặc giữ cả
> hai, hoặc xoá cả hai. W132 **giữ cả hai** — mẫu ACK là độ trễ của *kênh*, không phải phán
> quyết của chat nào, nên không có lý do gì để nó "của lượt trước".

**(B) `socketLaneFloor` bị kéo về 64 ở mọi lượt.** Sàn này chỉ bị hạ bởi cầu dao no-ACK
(25 ca liên tiếp) — tức *bằng chứng kênh ACK đang chết*. Ép về 64 đầu lượt = bắn lại đúng
25 ca no-ACK đầu tiên để **học lại điều vừa biết**. W132: `p95` khoẻ (≤ 2 200 ms) ⇒ hạ sàn cũ
về 64 như W130 muốn; `p95` xấu ⇒ **giữ** sàn và ghi log. Sàn do người dùng đặt vẫn tuyệt đối
không bị đụng.

**(C) `convCtxCache` bị xoá sạch.** Lượt sau `ensureConvCtx()` phải gọi lại `/messages`
(~150–800 ms/chat qua `ctxFetchLane` 48 làn) cho những chat **vừa gửi xong**. W132 chỉ xoá
entry **hỏng**: chưa `fetched`, còn `inflight` (promise của lượt cũ — giữ là treo), hoặc có
`httpState`/`httpError` (429/5xx).

Thêm ba chỗ cùng loại: **(D)** `channelHints` — xoá là mất ký ức "chat này đi Ext thì nhanh",
lô nhỏ quay lại dò Socket `getBusinessWSContext + sendInitMessages` (~3 s); **(E)**
`preBoundFbIds` (TTL 180 s, xoá sau lần dùng đầu) và `extMsgIdByConv` (nguồn id **duy nhất**
cho `rescue_mode_inbox` lấy tin từ FB về) — xoá là bỏ đúng thứ đang chống sót; **(F)**
`gidHttpCtl.coolUntil` — đặt 0 khi đang trong cơn 429 ⇒ đâm tiếp vào API đang chặn.

### 6.2 Sửa cổng "cuối lượt" của W131

W131 đòi `cEnd.pending === 0`, tức **cả kiểm chứng nền xong**, trong khi `markSendIdleIfSettled()`
chỉ chờ `pendingSend`. Ca ⚠/kiểm chứng hàng trăm giây ⇒ `pending > 0` suốt ⇒ **cổng không bao
giờ chạy** ⇒ phần lớn lô không có dòng 🧼 "xong lượt" (trái yêu cầu). Ngược lại ở lô lớn,
`pending` chạm 0 trong khoảnh khắc giữa hai đợt kiểm chứng ⇒ dọn **sớm** ⇒ ACK muộn về sau khi
đã dọn ⇒ chấm sai ⇒ ⚠ oan.

W132: thứ chặn dọn phải là thứ **đang chạy thật** — `pendingSend === 0` **và**
`tailBusy = pendingBg > 0 || buRetryTimer rỗng === false || sendLanesBusy()`. Bấm **Dừng** thì
dọn ngay (người dùng muốn dừng, không chờ đuôi).

### 6.3 Log: đúng 1 dòng/lượt, và số in ra là số thật

```
🧼 Giải phóng lượt cũ (xong lượt): 20 dọn · 9 giữ
🧼 Giải phóng lượt cũ (xong lượt): 20 dọn · 9 giữ · sàn 32→64
```

Lượt chạy trọn vẹn in **một** dòng ở cuối. Lượt kế tiếp gọi lại ở đầu (phòng F5/bấm Dừng) với
`quiet = true` khi biết chắc lượt trước đã dọn (`runCarryoverDoneSeq === runSeq - 1`) ⇒ **không
in thêm dòng rỗng**. Số đầu là số nhóm **thực sự đã chạy** (W131 in hằng số `32` vì `wipe()`
đếm cả nhóm rỗng), số sau là số sổ **giữ lại**.

### 6.4 Nghiệm thu

| Kiểm tra | Kết quả |
|---|---|
| `npm test` | **605/605 ✓** (thêm 1 kịch bản: `quiet` ⇒ 1 dòng 🧼) |
| `npm run check` | ✓ |
| `npm run check:stable` | ✗ **đúng chủ ý** (stable không bị chạm) |
| Mutation — xoá lại `ackLatSorted` | ✗ **4/605 đỏ** |
| Mutation — bỏ cổng `p95` khi hạ sàn | ✗ 1/605 đỏ |
| Mutation — xoá cả `convCtxCache` (kể cả entry tốt) | ✗ 1/605 đỏ |
| Mutation — trả cổng cuối lượt về `pending === 0` | ✗ 2/605 đỏ |
| Mutation — xoá `channelHints` | ✗ 2/605 đỏ |
| Mutation — bỏ cờ `quiet` | ✗ 1/605 đỏ |

### 6.5 Đọc gì ở log lô sau để biết đã hết sót/chậm

1. `🧭 … ACK p50/p90` của lượt **2** phải là số **thật** (không phải `0`) — nếu ra `0` thì
   phân vị lại bị xoá: dừng lại đọc mục 6.1(A).
2. Dòng `🔔 CỬA SỔ NGHE ACK: giữ slot …ms` của lượt 2 phải ≈ `3 × p90 lượt trước`, **không**
   phải 6 000 ms (6 000 = dấu hiệu p90 đang bị đọc thành 0).
3. `📡 SOCKET … bỏ nới lane N lần` phải > 0 khi p95 cao — `0` nghĩa là `p95` đang bằng 0 giả.
4. `🧼` xuất hiện **đúng 1 dòng** cho mỗi lượt (kể cả khi chạy liền nhiều lô nhỏ).

---

## 7. Đo tốc độ từ file HAR — `tools/har-latency.mjs`

**Rút gọn HAR trước khi gửi/đọc — `tools/har-slim.mjs`** (mới): giữ đúng các trường cần đo
(host, giao thức qua pseudo-header, `blocked`/`wait`/`receive`, status, thân body đã lọc) và
xuất **JSONL 1 dòng/request**. Đo được: `send400.har` **17,2 MB → 210 KB** (584 dòng).

```
node tools/har-slim.mjs send400.har --only messages --out send400-slim.jsonl
```

Dùng khi cần gửi HAR cho người khác đọc, hoặc khi HAR 18 MB không mở nổi.
Không dùng `har-slim` để kết luận tốc độ — việc đó là của `har-latency`.

Câu hỏi cần trả lời mỗi khi người dùng báo chậm: **chậm vì phản hồi server, hay vì máy tự
chờ?** Hai nguyên nhân dẫn tới hai cách sửa khác hẳn nhau, nên tách bằng số trước khi sửa.

```bash
node tools/har-latency.mjs test123.har          # báo cáo đầy đủ
node tools/har-latency.mjs test123.har --only messages --top 5
```

Ba nhóm số (đọc mục 1 trước, nó quyết định mọi thứ):

1. **Chia nguồn gốc thời gian** — `Σ wait` (chờ server) · `gaps` (không có lệnh nào đang bay)
   · `blocked` (trình duyệt xếp hàng). `gaps` cao ⇒ phía máy tự bỏ thời gian ra (nhịp wave,
   chờ ACK, chờ lane) ⇒ tăng làn/bỏ nhịp mới nhanh; server **không** phải thủ phạm.
2. **Phản hồi theo endpoint** — p50/p90/max của `wait`, xếp theo *tổng* thời gian chờ.
3. **Độ song song** — p50/p90/max số lệnh đang bay. p50 = 1 ⇒ tuần tự hoá, thêm làn vô nghĩa.

Ví dụ trên HAR có sẵn trong repo (đo thật, không suy đoán):

| File | wait server | gaps (máy tự chờ) | song song p50/max | Kết luận |
|---|---|---|---|---|
| `guianh1.har` | 3,8 s **9,3 %** | **37,9 s 91,5 %** | 2 / 7 | server nhanh (p50 66 ms) — **máy chờ** |
| `batmesss.har` | **125,5 s 85,5 %** | 50,3 s 34,3 % | 3 / 15 | server chậm thật (p90 1,0 s, max 6,6 s) |

⇒ Cùng là "chậm" nhưng hai nguyên nhân trái ngược. **Phải đo trước khi sửa.**

---

## 8. W200.133 — vì sao "1–2 ngày nay tự nhiên gửi chậm hẳn": 429 ở khâu bind ảnh

Nguồn: **một log thật** (lô 1916 chat, 75,3 s) + console của cùng lượt. Không suy đoán.

### 8.1 Ba con số chỉ thẳng vào nút cổ chai

```
[13:53:33] ⚡ PHÁT 1916 lệnh / 75.3s = 25.44/giây · đuôi xác nhận 25.3s
[13:53:33] 📷 bind fbId: 2 226 ca · TB 2 915 ms/ca · max 8 482 ms · lỗi 0
[13:53:33] 🧷 PRE-BIND ẢNH: 3832 lần bind ngoài slot · tường 53 079 ms
[13:53:33] 🧭 dò gid 418 ca · TB 5 383 ms (lượt 2: 139 ca / TB 14 136 ms) · Ext p90 0ms → timeout 7000ms
console  : POST /contents/facebook?is_reusable=false&async=false  429 (Too Many Requests)  × rất nhiều
```

**Tường PRE-BIND 53 079 ms trong một lô 75 300 ms** — 70 % thời gian lô nằm ở khâu chuẩn bị ảnh,
không phải ở khâu gửi. Mỗi ca bind 2,9 s (cá biệt 8,5 s) vì endpoint trả **429**.

### 8.2 Nguyên nhân gốc trong mã

`photoUploadLane = makeLane(PHOTO_UPLOAD_LANE)` — **làn phẳng 192, không `setLimit`**:

- không có `coolUntil` ⇒ 192 luồng cùng bị 429, cùng ngủ riêng, cùng lao lại;
- `retryAfterMs(res, 350*attempt)` cho ngủ tới **15 000 ms** ⇒ một luồng ngủ 15 s trong khi 191
  luồng khác vẫn đập, nên "nghỉ" không có tác dụng điều tiết;
- 429 **không được đếm ở bất kỳ đâu** ⇒ không thể nghiệm thu, chỉ thấy trong console.

So sánh: đường dò globalId đã có `gidHttpCtl` (nghỉ chung + co làn) từ lâu. Đường ảnh thì chưa.

### 8.3 Ba bản sửa

| # | Sửa | Chỗ | Trước | Sau |
|---|---|---|---|---|
| 1 | Làn ảnh thành **làn thích ứng** `makeAdaptiveLane(192, 16, 192)` | `photoUploadLane` | phẳng 192 | co được, sàn 16, trần giữ 192 |
| 2 | **Bộ điều tiết 429** dùng chung: `photoUpCtl { coolUntil, backoff, bad429N }` + `waitPhotoUpCooldown()` trước mỗi lần thử + `notePhotoUpResult()` | chỗ bind ảnh | không có | 429 ⇒ nghỉ chung (tối đa 4 000 ms/lần, backoff ×6) + co làn ÷2; 8 ca nhanh ⇒ hồi +8 |
| 3 | `extTimeoutMs()`: **chưa có mẫu ⇒ 2 500 ms**, không phải 7 000 | `extTimeoutMs` | `p90 > 0 ? p90*3 : 7000` | `!(p90>0) → 2 500` |

Sửa thêm một **lỗi đếm**: `waveDiag.preBindN++` bị cộng ở **hai chỗ** (`ensurePreBind` @5635 và
`bindPhotoForConv` @5667) ⇒ log in `3832 lần` cho lô **1916** chat, luôn gấp đôi. Bỏ dòng ở
`ensurePreBind`; nay cộng đúng **một lần** ở chỗ bind thật.

### 8.4 Vì sao KHÔNG sửa những chỗ còn lại

| Ứng viên | Số đo phản bác |
|---|---|
| Nới `ACK_HOLD_CEIL_MS` 6 000 (p90 8 108) | 265 ca hết hạn, **265/265 về muộn đều là "FB từ chối", 0 ca cứu được ✅** ⇒ nới trần chỉ giữ slot lâu hơn, không đổi kết quả một ca nào (đúng chú thích v1.92.63 đã ghi). |
| Tăng làn Socket | `Socket/page limits cuối [256×1]` — **đã ở trần**, tăng nữa vô nghĩa. |
| Sửa `rampAllowed()` | `bỏ nới lane 0 lần` ⇒ cổng đó **không hề được gọi** (`fastAckMs` 2 502 ms, gần như không ca ACK nhanh ⇒ `fastOk` không đạt 20). Vấn đề không nằm ở ngưỡng. |
| Cắt pacing | Đã có `PHÁT 25,44/giây` với đuôi 25,3 s; nút cổ chai là bind ảnh, không phải nhịp phát. |

### 8.5 Nghiệm thu

```
npm test          ✓ 634/634 (thêm 29 kịch bản W133)
npm run check     ✓
check:stable      ✗  (đúng chủ ý — scripts/pancake-send-stable.user.js không đụng)
mutation ×7       ĐỎ 100 % (co làn · coolUntil · ext nguội · đếm preBindN · chờ cooldown · làn phẳng · hồi làn khi chậm)
```

Test W133 chạy **thật** `notePhotoUpResult` và `extTimeoutMs` (không chỉ so regex): 192→96→48→…→16 khi
429 liên tiếp, 16→24 khi 8 ca nhanh, **không** hồi khi ca chậm >4 s, lỗi 400 **không** co làn.

### 8.6 Số đo cần đọc ở lô sau

Dòng `📷 bind fbId` nay có thêm đuôi:

```
📷 bind fbId: N ca · TB X ms/ca · max Y ms · lỗi Z · 429×K · nghỉ T ms · làn 192→L
```

- `429×0` ⇒ server khoẻ, bộ điều tiết không phải can thiệp.
- `429×K > 0` **và** `L < 192` ⇒ cơ chế đã hoạt động. Nếu `K > 0` mà `L = 192` ⇒ làn không co được (lỗi).
- So với bản W132 cùng cỡ lô: **`TB bind` phải tụt từ 2 915 ms**, **`tường PRE-BIND` tụt từ 53 079 ms**,
  **`🧷 PRE-BIND ẢNH: N` phải bằng đúng số chat có ảnh** (hết gấp đôi), **`dò gid lượt 2` TB tụt từ 14 136 ms**.

---

## 9. W200.124 — vì sao gửi chậm: **edge trả HTTP/1.1**, không phải Pancake chậm

### 9.1 Số đo (5 HAR + console log ngày 2026-12-01, đo bằng DevTools, không suy đoán)

| file | ngày | n gửi | kết nối TCP | `blocked` p50 | `wait` p50 | cùng bay max | giao thức | IP |
|---|---|---|---|---|---|---|---|---|
| tinnhanthread | 10-28 | 24 | **1** | **2 ms** | — | 19 | h2 | 203.171.22.30 |
| send50 | 12-01 11:21 | 4 | 4 | 5 ms | 448 ms | 4 | h1.1 | 113.20.119.41 |
| send100 | 12-01 | 5 | 5 | 3 ms | 374 ms | 5 | h1.1 | — |
| send | 11-24 | 51 | 9 | **16 676 ms** | 944 ms | 7 | h1.1 | 113.20.119.x |
| send400 | 12-01 10:40 | 143 | **6** | **16 876 ms** | 1 071 ms | **7** | h1.1 | 203.205.11.134 |

Dấu hiệu phân biệt (HAR của Chrome **không ghi** `httpVersion`): header `Connection` /
`Transfer-Encoding` **bị cấm trong HTTP/2** ⇒ có mặt = HTTP/1.1, vắng cả hai = HTTP/2.
`203.205.11.134` xuất hiện ở **cả hai** (10-17 h2, 12-01 h1.1) ⇒ **cùng server, khác giao thức**.

> **SỬA LẠI (2026-11-11):** kết luận "không phải Pancake hạ cấp" ở trên là **SAI**. Đo lại toàn bộ
> 25 HAR bằng **pseudo-header `:authority`** (chỉ HTTP/2 mới có) cho thấy `pancake.vn` **từng trả
> h2** (10-17 → 11-14) rồi **hạ xuống h1.1** (11-24 → 12-01) trên **cùng các IP**
> `203.171.22.30` / `203.205.11.134` / `113.20.119.29`, trong khi `content.pancake.vn` **vẫn h2**.
> Chi tiết: `docs/DOI-SOAT-0.5.62.md` §4 và §6.

### 9.2 Cơ chế

`blocked` = thời gian request **xếp hàng trong Chrome**, chưa hề gửi đi.
`wait` = thời gian **server** thật xử lý.

```
blocked ≈ (số làn ÷ 6) × wait        # 6 = trần kết nối/cùng host của Chrome với HTTP/1.1
send400 : 96 ÷ 6 = 16 lượt × 1 071 ms ≈ 17 136 ms   |  đo được 16 875 ms
send    : 51 ÷ 6 = 8,5     × 944 ms   ≈ 8 024 ms   |  đo được 16 675 ms (9 kết nối, kèm 429 + thử lại)
```

⇒ **Pancake không chậm** (server ~1 000 ms). Chậm là do script mở **96 làn** trong khi
Chrome chỉ có **6 ống**. Tăng làn trên 6 với HTTP/1.1: **không nhanh hơn**, chỉ tăng `blocked`.

Đổi DNS `8.8.8.8` **không cứu được** (đã thử): chọn giao thức là của edge/CDN, không phải DNS.

### 9.3 Bản vá (điều tiết, không thêm đường gửi)

| thành phần | việc |
|---|---|
| `HTTP1_MAX_CONNECTIONS = 6` | hằng trần kết nối HTTP/1.1 |
| `apiProtoCtl` | đếm mẫu h2 / h1.1, `blocked` TB/max, `wait` TB |
| `noteApiProtocol()` | đọc `nextHopProtocol` + `startTime/requestStart/responseStart` từ **Resource Timing** — đúng ba trường HAR thiếu |
| `applyApiProtoCap()` | ≥ 8 mẫu: h1.1 trội ⇒ `apiSendLane.setLimit(6)`; h2 trội ⇒ mở về 96 |
| `makeLane().setLimit/getLimit` | trần động, mặc định = `parallel` ⇒ hành vi cũ giữ nguyên 100 % |
| dòng `🔌 GIAO THỨC` | in giao thức, `blocked` TB/max, `server` TB, làn hiện tại |

Chỉ đổi **số làn**, không đổi thứ tự kênh, không đổi phán quyết ✅/❌/⚠ của bất kỳ chat nào.

### 9.4 Cách đọc dòng log nghiệm thu

```
🔌 GIAO THỨC: h2 0 · http/1.1 143 · blocked TB/max 3 210/16 875ms · server TB 1 013ms · làn API 6 (kẹp 6) · trần h1.1 6
```

| thấy gì | nghĩa |
|---|---|
| `http/1.1` trội + `làn API 6 (kẹp 6)` | bản vá **đã bắt đúng**; `blocked max` phải tụt mạnh so với 16 875 ms |
| `h2` trội + `làn API 96` | edge đã trả h2 ⇒ **không kẹp**, giữ tốc độ tối đa (đúng) |
| `chưa có mẫu` / `kẹp 0` | chưa đủ 8 request ⇒ chưa kết luận, vẫn 96 làn (không bóp oan) |
| `server TB` lớn (≫ 1 000 ms) | lúc đó mới là **Pancake chậm thật** — khác hẳn `blocked` lớn |

### 9.5 Sửa lại con số cũ (đo lại ngày 2026-11-11)

| chỗ | ghi cũ | **đúng** | vì sao sai |
|---|---|---|---|
| bảng 9.1 dòng `send` | cùng bay max **51** | **7** | 51 là *tổng số lệnh*, không phải số đang bay |
| bảng 9.1 dòng `send400` | cùng bay max **96** | **7** | 96 là *số làn cấu hình*, không phải số đang bay thật |
| bảng đối chiếu 25 HAR | `guicau` 10,0 tin/s | **bỏ** | `guicau.har` **không có lệnh gửi tin nào**: 129 `fill_admin_name` + 155 `contents/facebook` |

Đo lại bằng bộ lọc chặt (`POST`, `…/conversations/<id>/messages`, body có `reply_inbox`):

| HAR | ngày | n | wall | tin/s | `wait` p50 |
|---|---|---|---|---|---|
| tinnhanthread | 10-28 | 24 | 2,2 s | **10,7** | 912 ms |
| send100 | 12-01 | 5 | 0,6 s | 7,9 | 374 ms |
| send50 | 12-01 | 4 | 0,6 s | 7,2 | 448 ms |
| send400 | 12-01 | 143 | 28,0 s | ~~5,1~~ **3,24** (xem §9.8) | 1 071 ms |
| send | 11-24 | 51 | 12,9 s | 4,0 | 944 ms |

Đối soát source extension `0.5.62_0/`: **`docs/DOI-SOAT-0.5.62.md`**.

Phân tích đầy đủ "nếu buộc phải đi HTTP/1.1 thì còn đạt tốc độ nào" — trần 6 ống, `wait` theo tải,
3 chỗ lãng phí, và vì sao chỉ Socket mới vượt được: **`docs/HTTP1-TOC-DO.md`**.

**Nghiệm thu:** chạy 1 lô ≥ 100 tin, đọc `blocked max`. Trước: **16 876 ms**. Sau: phải **< 50 ms**
(tương đương `send50.har` = 5 ms). Nếu `blocked` vẫn lớn mà `làn API 6 (kẹp 6)` ⇒ có nguồn thứ hai
cùng mở kết nối tới `pancake.vn` (tab khác / Extension), phải đóng lại rồi đo lại.

### 9.6 W200.124b — vì sao bản đo W124 ra **0 mẫu** (đã tìm ra, có mã + số)

Log lô thật 17 790 chat (19:49–19:54, build W200.124) in ra:

```
🔌 GIAO THỨC: chưa có mẫu · blocked TB/max 0/0ms · server TB 0ms · làn API 96 · trần h1.1 6
```

`làn API 96` chứng minh `applyApiProtoCap()` **không hề kẹp** (đúng như thiết kế khi thiếu mẫu), tức
bản vá **chưa từng có tác dụng**. Nguyên nhân nằm ở chính bộ đo, không phải ở mạng:

```js
// noteApiProtocol() — TRƯỚC khi sửa
const now = Date.now();                            // epoch ≈ 1,79e12
...
if (now - (en.responseEnd || 0) > 3000) continue;  // responseEnd TƯƠNG ĐỐI từ lúc mở tab
```

`startTime / requestStart / responseStart / responseEnd` của Resource Timing là số mili-giây
**tương đối so với `performance.timeOrigin`** (ĐÚNG spec), còn `Date.now()` là epoch. Hiệu hai đại
lượng khác gốc luôn ≈ 1,79e12 > 3000 ⇒ **mọi entry bị `continue` bỏ**, hàm chưa từng chạy tới phần đếm.
Đo lại bằng `node`:

```
Date.now()        = 1796129951791
entry.responseEnd = 12345.6
now - responseEnd = 1796129939445  ⇒ > 3000 ⇒ BỊ BỎ
```

Vì sao test **xanh mà vẫn sai**: test cũ cho entry giả `responseEnd = Date.now()` — tức giả lập trái spec,
nên nó không bao giờ chạm tới lỗi. Đây là lần thứ hai cùng một kiểu sai: test dựng theo giả định của người
viết chứ không theo dữ liệu thật.

**Ba thay đổi (chỉ đo, không đụng đường gửi):**

1. So mốc bằng đồng hồ **cùng gốc**: `performance.now()` (fallback: `Date.now()` nếu trình duyệt thiếu).
2. Thêm `apiProtoCtl.seen` — số entry `/messages` **đã đọc được**. In vào dòng `🌐 API NỀN`:
   `· entry <n>`. `entry 0` = bộ đo vẫn bị chặn ⇒ **không được** đọc là "hết chặn".
   Dòng giao thức cũng đổi thành `chưa có mẫu (entry N)`.
3. Test: giả lập đúng spec (`performance.now()` + `instant` tương đối), thêm 3 kịch bản hồi quy
   `[W124b]`. Đột biến ngược (trả lại `Date.now()`) làm **10/414 test ĐỎ** — chứng minh test bắt được lỗi.

Đã loại trừ nghi vấn khác bằng mã: userscript chạy **`world: MAIN`** (manifest `content_scripts`), cùng
world với `fetch` của trang ⇒ `performance.getEntriesByType('resource')` **thấy** request. Không có Worker
nào thực hiện lệnh gửi (404 không có trong mã đường gửi). Cũng không phải cửa sổ 3 s quá hẹp: request
`fetch TB 11 444 ms` vẫn kết thúc **trước** lúc `noteApiProtocol()` được gọi ngay sau `await` của nó.

**Nghiệm thu lô sau (bắt buộc đủ 2 điều kiện mới được kết luận):**

| dòng log | nghĩa |
|---|---|
| `· entry 0` | bộ đo **vẫn hỏng** ⇒ bản vá chưa nghiệm thu được, đừng tin `trần h1.1 6` |
| `entry ≥ 8` + `http/1.1` trội + `làn API 6 (kẹp 6)` | bản vá **chạy đúng**; đọc `blocked max`, phải < 50 ms |
| `entry ≥ 8` + `h2` trội + `làn API 96` | edge trả h2 ⇒ **không kẹp** (đúng, giữ tốc độ) |

### 9.7 W200.125 — "gửi 10k nhanh, gửi 600 lâu": đo được nguyên nhân

Đối chiếu **30 lô thật** trong bộ log 16-11 → 22-11 (tổng 0,5–15 336 chat), đo bằng đồng hồ
trong log chứ không bằng cảm giác:

| lô (chat) | kênh | ms/chat |
|---|---|---|
| 941 | 211 Socket | **3,3** |
| 1 694 | 473 Socket | **3,5** |
| 6 676 | 99 % Socket | **3,8** |
| 15 336 | 98 % Socket | **9,8** |
| 90 | **85 API + 4 Socket** | 2,2 |
| 8 249 | 99,6 % Socket | 61,6 |
| 12 020 | 99,6 % Socket | 60,6 |

Ba lô nhanh nhất nằm ở **941–6 676 chat**; hai lô chậm nhất (54–68 ms/chat) đều đi Socket.
Cùng 6 920 chat có lúc 6,8 ms/chat, lúc 13 ms/chat ⇒ **cỡ lô không phải biến số**. Hai biến số thật:

**① Chi phí cố định của lượt (chỉ đau ở lô nhỏ).** Trước wave đầu có **hai việc chạy nối tiếp**:

```
12:34:07  🔌 Chờ Socket báo sync (thức ngay khi xong, không có hạn chờ cứng)…   ← lượt này 12 s
12:34:19  🌊 Wave 1/3 — qua cổng 837/1000 sau 10037ms
```

`waitSocketsReadyForSend` có **lưới chống treo 8 000 ms** (`SOCK_SYNC_HANG_GUARD_MS`) và đo được
**12 s** ở lô 2 411 chat. Thời gian này **không nằm trong dòng "Phát lệnh"** nên trước đây vô hình:
12 s chia cho 10 000 chat = 1,2 ms/chat; chia cho 600 chat = **20 ms/chat**.

**② Lô nhỏ rơi vào làn API (HTTP/1.1).** Log 90 chat: `[API: 85 · Socket: 4]` = **96 % API**.
Mã: `isSmallBatch = total <= 20` ⇒ Socket chưa ấm thì đi Ext/API; và khi chat đã biết chắc thiếu
`global_id`, `ctx.apiNoGidFirst = true` đưa `api` lên **đầu** thứ tự kênh (dòng 8316). Làn API =
HTTP/1.1 ⇒ trần 6 ống.

**Đã sửa (chỉ ĐO, không đổi kênh nào, không thêm lệnh gửi):**

1. `apiProtoCtl.since` = mốc bấm gửi. Bộ đo giao thức chỉ nhận request **bắt đầu sau** mốc này
   ⇒ **không bao giờ kẹp làn bằng mẫu của lượt trước**. Luật 3 s cũ (mẹo) vẫn giữ cho ca thiếu mốc.
2. `apiProtoSnapshot()` — hàm trả về trần làn API **thật đang áp** (`cap`) cùng `blocked`/`wait`,
   để test đọc được số chứ không phải suy từ log.
3. Dòng `🌊 WAVE` in thêm: `khởi động sync <ms> · kênh đầu <api|ext|socket> · tới lệnh đầu <ms>`.
   Đây là hai con số để chứng minh nguyên nhân ① và ② ở lô sau.

**Nghiệm thu lô nhỏ (~600 chat):**

| thấy gì | nghĩa |
|---|---|
| `khởi động sync 0ms` | Socket đã ấm sẵn ⇒ chi phí ① không có, chậm là do chỗ khác |
| `khởi động sync` lớn (2–8 s) | đúng nguyên nhân ①: **lô nhỏ bị chia cho ít chat** |
| `kênh đầu api` | lô sẽ đi HTTP/1.1 ⇒ đọc tiếp `entry` + `làn API` ở dòng `🌐 API NỀN` |
| `kênh đầu socket` | đi WebSocket ⇒ phải nhanh (3–4 ms/chat như các lô 941–6 676) |

**Chưa sửa (cần số trước):** giảm lưới chờ sync, và đổi `apiNoGidFirst` để lô nhỏ thử Socket
trước. Cả hai đều **đổi kênh gửi** ⇒ phải có số của lô nhỏ trước, tránh đổi mù.

### 9.8 `send400.har` đọc lại — **rút lại số "5,1 tin/s"**, và trần 6 ống đã hiện rành rành

Đo lại toàn bộ file bằng `tools/har-latency.mjs` (mới thêm, để mọi số dưới đây tái lập được):

```
node tools/har-latency.mjs send400.har
📄 send400.har  (143 lệnh gửi)
⏱ phát xong 26,2s · chốt hết 44,1s · 3.24 tin/s
🔌 ĐỒNG THỜI THẬT TRÊN DÂY (đã trừ xếp hàng): 6 request
   blocked   p50 16.875,7ms · p90 17.095,3ms · max 17.452,2ms
   wait      p50 1.071ms · p90 1.338,4ms · max 2.026,5ms
   receive   p50 1,3ms · p90 2,1ms · max 8,6ms
🧮 96 lệnh đầu: blocked TB 16.912,9ms · wait TB 1.117,5ms
   ⇒ (96 ÷ 6) × wait 1.117,5ms = 17.879,3ms  (so với blocked TB 16.912,9ms)
📈 TRẦN theo wait: 6 ống ÷ 1.116,5ms = 5.37 lệnh/s  (thực đo 3.24)
🌐 giao thức: h2 0 · http/1.1 143
```

**Rút lại:** số cũ "send400 = 5,1 tin/s" là **nhịp PHÁT**, không phải tin/s chốt. Đo đúng:

| cách đo | số |
|---|---|
| nhịp phát (26,2 s) | 5,47 lệnh/s |
| **chốt hết (44,1 s)** | **3,24 tin/s** |

Số 5,1 cũ nằm giữa hai số này vì mẫu số lấy mốc phát cuối chứ không phải mốc chốt cuối.

**Điều quan trọng hơn — bốn số khớp nhau, chứng minh trần 6 ống là THẬT và ĐÃ có hiệu lực:**

| đo | số | nếu đúng 6 ống thì phải bằng |
|---|---|---|
| đồng thời thật trên dây (trừ `blocked`) | **6** | 6 |
| `blocked` TB của 96 lệnh đầu | 16 913 ms | (96 ÷ 6) × `wait` 1 118 = **17 879 ms** |
| nhịp phát thực | **5,47**/s | 6 ÷ 1,117 s = **5,37**/s |
| 143 tin × (1 ÷ 6 ống) × 1,1 s | 26,2 s | đúng bằng wall phát đo được |

⇒ **Chrome đã tự xếp hàng ở 6 ống từ trước khi bản vá ra đời.** Nên hệ quả phải nói thẳng:

1. **Kẹp làn API 96 → 6 KHÔNG làm nhanh hơn một giây nào.** Ống đã là 6; kẹp chỉ đổi chỗ xếp
   hàng từ *trong Chrome* sang *trong script*. Giá trị thật của nó chỉ là: không giữ 96 Promise
   cùng lúc (đỡ bộ nhớ) và không để request nằm chờ quá lâu tới mức bị timeout 30 s cắt ngang.
2. **Trần tốc độ trên HTTP/1.1 = 6 ÷ `wait`.** Muốn nhanh hơn chỉ có 3 đường: giảm `wait`
   (server, không làm được), giảm số vòng request cho mỗi tin (đã là 1), hoặc **không dùng HTTP**
   — tức là Socket/WebSocket.
3. **Vì sao "600 con lâu":** 600 tin trên HTTP/1.1 = 600 ÷ 5,37 = **112 s là SÀN**, không có
   cách nào nhanh hơn dù làn đặt 6 hay 96. Cùng 600 tin đi Socket là vài giây. Lô lớn không
   chậm vì nó lớn — nó **được** đi Socket, còn lô nhỏ bị rơi vào làn API (log 90 chat: 96 % API).

**Ghi chú về `_blocked_queueing`:** giá trị này trong file chỉ **2,8 ms** trong khi `blocked`
= 16 069 ms. Đừng dùng `_blocked_queueing` để kết luận "không xếp hàng" — với HTTP/1.1 nó
không phản ánh thời gian chờ ống.

### 9.9 W200.126 — lô 611 chat (12-01 20:35, W200.125): lỗi THỨ BA của bộ đo, và Ext hỏng

Log đọc được: **611 chat · phát 72,4 s · chốt 118 s · 529 OK (86,6 %) = API 494 · Socket 35 · Ext 0**.
Hai dòng đáng chú ý:

```
🔌 GIAO THỨC: chưa có mẫu (entry 0) · blocked TB/max 0/0ms · làn API 96
🌐 API NỀN: fetch 576/576/576 · HTTP status [200×474] · queue wait TB/max 36 814/90 518ms
           · fetch TB/max 16 601/20 026ms · fetch p50 17 835ms
```

#### (a) Vì sao `entry 0` lần nữa — lỗi thứ ba, không phải lỗi đồng hồ

Resource Timing buffer của Chrome mặc định **250 entry**. Lô 611 chat có **576 request
`/messages`** ⇒ khi hỏi `getEntriesByType('resource')`, 576 entry đó **đã bị đẩy khỏi buffer**,
chỉ còn entry JS/CSS ⇒ regex `/messages` không khớp ⇒ `seen = 0`. Đã sửa lỗi đồng hồ ở W124b
và lỗi mẫu-cũ ở W125 mà vẫn 0, vì **gốc không nằm ở điều kiện lọc**.

Sửa: `PerformanceObserver({ type: 'resource', buffered: true })` — nhận **mọi** entry từ lúc
trang mở, không giới hạn 250. `getEntriesByType` chỉ còn là đường dự phòng (40 entry cuối).
Bộ lọc "mẫu thuộc lượt này / còn mới" **gộp vào `takeApiProtoEntry()`** để hai đường không lệch.
Thêm `byProto` in ra từng giá trị `nextHopProtocol` đo được (kể cả `(rỗng)`).

#### (b) `fetch TB 16 601 ms` KHÔNG phải server chậm

Cùng request: `send400.har` (DevTools) đo `wait` **1 071–1 117 ms**, log đo `fetch` **16 601–17 835 ms**
— chênh 15×, trong khi **HTTP 200 × 474, 429 = 0**. Hai số **không so sánh được**:
`wait` HAR = `requestStart → responseStart`; `fetch` log = lúc script gọi → lúc nhận xong,
**gồm cả thời gian chờ ống**. Nên `fetch` lớn là **hiệu ứng của làn 96**, không phải Pancake chậm.

#### (c) RÚT LẠI "trần 6 ống là sàn cứng"

Lô này đạt **8,44 lệnh/s**, trong khi trần tôi tính từ `send400.har` là **5,37/s**. Thực đo
**vượt 57 %** ⇒ Chrome không chỉ mở 6 ống. Số học: 611 tin ÷ 6 ống × 1,117 s = 114 s;
÷ 48 ống = 14 s; thực đo 72 s ⇒ hiệu dụng **~9,5 ống**. Kết luận "6 ống là sàn" ở §9.8 **sai**,
giữ lại phần đúng: `send400.har` **tự nó** bị giới hạn 6 ống, nhưng không suy ra được cho mọi lô.

#### (d) Đường Extension HỎNG ở lô này

```
🧩 [doc_id] batch rỗng — THIẾU doc_id ⇒ extension reject "Missing doc_id" (chưa chạy được lần nào)
```

Kết quả: `Ext 0` tin, `Ext dò 20 (đỉnh 0)` ⇒ mọi ca FB từ chối chỉ còn Socket/API để bù.
Log cũ chỉ in **nguyên nhân**, không in **hậu quả**, nên phải đọc hết 154 dòng mới đoán ra.
Nay thêm: dòng `⛔ HỆ QUẢ: đường Extension + dò global_id hàng loạt KHÔNG chạy được lượt này…`
và cảnh báo trên dòng `🌊 WAVE`: `⛔ Ext CÓ VIỆC nhưng gửi được 0 tin ⇒ ĐƯỜNG EXT HỎNG`.

#### (e) Dòng log đừng nói quá sự thật

`trần h1.1 6` in ra như một sự thật đã kiểm, trong khi bộ đo đếm 0 mẫu. Nay: chưa đo được thì in
**`trần h1.1: CHƯA KIỂM`**, và `chưa có mẫu` đổi thành **`CHƯA ĐO ĐƯỢC (entry N)`**.

**Nghiệm thu lô sau (cả 3 phải thấy cùng lúc mới được kết luận):**

| dòng | phải ra |
|---|---|
| `🔎 nextHopProtocol đo được` | `h2×N` hoặc `http/1.1×N` — **không** `(rỗng)×N` |
| `entry` ở dòng API NỀN | **≈ số request `/messages`** (lô 611 ⇒ ~576), không phải 0 |
| `làn API` | 6 (nếu h1.1 trội) hoặc 96 (nếu h2 trội) — **không** in trần khi chưa đo |

### 9.10 W200.127 — GỐC CỦA MỌI "Ext: không gid": script gửi SAI TÊN message

Extension Pancake **đang bật bình thường** (Pancake v2 0.5.62, ảnh người dùng gửi). Vậy mà log nào
cũng có `🧩 [doc_id] batch rỗng — THIẾU doc_id ⇒ extension reject "Missing doc_id"`.

**Nguyên nhân: một kết luận SAI của chính tôi ở v1.93.9, ghi thẳng vào chú thích mã.**

Chú thích cũ (đã xoá):

> *"Lý do không gửi thẳng `PRELOAD_DOC_IDS`: switch của extension 0.5.62 KHÔNG có case đó
> (đã grep 86 case), nên gửi thẳng là rỗng mà không biết."*

Grep lại `0.5.62_0/assets/background.js-EHsGnyIc.js`, **nguyên văn**:

```js
case"PRELOAD_DOC_IDS":{await Z();const{pageId:_,isBusiness:g}=r.data;
  O.preloadDocIds({pageId:_,isBusiness:g}),q.setItem("country",r.data.country);break}
```

**Extension CÓ nhánh này.** Nhưng script lại gửi tên tự bịa `PRELOAD_DOC_IDS_CANDIDATE`
⇒ switch rơi vào `default` ⇒ **chưa bao giờ nạp doc_id** ⇒ `BATCH_GET_GLOBAL_ID` luôn reject
`Missing doc_id` ⇒ `Ext: không gid` ở **mọi lô** (log 20:51: **55/55 ca**).

Ba lỗi chồng nhau, cả ba đều làm đường Ext chết:

| # | lỗi | hậu quả |
|---|---|---|
| ① | gửi `PRELOAD_DOC_IDS_CANDIDATE` (tên bịa) | extension rơi `default`, không nạp |
| ② | `if (!window.__botfakeTryPreloadDocIds__) return false` — cờ này **không ai gán** | hàm thành no-op, kể cả tên đúng cũng không gửi |
| ③ | bước "đọc `localStorage['GraphQLDocId_docIdsMap']`" đọc localStorage của **pancake.vn**, nhưng doc_id nằm trong localStorage của **extension** (origin `chrome-extension://`) | bước này không bao giờ thấy gì, chỉ là trang trí |

**Đã sửa:**

1. Gửi đúng `type: 'PRELOAD_DOC_IDS'`, kèm `pageId` + `isBusiness` + `country`
   (extension `q.setItem("country", r.data.country)` ⇒ thiếu thì nó ghi rỗng).
2. Bỏ hẳn cờ `__botfakeTryPreloadDocIds__`.
3. Thêm `tryBridgeDocIdsFromExt()` — xin extension gửi lại bảng doc_id nó đã có
   (`GET_DOC_IDS`; 0.5.62 chưa có case này ⇒ trả 0, không lỗi; bản mới hơn thì ăn ngay).
4. Dòng `🧭` in thêm: **`doc_id ĐỦ` / `doc_id CHƯA ĐỦ (Ext/batch sẽ chết)`** kèm nguồn nạp
   (`ls`, `cầu nối`, `extension ok/tổng`).

Đây là **đường chỉ ĐỌC** — không gửi tin, không thể sinh tin trùng.

**Kèm 3 sửa số liệu báo cáo sai (log 20:51):**

| dòng | sai | nay |
|---|---|---|
| `🏁 … 934 tin/phút` | lấy **tổng 325 chat** ÷ thời gian, trong khi chỉ 222 tin tới nơi ⇒ **thổi 1,46×** | in `222 tin TỚI NƠI / 325 chat`, tách khỏi `lệnh/phút` |
| `🔌 GIAO THỨC: blocked TB/max 3/3ms · server TB 1120ms` | in từ **đúng 1 mẫu** | dưới 8 mẫu ⇒ `CHƯA ĐỦ MẪU (n=1, cần ≥8)` |
| `🌐 API NỀN: started 55 · fetch 0 · HTTP status [không có]` | đọc như "55 lệnh không phản hồi" | thêm `đồng bộ 55 lệnh (không qua fetch đếm)` |

**Nghiệm thu lô sau — chỉ cần đọc 1 chỗ:** dòng `🧭 Chẩn đoán globalId` phải có
**`doc_id ĐỦ`**. Nếu vẫn `CHƯA ĐỦ` thì extension không nhận được lệnh (xem
`nạp: extension 0/1`) — lúc đó mới là lỗi phía extension. Khi `doc_id ĐỦ`:

- `batch nạp N/N mapping` phải > 0 ⇒ Ext có `global_id` hàng loạt cho cả page;
- `Ext: không gid` phải biến mất ⇒ các ca trước đây ❌ 55 sẽ đi Socket ngay,
  không phải chờ 19 s;
- `🚫 lần chặn ngoài 24h` vẫn còn (đó là khách thật sự ngoài cửa sổ) — đừng nhầm với lỗi.

### 9.11 W200.128 — `entry 0` lần thứ tư: HÀM ĐƯỢC VIẾT NHƯNG CHƯA BAO GIỜ ĐƯỢC GỌI

Sau W126 tôi tuyên bố "đã sửa xong lỗi buffer 250". Log 21:03 (W200.127) vẫn:

```
🔌 GIAO THỨC: CHƯA ĐO ĐƯỢC (entry 0) · blocked/server: CHƯA ĐỦ MẪU (n=0, cần ≥8)
```

Kiểm lại mã đã commit:

```
git show HEAD:scripts/pancake-send-lite.user.js | grep -c "try { startApiProtoObserver(); }"
0
```

`startApiProtoObserver()` **được định nghĩa** (dòng 7406) nhưng **không có một lời gọi nào**
trong toàn file. Observer chưa từng được tạo ⇒ `entry 0` ở **cả 3 lô liên tiếp**.

**Vì sao 4 lớp test không bắt được:** mọi test cũ đều kiểm *"hàm có tồn tại / thân hàm có
logic đúng"*, không test nào kiểm *"hàm có được GỌI"*. Đây là khoảng trống test, không phải
khoảng trống kiến thức — tôi đã sửa đúng thuật toán nhưng không nối dây.

**Đã sửa:**

1. Gọi `startApiProtoObserver()` **ngay sau khi khai báo `apiSendLane`** (phạm vi thực thi,
   không nằm trong nhánh nào).
2. Thêm `raiseResourceTimingBuffer()`: `setResourceTimingBufferSize(10000)` +
   nghe `resourcetimingbufferfull` ⇒ khi đầy thì đọc hết rồi bơm lại, **không mất mẫu**.
3. Test mới `[W128]` kiểm **LỜI GỌI**, không chỉ kiểm định nghĩa:
   - `startApiProtoObserver` phải xuất hiện **≥ 2 lần** (1 khai báo + ≥ 1 lời gọi),
   - `raiseResourceTimingBuffer()` phải được gọi,
   - **run-time**: với `performance` giả, `observe()` phải được gọi **đúng 1 lần**.

**Đột biến xác nhận:** xoá lời gọi ⇒ **2 test ĐỎ** (`CÓ gọi startApiProtoObserver()` và
`xuất hiện ≥2 lần`). Đây là test đáng lẽ phải có từ W126.

**Bài học ghi lại:** với mã chỉ-đo, phải kiểm **đường nối** (lời gọi), không chỉ kiểm thuật toán.
Ba lần trước tôi sửa thuật toán (đồng hồ → `since` → observer) mà không lần nào kiểm việc nó
có chạy.

**HAR rất lớn (tới 300 MB):** `har-slim` đọc theo **luồng 4 MB**, xử lý từng entry rồi ghi
ngay ⇒ RAM gần như cố định. Đo trên file giả lập **147 MB / 200 000 entry**:

```
199 964 entry đọc được · 199 964 giữ lại
RAM đỉnh: 142 MB · thời gian: 2,7 s
```

Bản đầu (readFileSync cả file + giữ mọi entry) sẽ hết RAM ở cỡ này. Hai lỗi đã sửa khi test:
`Math.max(...arr)` **tràn stack** khi mảng > ~100 000 phần tử ⇒ dùng vòng lặp `maxOf()`.

## 9.12 — W132: vá "sót tin" trên bản W200.131 (log 10:51, lô 253)

**Nguồn: log thật 10:51:09 → 10:52:42, bản `1.93.14-W200.131-NOLOCK`, lô 253 chat.**

Sổ khớp tuyệt đối: `✅ 235 + ⚠ 14 + ❌ 4 = 253` ⇒ **không ca nào biến mất im lặng**.

**Lỗi ① — cổng "bỏ Ext no-gid" chặn bằng SUY ĐOÁN.** Dòng 🧭 của chính log tự mâu thuẫn:

```
Ext trả không có gid 0        ← 0 ca extension nói "không có gid"
gate bỏ Ext no-gid 6          ← nhưng cổng chặn 6 ca vì "no-gid"
chờ dò ngắn (server nói không có gid) 7 ca
```

Gốc: `shortNoGidWait` = **chính ta** rút ngắn thời gian dò, nên extension chưa kịp trả lời; coi đó là
"đã xác nhận không có gid" là đoán. Hệ quả: 3 ca chốt ❌ với lý do *"Không tìm được global_id để gửi"*
(**Đặng Hoàn · Têrêxa Mai Trần · Nguyễn Hương**) dù người dùng **gửi tay được**.

**Vá:** nhánh chặn chỉ còn `extFinderRespondedNoGid`; nhánh đoán cũ đổi thành **chỉ đếm**
(`gidStats.gateSkipWouldGuess`) và in ra `(đã BỎ chặn oan N ca chỉ vì đoán)`.

**Lỗi ② — `no-success` không nói vì sao.** Log có **22 dòng** `[0:no-success] [1:no-success]` mà không
đọc được nguyên nhân. **Vá:** in thêm `error`/`retryReason`/`reason`/`message` (cả trong `data`) của
extension, cắt 90 ký tự; không kèm lý do thì in rõ `«không kèm lý do»`.

**Không đổi:** đường gửi · số lệnh gửi · wave · pacing · làn. Kiểm: `fetch(` 15 = 15, `reply_inbox` 11 = 11.

**Nghiệm thu:** `node tools/test-w132.mjs` → **22 đạt · 0 hỏng**. Test bóc **nguyên văn điều kiện `if`**
từ file phát hành rồi chạy bằng `new Function` (không viết lại tay), và bóc nguyên văn biểu thức `_why`.
Đột biến: trả `shortNoGidWait` vào nhánh chặn ⇒ **4 đỏ**; xoá in lý do ⇒ **1 đỏ**. Khôi phục ⇒ 22 xanh.

**Bản phát hành:** `release/botfake-ext-w131/` (`scripts/pancake-send-lite.user.js` = W200.132-SOTFIX,
`manifest.json` version `1.93.14`). `stable` giữ nguyên md5 `605d9564b8f21cf59427a2823c477b63`.

## 9.13 — W133: vá 2 con sót của log 11:43 (lô 183, bản W132)

**Xác nhận W132 chạy đúng:** log in `[0:no-success «không kèm lý do»]` — chuỗi chỉ có ở bản đã vá.
Vậy 2 con sót này thuộc nhánh khác.

**Sổ:** `✅ 179 + ⚠ 2 + ❌ 2 = 183` ⇒ không ca nào biến mất. 2 ca ❌ = **Hoa Hồng Nhỏ · Chuyen Nong**.

**Chuỗi nhân quả (đọc thẳng từ log):**

```
📡 SOCKET: ACK OK/rejected/no-ACK 15/2/0      ← đúng 2 ca FB từ chối qua Socket
→ isFbRejected() cắt bù NGAY (chỉ fbRejectStats.blockedBu++)
→ vòng lặp quay lại, __extFallback1545 đã bật ⇒ BỎ DÒ EXT VĨNH VIỄN
→ "đã thử hết kênh (api, ext, socket)"
→ recipientUnavailable && !hasMoreAfterSocket ⇒ TrackStatus('fail') ⇒ dropManualResend()
```

**Bằng chứng Extension CHƯA hề được thử:** `peak Ext queue/active 0/0` · `Ext p90 0ms` (0 mẫu) —
trong khi `doc_id (nạp: … extension 0/9)` chứng minh ext **vẫn sống**, nhận 9 lệnh.

**Mã tự mâu thuẫn:** chú thích ngay dưới viết *"1545041 là lỗi CỦA KÊNH, không phải bằng chứng khách
chặn (Socket từ chối 5 800 lần trong khi Extension gửi được 186 tin)"* — rồi đoạn trên **cắt luôn**
khả năng thử Extension.

**Số báo cáo sai:** TỔNG HỢP in `🛟 Dò Ext cho ca FB từ chối: KHÔNG có ca nào (không có lỗi 1545041)`
trong khi có 2 ca ACK rejected — vì dòng đó chỉ đọc `extTry1545.tried`.

**Đã sửa (3 chỗ):**
① Cho Extension **đúng 1 lần** thử khi dấu từ chối đến từ Socket/API, qua đúng ngân sách
`extFallback1545Allowed()` (tự đóng ở 200 ca nếu `saved` = 0). Không thử lần 2.
② Nhánh còn lại trả `uncertain: true` (⚠ + gửi tay) thay vì `recipientUnavailable` (❌ + xoá khỏi gửi tay).
③ `noteFbRejected()` đếm `rejectedTotal` (chỉ ca mới); dòng 🛟 in `NHƯNG CÓ N ca FB đã từ chối`.

**Rủi ro gửi trùng = 0:** ACK rejected = FB nói không nhận; API `#551` = FB từ chối ⇒ chưa byte nào tới khách.

**Nghiệm thu:** `node tools/test-w133.mjs` → **28 đạt · 0 hỏng**. Đột biến: bỏ nhánh thử Ext ⇒ 2 đỏ;
trả `recipientUnavailable` ⇒ 2 đỏ; bỏ đếm `rejectedTotal` ⇒ 2 đỏ.

**Bản phát hành:** `release/botfake-ext-w133/` (`1.93.14-W200.133-EXTTRIAL`).
`release/botfake-ext-w131/` giữ `W200.132-SOTFIX` (đã khôi phục). `stable` md5 không đổi.

**Bài học test (đã mắc 4 lần trong lượt này):** bóc biểu thức từ file để chạy bằng `new Function`
thì phải (a) neo đúng chỗ — neo vào khối chú thích nằm TRƯỚC làm `slice` rỗng; (b) đếm dấu cách
của dòng `}` bằng `awk` chứ không đoán; (c) cắt ngoặc theo literal cuối đã biết, không cắt bừa;
(d) code gọi `isFbRejected(conv.id)` như HÀM nên phải truyền hàm, không truyền boolean.

## 9.14 — W134: TÌM RA GỐC doc_id (A + C). Rút lại 3 kết luận sai.

**Bằng chứng dứt điểm — console extension của chính người dùng (0.5.62, 2026-12-03):**

```
TypeError: e.matchAll is not a function
    at Ll.makeResourceMap        (background.js:6:100831)
    at async Ll.loadDocIdsFromView (background.js:6:100060)
    at async ae.preloadDocIds     (background.js:6:67709)
    at async Ll.preloadDocIds     (background.js:6:98041)
FAIL TO BATCH GET GLOBAL ID. REASON: There is a running job
```

`makeResourceMap(html)` gọi `html.matchAll` khi `html` **không phải chuỗi** ⇒ **crash** ⇒ `doc_id`
không bao giờ nạp được ⇒ **1 job treo chặn mọi lần sau** ⇒ `batch nạp 0/0` ở MỌI lô.
Log có `log_ <pageId> preloadDocIds_send_faceboo_shop_product` **ngay trước** mỗi lần crash ⇒
`Z()` (page context) đã resolve bình thường, đi tới tận `makeResourceMap`.

**ĐÃ RÚT LẠI 3 KẾT LUẬN SAI của mình (đều là suy đoán, không có số đo):**
- ❌ "`await Z()` reject / page context chưa sẵn sàng"
- ❌ "`pageId` sai định dạng (cần `asset_id`)"
- ❌ "`country` gửi sai / SW cần tự set"

Cả 3 đều sai. Đúng: **extension crash trong `makeResourceMap`**.

**Đã chọn A + C:**

**【C】W134 — tắt đường nhờ extension nạp doc_id.** Cờ `DOCID_PRELOAD_ENABLED = false`,
đặt ngay dưới `docIdStats`. Mã **không xoá**; đổi cờ là chạy lại.
Hệ quả đã đo: dò global_id hàng loạt tắt ⇒ chậm đường Ext, **không mất tin**
(sổ khớp: lô 253 = 235+14+4 · lô 183 = 179+2+2).

**【A】`tools/patch-pancake-bundle.mjs` — vá bundle Pancake.** Chèn 1 dòng ở đầu `makeResourceMap`:

```js
e = typeof e === 'string' ? e : (e == null ? '' : String(e));
```

- Bắt **định nghĩa** hàm, không bắt lời gọi `this.makeResourceMap(h)` — **bẫy đã mắc** ở lần viết đầu:
  regex lỏng chọn nhầm tham số `h` của hàm GỌI. Nay phân biệt bằng `){` (định nghĩa) và đòi thân hàm
  có `.matchAll`.
- Tự tạo `.bak` · **idempotent** (chạy 2 lần không vá trùng) · tự `node --check` và **tự khôi phục**
  nếu hỏng · có `--dry` và `--revert`.
- Chứng minh trên bundle giả: trước vá `null` ⇒ **nổ**; sau vá `null / undefined / {} / 123 / chuỗi`
  ⇒ **5/5 chạy được**.
- Bundle Pancake thật **không còn trong sandbox** (`/tmp/pc/` bị xoá giữa phiên) ⇒ công cụ chưa chạy
  được trên file thật; người dùng cần trỏ nó vào `.../0.5.62_0/assets/background.js-XXXX.js`.

**Nghiệm thu:** `node tools/test-w134.mjs` → **17 đạt · 0 hỏng**.
Test **chạy hàm thật**: `tryPreloadDocIdsViaExt` với adapter giả — cờ TẮT ⇒ **không chạm adapter**;
cờ BẬT ⇒ đi tiếp (mã còn nguyên). Đột biến: bật cờ ⇒ 1 đỏ · dời chặn cờ xuống sau dòng adapter ⇒ 3 đỏ.

**Bản phát hành:** `release/botfake-ext-w134/` (`1.93.14-W200.134-DOCIDOFF`).
`w133` giữ `W200.133-EXTTRIAL`, `w131` giữ `W200.132-SOTFIX`. `stable` md5 không đổi.
Test W133 nay chấp nhận bản kế thừa (W134 trở đi) để không báo đỏ oan.


## 9.15 — SỐ ĐO log 12:19 (lô 10 434) — KHÔNG sửa gì

Bản `1.93.14-W200.134-DOCIDOFF`. Chỉ ghi số, không đổi mã.

**Đuôi chạy 147 giây SAU khi bảng TỔNG HỢP đã in** (12:16:58 → 12:19:25):

| | |
|---|---|
| bảng in lúc 12:16:58 | `✅ 5040/10434 (48,3 %)` · ❌ 150 · ⚠ 5244 |
| sau khi đuôi chạy | ✅ lên ≥ 5785 · ❌ lên ≥ 1571 |
| dòng log trong đuôi | 🚫 1443 · 🛟 367 · ⏳ 38 · ✅ 37 |
| chat được `🛟 GỬI CỨU` | **875** → **867** báo thành công (**99 %**) |
| chờ mỗi ca: min/p50/max | **83 / 132 / 162 s** · cộng dồn **64,1 giờ máy-chờ** |
| chat bị `🚫` chốt ❌ không cứu | **1485** |

**Socket bị FB bóp:** `ACK OK/rejected/no-ACK 5039/3081/3874` · ACK p50/p90 = **13 373 / 14 939 ms**
trong khi cửa sổ nghe 14 000 ms ⇒ p90 về **trước** cửa sổ đóng. `ACK về MUỘN 1564` ⇒ **1564/1564 là
"FB từ chối"**, **0** lật thành ✅.

**Chưa làm, theo yêu cầu người dùng ("đừng sửa lung tung"):** gộp log đuôi, in TỔNG HỢP lần hai
sau khi đuôi xong, mở đường cứu cho nhóm `🚫`, rút thời gian chờ 132 s. Không sửa mã nào ở lượt này.

## 9.16 — W135: gộp log đuôi. Gộp ĐÃ CÓ nhưng VÔ DỤNG.

**Đo trên log 12:19 (lô 10 434):** đuôi xả **1 977 dòng / 147 giây**. Khoá gộp cũ ra
**1 977 nhóm** ⇒ 1 dòng = 1 nhóm ⇒ **gộp 0 dòng**.

Hai nguyên nhân (đo được, không đoán):

1. **Tên chat nằm trong khoá gộp** ⇒ mỗi ca một nhóm. Dòng `🚫` chỉ khác nhau ở tên + số ms
   (`8784ms` / `9209ms` / `9142ms`).
2. **Hậu tố `· vd: A, B, C`** (danh sách tên của lần gộp TRƯỚC) **cũng nằm trong khoá** ⇒
   1 520 dòng `🚫` ra **46 nhóm** thay vì 1.

**Đã sửa (chỉ LOG):** bỏ tiền tố `Tên — `, bỏ hậu tố ` · vd: …`, thêm 3 luật bỏ số đổi theo thời
gian (`sau N s`, `N ms`, `N s`), `GROUP_FLUSH_MS` 2000 → 1200 ms.

**Đo lại trên chính log 12:19 (3 352 dòng có giờ):**

| | trước | sau |
|---|---|---|
| tổng số nhóm | 1 977 | **33** |
| `🚫` | 1 520 dòng → 1 520 nhóm | **2 nhóm** |
| nhóm lớn nhất | 1 dòng | **1 519 dòng** |

**Tên chat không mất:** mỗi nhóm vẫn in `· vd: A, B, C, D` (tối đa 4), và `auditPush()` chạy
**trước** bước gộp ⇒ file `.txt` vẫn ghi đủ từng chat.

**Nghiệm thu:** `node tools/test-w135.mjs` → **18 đạt · 0 hỏng**. Test bóc **nguyên văn**
`VOLATILE_NUM` + `groupKeyOf` từ file phát hành rồi chạy trên **chính 3 352 dòng log của người dùng**.
Đột biến: bỏ luật `· vd:` ⇒ **1 đỏ**; bỏ luật tên chat ⇒ **4 đỏ**.

**Bẫy đã mắc trong test (lần 1):** `l.split('] ')[1][0]` lấy ký tự của `[10434/10434]` chứ **không phải
tag** ⇒ tách sai nhóm ⇒ đo ra 1 322 nhóm (sai). Tag thật nằm ngay sau dấu `] ` **đầu tiên**.

**Bản phát hành:** `release/botfake-ext-w135/` (`1.93.14-W200.135-LOGGON`).
`w134` giữ `W200.134-DOCIDOFF`, `w133` giữ `W200.133-EXTTRIAL`. `stable` md5 không đổi.

## 9.17 — W136 "xử lý đúng ca chết". Bốn lỗi thật đứng sau "báo không rõ".

**Yêu cầu của người dùng:** *"tôi cần nó xử lí đúng những ca chết (khách chặn thật hoặc các lí do
đúng) thay vì chỉ đơn giản báo không rõ rồi quăng hết vào cần gửi tay rất dở hơi"*.

**Đo trên 38 log người dùng đã gửi (43 435 chat bị đẩy vào 🖐 CẦN GỬI TAY):**

| lỗi | số đo | hậu quả |
|---|---|---|
| **① `hasExt1545 is not defined`** | **4 248 dòng · 2 507 chat** (log 22/11 17:46, 21:19) | mã tự văng ⇒ chốt ⚠ ⇒ vào danh sách gửi tay **oan** |
| **② API quá hạn/lỗi mạng chỉ `logLine`** | **1 126/2 000 chat** trong 🖐 **không có lý do, không có giờ** | không truy được nguyên nhân (ca "Hoà Dũng" 20 008 ms) |
| **③ `1545012` bị coi là "khách chết"** | `isDefinitiveNotSent` trả `true` dù chú thích ghi `transientError` | lỗi TẠM THỜI ⇒ ghi sổ "FB từ chối" **vĩnh viễn** ⇒ đóng mọi cổng bù |
| **④ 🖐 cắt ở 2 000 · tính từ bảng in sớm · lẫn ca FB chết** | **12 912 chat (30 %) biến mất khỏi file**; 1 580 ca FB báo không nhận nằm chung | cầm file .txt **không biết gửi tay cho ai** |

**Gốc ①:** `const hasExt1545` khai báo trong khối `if (!sockRetryBudgetAllows(...))` (dòng ~5551,
khối đóng ~5606) nhưng dùng ở dòng ~5646 — ngoài khối. Chỉ là biến cục bộ tính từ
`window.__ExtensionAdapter__` ⇒ khai báo lại đúng phạm vi là cùng một giá trị.

**Đã sửa 7 chỗ** (chi tiết trong `release/botfake-ext-w136/README-LOAD-UNPACKED.txt`):
① khai báo lại `hasExt1545` · ② hai nhánh API timeout/lỗi mạng dùng `logFailGrouped` +
hằng `API_FETCH_TIMEOUT_MS = 20000` · ③ `1545012` trả `false` · ④ `noteFbDead()` + mục
"⛔ FB BÁO KHÔNG NHẬN" · ⑤ `countResendSplit()` lọc theo trạng thái **mới nhất** · ⑥ bỏ cắt
2 000 + kèm lý do từng ca (`lastReasonOf`) · ⑦ mục ⛔ trong file `.txt`.

**Đo lại trên chính log 12:19:** 🖐 **4 125 khai / 2 000 in** ⇒ **4 046 khai / 4 046 in**,
mục ⛔ **1 564 chat**.

**Không đổi đường gửi:** `fetch(` 15=15 · `reply_inbox` 10=10 · `scheduleBuRetry(` 16=16 ·
`scheduleSocketVerify(` 3=3 · `markDelivered(` 24=24 · `acquireOutbound(` 12=12 ·
`stable` md5 không đổi. `noteManualResend` giảm đúng 1 (ca FB chết → `noteFbDead`).

**Nghiệm thu:** `test-w136` **29/29** · `test-w133` 25/25 · `test-w134` 14/14 ·
`test-w135` 14/14 · `test-verify` 453/453. Test bóc nguyên văn hàm từ file phát hành và chạy trên
log thật, **có đối chứng**: bản W135 phải TRƯỢT phép kiểm phạm vi biến (bắt được dòng 5646, 5659).
Đột biến: bỏ khai báo ⇒ 2 đỏ · `1545012` trả `true` ⇒ 2 đỏ · trả lại cắt 2 000 ⇒ 1 đỏ ·
bỏ lọc "đã có kết luận" ⇒ 1 đỏ.

**RÚT LẠI KẾT LUẬN SAI (của chính tôi, ở lượt trước):** tôi đã khẳng định *"file .txt chưa bao giờ
ghi mục DÒNG THỜI GIAN và TỔNG THEO CHAT"*. **SAI.** Hai mục đó **vốn có** — đo trên chính log
12:19: dòng **5 425** và **21 683**. Nguyên nhân sai: tôi chỉ quét tiêu đề bắt đầu bằng `=== `
nên bỏ sót tiêu đề bắt đầu bằng `--- `. Một bản vá cho việc này đã được viết rồi **gỡ bỏ**; test
`test-w136` nay khoá lại sự thật này bằng một ca đối chứng ("bản cũ CŨNG có 2 mục đó").

**CÒN LẠI — chưa làm:** **792 chat (40 % của 2 000 ca đã phân loại) "Socket mất ACK mà chưa từng
thử kênh thứ 2"**. Nhóm tương đương đã đo cứu **81,6 %** (18 756/22 982 lần GỬI CỨU trên 38 log).
Muốn tự xử lý phải **thêm 1 lệnh gửi mỗi ca** ⇒ đụng chỗ có thể sinh tin trùng ⇒ chờ duyệt riêng.

## 9.18 — W137 "đếm đúng": 6 lỗi số liệu + 2 lỗ hổng của chính cơ chế đo.

**Yêu cầu của người dùng:** *"xử lí hết cho tôi"* — sửa **tất cả** các việc đã nêu ở lượt đọc log
08:22 (lô 17 189) và 08:30 (lô 1 467), không chờ duyệt từng việc.

Nguyên tắc của bản này: **không có con số nào được in ra mà không có bộ đếm đứng sau nó**, và
**không kết luận nào được in ra khi mẫu chưa đủ**. Không thêm một lệnh gửi nào.

### ① ACK bị cộng đôi — nguồn của mọi số sai sau đó

ĐO ĐƯỢC (log 08:22, lô 17 189): `📡 ACK OK/rejected/no-ACK 2 443/0/15 697` nhưng lô chỉ phát
**16 987** lệnh Socket và có `ACK MUỘN 1 154`. Tổng ACK ghi được **18 140 = 16 987 + 1 153**.

Gốc: `classify` chạy **hai lần** cho cùng một tin khi ACK về muộn hơn hạn giữ slot —
① `publishPromise` hết hạn ⇒ `classify({timedOut:true})` ⇒ `'noack'`;
② gói `/ls_resp` thật về trong cửa sổ nghe ⇒ `lateP` ⇒ `classify(resp, true)` ⇒ `'ok'`.
Cả hai lần đều gọi `recordSocketAckOutcome`.

| số in trong log | trước W137 | sau W137 (đo trên cùng lô) |
|---|---|---|
| no-ACK | 15 697 | **≈ 14 543** |
| tổng entry ACK | 18 140 (> 16 987 lệnh) | **16 987** (= số lệnh) |
| ACK TB | **1 239 ms** | **≈ 13 947 ms** (= p50 thật của lô) |

Sửa: `bookAck()` — mỗi tin chỉ **ghi số** một lần; lần phân xử thứ hai vẫn chạy đủ để `lateApply`
áp ✅/❌ thật (không đổi quyết định gửi). Đếm riêng `sockLateReclass` (số lần phân xử lại) và
`sockLateRebook` (số lần **đã chặn** ghi số) — hai số này phải bằng nhau để chứng minh đã sửa.

### ② Mẫu số của "ACK TB" là tổng số ACK, không phải số ca đo được

`socketAckMsTotal` chỉ cộng cho `ok/rejected` (đúng: `noack` mang **thời gian hết hạn chờ**, không
phải thời gian ACK) nhưng mẫu số lại là 18 140 (gồm 15 697 no-ACK) ⇒ 1 239 ms vô nghĩa.
Nay chia cho `sockAckMsSamples` (đếm thật) và **in kèm mẫu số** ngay trên dòng 📡.

### ③④ "Cùng nội dung" không phải "tin này đã đi"

ĐỌC LẠI 4 log, mục DÒNG THỜI GIAN: có chat có **2 dòng ✅** (vd `Kim Oanh`, `Huong Nguyen`, log
04/12 08:30) — **không** phải gửi lặp, mà vì nội dung là câu mẫu dùng lại. Hai đường có thể gán
một tin cũ cho lần gửi mới:
* `historyVerdict`: `normMsg === want` nhận **mọi** tin của page trùng nội dung; biên thời gian chỉ
  so với **mốc của lô**, không so với `sentAt` của chính ca.
* `snippetVerdict`: biên **−60 s**; và **bỏ lọc hoàn toàn** khi `sentAt` rỗng hoặc `updated_at` NaN.

Hậu quả kép: chốt ✅ oan, **và** cổng chống lặp thấy "đã có tin" ⇒ huỷ một lần bù ĐÚNG ⇒ mất tin.
Nay cả hai dùng chung `histTimeIsThisSend()`: tin khớp nội dung chỉ là bằng chứng nếu mốc nằm
trong `[sentAt − 5 s, sentAt + 120 s]`; thiếu mốc ⇒ `'unknown'` (giữ ⚠). Đếm được
`histOffWindow`, `snipNoClock`, `snipOffWindow`.

### ⑤ `rejectedTotal` chưa bao giờ được reset

Lô **1 467 chat** in `7 263 ca FB đã từ chối` (nối tiếp số của lượt trước) trong khi
`ACK rejected 1 261`. Khối reset chỉ xoá `fbRejectedIds` + `blockedBu`. Cùng bệnh đã sửa cho
`extTry1545.tried` (v1.92.49) nhưng bỏ sót đúng biến này. Nay reset đủ, và thêm `noteDup` (số lần
ghi lặp cho chat đã có) để giải thích được khoảng chênh với `ACK rejected`.

### ⑥ "Nút cổ chai là Extension" in ra khi chỉ có 1–2 ca

Log 08:30: `🛰 Ext: p90 3,8 s · đỉnh in-flight 15/48 (làn CHƯA đầy ⇒ nút cổ chai là Extension)`
trong khi **chỉ 2 ca đi Ext**. Nay chỉ kết luận khi ≥ 20 ca gửi được qua Ext **và** ≥ 30 mẫu phản
hồi; chưa đủ thì in số + `⚠ MẪU QUÁ NHỎ ⇒ CHƯA kết luận được`.

### ⑦ Ngân sách dò Ext: đóng được nhưng **không có đường mở**

`extFallback1545Allowed()` trả `true` khi `sinceProbe >= PROBE_REOPEN_EVERY` — nhưng
**`sinceProbe` không có chỗ nào `++`** trong toàn file. Cộng với việc `closed` được **giữ qua các
lượt**, một lần đóng là **đóng vĩnh viễn**. ĐO ĐƯỢC trên log 08:30: mọi dòng ⚠ đọc được đều là
`FB báo không nhận ở kênh ext · Extension chưa được thử (ngân sách dò đang đóng)` — trong khi Ext
vẫn gửi được 2 tin ở chính lô đó.

Sửa, không thêm lệnh gửi nào (chỉ mở lại đường **thử đã có**): `noteExt1545Skip()` tăng
`sinceProbe` đúng ở 3 nhánh bỏ ca ⇒ cửa dò-lại chạy được; cứu được 1 ca ⇒ **mở ngân sách ngay**;
đầu mỗi lượt ngân sách **đo lại từ đầu** (giữ `closedWhy` + in lý do cũ). Ngân sách vẫn tự đóng
theo `PROBE` / `STREAK_MAX` trong cùng lượt nếu Ext thật sự bị chặn.

### ⑧ Đối soát "sót" — đúng định nghĩa của người dùng

Log 08:30: `⚠ Không rõ 1 270` nhưng 🖐 chỉ có **1 268** chat (id duy nhất). Nay có
`countUnsureNotListed()`: quét `uncertainIds`, trừ ca đã có kết luận cuối, trừ ca có trong danh
sách gửi tay ⇒ số còn lại là **sót** (người dùng không thấy để gửi tay). Chỉ ĐỌC, in ở TỔNG HỢP,
nghiệm thu phải **= 0**.

**Nghiệm thu:** `test-w137` **54/54** · `test-w136` 29/29 · `test-w133` 25/25 · `test-verify`
453/453. `test-w137` bóc nguyên văn `bookAck`/`classify`/`historyVerdict`/`snippetVerdict`/
`extFallback1545Allowed`/`noteExt1545Skip`/`countUnsureNotListed` từ file phát hành rồi chạy trên
**ca dựng từ chính số của log 08:22/08:30**, và đối chứng số lệnh gửi với bản W136 trước khi sửa:
`fetch(` 15=15 · `reply_inbox` 10=10 · `scheduleBuRetry(` 16=16 · `scheduleSocketVerify(` 3=3 ·
`markDelivered(` 24=24 · `acquireOutbound(` 12=12 · `publish(` 5=5 · `stable` md5 không đổi.

**Bản phát hành:** `release/botfake-ext-w136/` (`1.93.15-W200.137-COUNTFIX`).

**RÚT LẠI (lần 15):** lượt trước tôi nói *"1 268 ca ⚠ là do ngân sách dò Ext đóng"*. Hướng thì
đúng, nhưng **con số 1 268 tôi suy từ chính câu log, không phải từ một bộ đếm** — và trong file
log chỉ có **9 dòng gộp** mang câu đó. Từ W137 việc này có bộ đếm thật
(`extTry1545.skippedClosed`) để lần sau không phải suy.

## 9.19 — W138 "vì sao gửi chậm khi gửi tin trong 24h". Đo trên HAR, không suy đoán.

**Câu hỏi của người dùng:** *"vẫn chưa xử lí được vụ gửi chậm khi gửi tin trong 24h nhỉ"*.

### Dữ kiện 1 — tương quan: đi API càng nhiều thì chốt càng chậm (41 log)

Lô **toàn chat trong 24h** (đi làn API) chậm **17–40×** so với lô đi Socket:

| log | n chat | kênh thành công | tốc độ chốt |
|---|---|---|---|
| 03/12 12:19 | 10 434 | Socket 5 039 · **API 1** | **203,8/giây** |
| 01/12 20:38 | 611 | **API 494** · Socket 35 | **5,19/giây** |
| 01/12 21:03 | 623 | **API 586** · Socket 36 | **5,61/giây** |
| 04/12 08:08 | 191 | **API 168** · Socket 21 | **5,46/giây** |
| 22/11 20:05 | 90 | **API 85** · Socket 4 | 14,46/giây |

Cùng thời gian đó, làn Socket vẫn phát **134–225 lệnh/giây** và làn Ext trống — nghĩa là **không
phải** máy yếu, không phải bộ điều phối wave, không phải làn bị bóp.

### Dữ kiện 2 — HAR một lượt gửi (`send400.har`: 170 ca / 15,4 s): độ trễ nằm ở **chờ ống HTTP**

| chỉ số của 170 POST `/messages` | đo được |
|---|---|
| **`blocked` — chờ ống (xếp hàng trong trình duyệt)** | **p50 16 805 ms · p90 18 188 ms** |
| `wait` — server Pancake xử lý | **p50 1 114 ms** |
| `receive` | 1,2 ms |
| ⇒ chờ ống chiếm | **91,7 %** tổng thời gian request |
| **số request THẬT SỰ nằm trên dây cùng lúc** | **4–7** (phân bố 5:156 · 6:146 · 7:8) |
| cùng lúc, `fill_admin_name` (191 request, **cùng host**) | p50 **40 ms**, blocked p50 19 ms |

Hai số cuối là mấu chốt: **mọi request `/messages` (dù chỉ 4–7 cái cùng lúc) đều xếp hàng ~17 s**,
trong khi 191 request khác **cùng host** chạy trong 40 ms. ⇒ Không phải server Pancake chậm, không
phải mạng người dùng chậm, mà là **xếp hàng ở tầng request của `/messages`**.

### Dữ kiện 3 — "trần 6 ống của Chrome" KHÔNG đúng với host này

Chrome giới hạn 6 kết nối/host cho HTTP/1.1, **nhưng** `send400.har` đo được **7 request
`/messages` nằm trên dây cùng lúc** và **13,0 ống thực dùng** (tổng giây-trên-dây ÷ thời gian lô).
⇒ Chính script đã ghi trong chú thích `HTTP1_MAX_CONNECTIONS = 6`, nhưng số đo nói host này được
cấp **≈13 ống**. Vì vậy **"kẹp làn 96 → 6" là thuốc SAI**: nó bóp thông lượng mà không giảm
`blocked` (vì blocked do **số request đang chờ**, không do số ống).

### Dữ kiện 4 — lỗi thứ tư của cùng một bộ đo (và là lý do 41/41 log in "entry 0")

`\u{1F50C} GIAO THỨC: CHƯA ĐO ĐƯỢC (entry 0)` xuất hiện trong **cả 41 log**. Gốc: hàm
`startApiProtoObserver()` (viết ở W126 chính vì buffer 250 entry) **không có một lời gọi nào**.
Đường dự phòng `noteApiProtocol()` cũng mù: nó hỏi `getEntriesByType('resource')` ngay sau khi
`fetch` resolve — lúc đó entry **chưa được ghi**, và 191 `fill_admin_name`/lượt đã đẩy hết entry
`/messages` ra khỏi buffer 250.

### Đã sửa (W138) — chỉ ĐO và ĐỔI ĐÚNG MỘT HÀNH VI (mặc định vẫn như cũ)

① **Bật thật** `startApiProtoObserver()` ở đầu lượt; thêm đếm resource cùng host.
② Dòng `🔌` in **lý do cụ thể** (`bộ đo CHƯA bật` / `đã bật, chưa có mẫu /messages nào`).
③ `applyApiProtoCap()` **KHÔNG tự kẹp về 6 nữa** (mặc định giữ 96) — vì đo được trần ~13 ống.
④ Thêm ô **`🚧 Ép 6 ống (để đo)`** (mặc định TẮT): bật để so `blocked` p50 giữa làn 96 và làn 6
   trên cùng một lô. **Đây là phép đo, không phải bản tối ưu.**
⑤ TỔNG HỢP in thêm **`🚧 XẾP HÀNG (chờ ống HTTP) TB/p50 … · server TB …`** + câu kết luận phân
   biệt 2 tầng, khi có ≥ 8 mẫu.

**Không đổi đường gửi:** `fetch(` 15=15 · `reply_inbox` 10=10 · `scheduleBuRetry(` 16=16 ·
`markDelivered(` 24=24 · `acquireOutbound(` 12=12 · `apiSendLane(` 1=1 · số lời gọi
`apiSendLane.setLimit(` 1=1 · `publish(` 5=5 · `stable` md5 không đổi.

**Nghiệm thu:** `test-w138` **35/35** (đọc lại chính HAR để khoá các con số trên, không "truyền
miệng") · `test-w137` 54/54 · `test-w136` 29/29 · `test-w133` 25/25 · `test-verify` 453/453.

### CÒN LẠI — phải đo mới dám sửa

Câu hỏi chưa trả lời được bằng dữ liệu hiện có: **vì sao `blocked` của `/messages` là 17 s trong
khi request khác cùng host là 40 ms**. Hai giả thuyết còn sống, cả hai đều **cần một lần chạy có
bật `🚧 Ép 6 ống`** để tách:

* **(a)** 96 làn gửi dồn vào `fetch` cùng lúc ⇒ hàng đợi **trong Chrome** cho nhóm request này.
  Nếu đúng: làn 6 phải làm `blocked` p50 **giảm mạnh** và tốc độ chốt **không giảm**.
* **(b)** `/messages` bị chặn ở tầng khác (service worker của extension, hoặc connection affinity
  của HTTP/1.1 với `keep-alive`). Nếu đúng: làn 6 **không đổi** `blocked` ⇒ phải đi tìm chỗ khác,
  và hướng đúng là giảm **số request** chứ không phải tăng làn.

Không kết luận trước khi có số của lần chạy đó.

### 9.19b — Bẫy đã mắc khi viết bộ nghiệm thu: "trên dây = 78"

Lần đầu viết `test-w138`, tôi đếm chồng nhau bằng **`blocked` của từng request** làm trục thời
gian và ra **78 request cùng lúc** — trông rất hợp lý để "chứng minh" trần ống cao. **Sai.**

`blocked` là **khoảng thời gian chờ**, không phải **mốc**. 170 request phát ở 170 thời điểm khác
nhau, nếu dựng chúng trên cùng một trục `0…blocked` thì chúng chồng lên nhau một cách giả tạo
(cả 170 cái đều "chờ ở giây 17–18"). Đúng phải là:

```
mốc lên dây  = startedDateTime − base + blocked      ← tuyệt đối trong lô
mốc rời dây  = mốc lên dây + wait + receive
```

| cách tính | ra |
|---|---|
| chỉ dùng `blocked` làm trục | **78** (SAI) |
| dùng mốc tuyệt đối + sự kiện ±1 | **7** (khớp số đã báo cáo) |

Script **không** mắc bẫy này: `_onAir` đẩy `en.requestStart` / `en.responseEnd`, cả hai đều là mốc
tuyệt đối so với `performance.timeOrigin`. `test-w138` giờ khoá cả hai chiều: (a) hàm cho ra 7 khi
dùng mốc tuyệt đối, (b) hàm cho ra 78 khi bỏ mốc tuyệt đối, để lần sau không ai "sửa" theo hướng 78.

**Bài học lặp lại lần thứ tư trong hồ sơ này:** một con số đẹp không phải bằng chứng. Cùng họ với
"9 mẫu ⇒ 0 tin/giây", "13/36 request ⇒ 36 %", "chỉ cần cắt làn cho khớp cửa sổ 12 s".

## 9.20 — W139 "lô 4 629 chat: chậm ở đâu". Đo trên log thật, tách 2 pha.

Log: `botfake-log-20261204-092051.txt`, bản **1.93.16-W200.138**, 4 629 chat, page có **1 ảnh**
("câu 106 · 1 đoạn, 1 ảnh"). Người dùng: *"tốc độ nói chung là chậm, gửi 10–20k tin chắc mất cả tiếng"*.

### Số đo (đếm từ 5 093 dòng sổ kiểm chứng, không lấy từ dòng tự khai)

| | |
|---|---|
| ✅ thành công | **3 355 / 4 629 = 72,5 %** (Socket 3 354 · API 1) |
| ❌ lỗi | **1 271 (27,5 %)** — khớp dòng TỔNG HỢP, sổ đếm đúng |
| thời gian | **324,3 s** · phát lệnh 326 s |
| **ĐỈNH 10 giây** (cửa sổ trượt) | **262 tin = 26,2 tin/s** |
| TB toàn lô | 14,1 tin/s (3 355 tin / 238 s) |

**Phân bố theo thời gian — đây là chỗ quyết định:**

| pha | ✅ | ❌ | kết luận |
|---|---|---|---|
| 0 → 237 s (73 % thời gian) | **3 355** | **5** | 99,85 % thành công, đỉnh 26,2 tin/s |
| 237 → 324 s (27 % thời gian) | **0** | **1 265** | chuỗi ❌ dài **1 265 ca liên tiếp**, 15,2 dòng/s, **không một ca nào thành công** |

### Kết luận 1 — ẢNH KHÔNG PHẢI nguyên nhân
Ảnh đi ở pha đạt **99,85 % thành công / 26,2 tin/s**. Nếu ảnh chậm, con số đó không thể cao như vậy.
Chậm nằm ở **27 % thời gian cuối lô, nơi 100 % là ❌**.

### Kết luận 2 — "10–20k tin mất cả tiếng" chỉ đúng NẾU tỉ lệ lỗi vẫn 27,5 %

Ngoại suy từ chính đỉnh đo được (không phải cảm tính):

| khối lượng | ở ĐỈNH 26,2 tin/s | ở TB 14,1 tin/s |
|---|---|---|
| 10 000 tin | **≈ 6,4 phút** | ≈ 11,8 phút |
| 20 000 tin | **≈ 12,7 phút** | ≈ 23,6 phút |

⇒ Cả hai đều **dưới một tiếng**. Cái làm "mất cả tiếng" là **phần cày ca chết**: 27,5 % ca lỗi
kéo theo 87 s cuối lô chỉ toàn ❌. Muốn nhanh hơn thì phải **cắt số ca lỗi**, không phải tăng làn
(tăng làn chỉ đẩy nhanh cả phần lỗi, và mỗi ca lỗi vẫn tốn 2 lần thử + kiểm chứng).

### Lỗi gì? (đếm theo nhóm, log này)
| ca | lý do |
|---|---|
| **1 072** | `Socket: FB từ chối lần 1` — FB trả lời dứt khoát, không bắn lại Socket, Ext đã đóng ngân sách |
| **197** | `Extension: Người này hiện không có mặt` |
| 2 | `Ext: Không tìm thấy thread_id \| socket: không gid` |

### Kết luận 3 — 1 269 ca RƠI KHỎI MỌI DANH SÁCH (lỗi thật, đã vá)
TỔNG HỢP in `⛔ FB BÁO KHÔNG NHẬN: 0 chat` **trong khi có 1 269 ca đã hết đường**, và
`🖐 CẦN GỬI TAY: 3 chat`. Gốc: `noteFbDead()` chỉ được gọi ở 2 chỗ, còn **nhánh chốt ❌ trực tiếp**
vì FB từ chối thì không gọi ⇒ sổ rỗng ⇒ người dùng không có cách nào đối soát 1 269 ca đó.
Nay đẩy vào sổ **ngay tại chỗ chốt ❌**, giữ nguyên nhãn ❌ và số đếm lỗi.

### Đã sửa (W139) — chỉ ĐẾM và IN
① `phaseStat` + `notePhase()` nối vào **đúng chỗ ghi sổ** (`markDelivered` cho ✅, `logFailGrouped` cho ❌) ⇒ một nguồn số.
② Dòng `⏱` in thêm **`🚦 2 PHA`**: số ✅ · TB tin/s · **ĐỈNH 10 s** (cửa sổ trượt thật) · số ❌ sau ✅ cuối · chuỗi ❌ dài nhất + câu kết luận.
③ Vá sổ "FB BÁO KHÔNG NHẬN" cho nhánh chốt ❌ trực tiếp.

**Không đổi một lần gửi nào:** `fetch` 15=15 · `reply_inbox` 10=10 · `scheduleBuRetry` 16=16 ·
`markDelivered` 24=24 · `acquireOutbound` 12=12 · `apiSendLane` 1=1 · `setLimit` 1=1 ·
`publish` 5=5 · `logFailGrouped` 61=61 · `API_SEND_PARALLEL` vẫn 96 · `stable` md5 không đổi.

**Nghiệm thu:** `test-w139` **38/38** (phát lại chính log này qua mã đã ship: ra đúng 3 355 ✅ /
1 271 ❌ / đỉnh 262 / chuỗi ❌ 1 265) · w138 50/50 · w137 54/54 · w136 29/29 · w133 25/25 · verify 453/453.

### CÒN LẠI — cần quyết định của người dùng, KHÔNG tự sửa
1 072 ca "FB từ chối" là **tín hiệu thật từ FB**, không phải lỗi script. Script đã đi đúng: không
bắn lại Socket (0/72 cứu được), Ext đã đóng ngân sách sau 200 ca cứu 0. Nhưng có **2 hướng tăng
tốc** cần duyệt riêng vì đụng pacing/quy tắc gửi:
- **(a)** chốt ❌ ngay từ lần từ chối đầu cho nhóm đã đo 0 % cứu được (bỏ hẳn 200 ca dò Ext mỗi lô);
- **(b)** ngừng *thử* nhóm chat đã từ chối ở lô trước (nhớ theo `thread_id` qua localStorage) —
  giảm thẳng 27,5 % khối lượng, nhưng phải chấp nhận "có thể bỏ sót ca FB đổi ý".

## 9.21 — W140 "TÌM LÝ DO CHÍNH GÂY GỬI CHẬM". Quét lại TOÀN BỘ 44 log + 12 HAR.

Người dùng bác cả hai hướng (a)/(b) ở §9.20 và yêu cầu phân tích lại toàn bộ. Đã dựng
`tools/measure-speed.mjs` để **mọi kết luận về tốc độ đi qua đúng một chỗ đo**, in ra 4 tầng
thời gian tách bạch thay vì một con số tổng.

### Bảng chính (44 log, quy về "lệnh/ca" để so được giữa các lô)

| log | n | lệnh/ca | phát/s | ok/s | %noACK | %thời-gian-bị-cổng-giữ |
|---|---|---|---|---|---|---|
| 22/11 13:46 | 941 | **1,00** | **304** | 31,6 | 0 % | 0 % |
| 22/11 21:19 | 6 676 | **1,00** | **260** | **172,1** | 0 % | 91 % |
| 19/11 20:34 | 11 680 | **1,00** | **260** | **164,8** | 0 % | 93 % |
| 21/11 19:46 | 4 281 | **1,00** | 218 | 105,8 | 38 % | 90 % |
| 03/12 12:19 | 10 434 | **1,00** | 246 | 98,4 | 32 % | 0 % |
| 17/11 16:27 | 6 015 | **1,00** | **19** | **4,0** | **98,6 %** | 79 % |
| 16/11 17:03 | 13 204 | **1,00** | **18** | 11,9 | 3 % | 80 % |
| 17/11 16:27 (b) | 12 020 | **1,00** | **17** | 9,3 | 25 % | 90 % |
| 17/11 16:27 (c) | 8 249 | **1,00** | **16** | 8,9 | 94,5 % | 97 % |

**Toàn bộ 44 log đều có `lệnh/ca = 1,00`.** Không lô nào gửi 2 lần cho một ca (ngoài 2 lô
bù/kiểm chứng nhỏ). ⇒ **Số lần thử không phải nguyên nhân.** Loại bỏ.

### Bảng thời gian — tầng nào chiếm bao nhiêu

| tầng | đo được | do ai quyết định |
|---|---|---|
| **Cổng wave giữ** | **50–98 % thời gian phát lệnh** (p50 ≈ 80 %) | script (đã có 3 bộ đếm riêng, đọc được) |
| **Đuôi chờ xác nhận** | 0–74 % tổng (p50 38 %); lô chờ nhiều nhất = 1270 ⚠ | FB trả lời chậm / không trả lời |
| **Phát lệnh** | 3–304 lệnh/s — **chênh 100 lần giữa các lô** | năng lực của kênh tại thời điểm đó |

### KẾT LUẬN: có HAI lý do, không phải một

**(1) Năng lực đường gửi sụp theo thời gian — đây là lý do CHÍNH, và script không sửa được.**
Cùng script, cùng 1 page, cùng 163 slot đang bay, cùng làn 256×1, cùng `lệnh/ca = 1,00`:

| ngày | phát/s | ok/s |
|---|---|---|
| 19/11 | **260** | **165** |
| 20/11 | 217 | 84 |
| 21/11 | 218 | 106 |
| 22/11 | 260 | 172 |
| 01/12 | **8** | 4,5 |
| 16/11 | 18 | 11 |
| 17/11 | 16–19 | 4–9 |

Chênh **~15 lần**. Ngưỡng ở đâu: `phát/s ≈ 160–300` là kênh khoẻ; `≈ 16–20` là **đúng 1/15**.
Khi kênh yếu, mỗi lần thử chiếm slot lâu hơn ⇒ 163 slot không đủ ⇒ cổng wave bị giữ 20–105 s/lần.
Ba biến từng bị nghi đều **không tương quan** (n đo trên 33–40 lô):

| biến | r với phát/s | |
|---|---|---|
| % no-ACK | −0,16 | ❌ không phải |
| ACK TB (ms) | +0,00 | ❌ không phải |
| % thời gian bị cổng giữ | +0,36 (ngược dấu) | ❌ là TRIỆU CHỨNG, không phải nguyên nhân |
| số page / ảnh / "vắng mặt" / Ext / API | −0,11 … −0,25 | ❌ không phải |

**(2) Kênh API giữ đúng trần 120 ms/lệnh.**
Đo chính xác: lô 01/12 = **8,2 lệnh/s** = **121,9 ms/lệnh**; lô 01/12 (b) = **8,4 lệnh/s** = 119,0 ms.
Log in `gap kế tiếp 120ms` — đúng giá trị `PACE` của làn API. ⇒ làn API **không hề chậm**; nó bị
trần 8,3 lệnh/s do chính mình. Vì vậy mọi lô đi API 100 % **không thể** nhanh hơn ~8 lệnh/s
(600 ca ≈ 72 s). Đây là "chậm đúng thiết kế", khác hẳn (1).

### Ngoại suy cho 10k–20k tin (chỉ tính 24 lô no-ACK < 10 %, vì lô bị FB chặn thì số vô nghĩa)
```
lệnh/s: tốt nhất 304 · p50 80 · TB 108
10 000 ca ⇒ 0,5 phút (tốt nhất) · 2,1 phút (p50) · 1,5 phút (TB)
20 000 ca ⇒ 1,1 phút (tốt nhất) · 4,2 phút (p50) · 3,1 phút (TB)
```
⇒ "cả tiếng" chỉ xảy ra khi kênh ở mức 16–20 lệnh/s (giai đoạn 16–17/11 và 01/12). Đó là **sự cố
năng lực**, không phải giới hạn của script. Script hiện đạt 260 lệnh/s / 172 ok/s ở lô tốt nhất.

### Đã làm (W140) — chỉ THÊM ĐO, không đổi đường gửi
`tools/measure-speed.mjs`: đọc mọi log, in 4 tầng + ngoại suy, tự chọn lô "khoẻ" để ngoại suy.
Nay muốn trả lời "vì sao chậm" thì chạy 1 lệnh và đọc đúng tầng, không suy đoán.

### RÚT LẠI
Ba kết luận trước đó **đều sai** và được rút lại công khai:
1. "kẹp làn 96→6 cho khớp trần 6 ống" — trần thật ~13 ống (§9.19).
2. "chậm vì gửi ảnh" — pha gửi ảnh đạt 99,85 % (§9.20).
3. "cổng wave giữ lâu là nguyên nhân" — r = 0,36, cổng bị giữ **vì** kênh chậm, không phải ngược lại.

### CÒN LẠI — cần một dữ kiện nữa mới chốt được "vì sao kênh sụp"
Cần **1 HAR có ghi WebSocket trong lúc gửi chậm** (như `guisot.har`/`batmesss.har` đang có).
Ba HAR hiện có ghi 33/32/6 khung gửi, vòng phản hồi p50 **186–198 ms**, nên chúng là lô khoẻ.
Với HAR của một lô 16–20 lệnh/s, sẽ tách được dứt điểm:
- nếu vòng phản hồi WS **không tăng** ⇒ nghẽn ở phía script/trình duyệt (mở ống, hàng đợi, CPU);
- nếu vòng phản hồi **tăng lên ~1–7 s** ⇒ nghẽn ở FB/edge (throttle) ⇒ phải **giảm** nhịp chứ
  không tăng, và phải chấp nhận trần thấp hơn.

## 9.22 — W141 "gửi không được trong khi khách không chặn". Truy đến CÙNG nguồn nhãn.

Khiếu nại: *"vẫn xảy ra tình trạng gửi không được trong khi khách không chặn"*.

### Việc đầu tiên: tách nhãn "khách không có mặt" theo NGUỒN (44 log)

| nguồn | số dòng | ai kết luận |
|---|---|---|
| **Extension — mã `1545041` của FB** | **16 094** | FB trả lời trực tiếp |
| **Socket — nhãn `"khách hiện không có mặt / đã khóa nick"`** | **1 328 (7,6 %)** | **chính script tự suy** |
| API `(#551)` | 987 | FB trả lời trực tiếp |
| API `(#10)` kiểm soát thread | 6 | FB trả lời trực tiếp |

94,9 % nhãn là **FB nói**. Nhưng 1 328 ca là **script tự đặt nhãn** — và trước W141 **không có
cách nào phân biệt** hai loại này trên log, vì TỔNG HỢP chỉ in một con số `❌ Lỗi` gộp.

### Pancake tự đánh giá thế nào? — `can_inbox=false 0 / 5 902`

Trường `can_inbox` (Pancake dùng để nói "page còn quyền nhắn khách") xuất hiện trong **30 log**,
tổng **5 902 ca**, và **false đúng 0 ca**. Tức **Pancake chưa từng nói khách nào bị chặn** ở bất kỳ
lô nào — trong khi cùng các lô đó có 25 160 dòng "không có mặt". Hai nguồn tin **mâu thuẫn nhau**,
và trước W141 không log nào in ra chỗ mâu thuẫn đó.

### Lỗi thật hay lỗi giả? — đo được, và đây là giới hạn của dữ liệu hiện có

| phép đo | kết quả | đọc thế nào |
|---|---|---|
| ❌ "không có mặt" rồi ✅ **trong CÙNG lượt (≤5 phút)** | **0 ca** | không có bằng chứng "chốt ❌ oan" trong lượt |
| ❌ rồi ✅ ở **lượt khác**, cách < 24 h | 1 994 ca | **KHÔNG kết luận được** — cửa sổ 24 h tính theo tin cuối của **khách**, không theo tin mình gửi |
| ❌ mà trước đó **không** có ✅ nào trong 24 h | 24 375 ca | hợp lệ nếu khách im > 24 h / đã chặn |

⇒ Dữ liệu log **không đủ** để khẳng định script chốt oan. Vì vậy W141 **không sửa một nhánh
quyết định nào**; nó làm cho lần chạy sau **tự trả lời được** câu hỏi này.

### Đã sửa (W141) — chỉ ĐẾM và IN

① `rejSource` đếm nhãn từ chối **theo nguồn**: `Socket(script tự suy)` · `Ext(1545041 thật)` ·
   `API(#551)` · `API(#10)` — phân loại **Socket trước Ext** vì nhãn Socket cũng chứa chữ
   "không có mặt" (nếu phân loại sai thứ tự, 1 328 ca Socket sẽ bị đếm oan vào Ext).
② `canInboxByConv` lưu `can_inbox` **theo từng ca**; mục `⛔ FB BÁO KHÔNG NHẬN` in kèm cho từng ca:
   `can_inbox=TRUE (Pancake nói khách VẪN nhận được ⇒ ❌ này BẤT THƯỜNG)` / `false` / `?` (không đoán).
③ TỔNG HỢP in thêm khối `⛔ NGUỒN TỪ CHỐI: Socket(tự suy) n · Ext(1545041 thật) n · API(#551) n`
   + `can_inbox của CHÍNH các ca đó: false n/N` + câu "n ca do SCRIPT kết luận, không do FB".

**Đính chính:** chú thích cũ trong mã khẳng định *"HAR: can_inbox có mặt trong 91/91 lần đọc tin
(4 false / 87 true)"*. Kiểm lại **toàn bộ 12 HAR trong repo: `can_inbox` xuất hiện 0 lần** ⇒ con số
đó **không kiểm chứng được**. Đã ghi đính chính ngay chỗ dùng; không dùng nó để quyết định gì.

**Không đổi đường gửi:** `fetch` 15=15 · `reply_inbox` 10=10 · `scheduleBuRetry` 16=16 ·
`markDelivered` 24=24 · `acquireOutbound` 12=12 · `setLimit` 1=1 · `publish` 5=5 ·
`logFailGrouped` 61=61 · `API_SEND_PARALLEL` 96.

**Nghiệm thu:** `test-w141` **29/29** · w140 34/34 · w139 38/38 · w138 47/47 · w137 54/54 ·
w136 29/29 · w133 25/25 · verify 453/453.

### Sửa luôn lỗi của CHÍNH BỘ TEST (đã làm mất một lượt chẩn đoán)

`/tmp` bị dọn giữa phiên ⇒ 4 bộ test báo "hỏng" chỉ vì thiếu file phụ, không phải mã sai.
Nay: (a) bản đối chứng thiếu thì `git show <commit>:<path>` dựng lại; (b) số đo HAR được ghi vào
`tools/fixtures/send12t4-measured.json` để W138 vẫn kiểm đúng số khi HAR gốc không còn.

### Lần chạy tới sẽ trả lời dứt điểm

Mở mục `⛔ FB BÁO KHÔNG NHẬN` trong file .txt và tìm dòng có:
- `can_inbox=TRUE` ⇒ **Pancake nói khách nhận được mà vẫn ❌ = lỗi giả thật**, đúng điều bạn nói.
  Khi đó phải sửa nhánh quyết định (và W141 đã có sẵn số để chứng minh trước/sau).
- toàn `can_inbox=false` hoặc `?` ⇒ FB/Pancake đều không nói khách sống ⇒ cần một phép đo khác
  (gửi tay đúng 1 ca rồi đối chiếu), không được đoán.
