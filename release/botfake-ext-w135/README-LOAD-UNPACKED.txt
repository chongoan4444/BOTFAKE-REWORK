BOTFAKE LITE — bản W200.135-LOGGON (gộp log) — folder tự chứa

Cài: chrome://extensions → Developer mode → Load unpacked → chọn folder này.
Kiểm đúng bản: tiêu đề panel ghi 1.93.14-W200.135-LOGGON

━━━ GỘP LOG ĐUÔI — ĐO TRƯỚC, SỬA SAU ━━━

Log 12:19 (lô 10 434): đuôi xả 1 977 dòng trong 147 giây, đọc không nổi.

GỘP ĐÃ CÓ SẴN nhưng VÔ DỤNG. Đo trên chính log đó:
  khoá gộp cũ  → 1 977 dòng = 1 977 nhóm  ⇒ gộp 0 dòng
Hai nguyên nhân:
  ① TÊN CHAT nằm trong khoá gộp ⇒ mỗi ca một nhóm.
     Dòng 🚫 chỉ khác nhau ở tên + số ms (8784ms / 9209ms / 9142ms).
  ② Hậu tố "· vd: A, B, C" (danh sách tên của lần gộp trước) CŨNG nằm trong khoá
     ⇒ 1 520 dòng 🚫 ra 46 nhóm thay vì 1.

ĐÃ SỬA (chỉ LOG, không đổi một quyết định gửi nào):
  • bỏ tiền tố "Tên chat — " khỏi khoá gộp
  • bỏ hậu tố " · vd: …" khỏi khoá gộp
  • thêm 3 luật bỏ số đổi theo thời gian ("sau N s", "N ms", "N s")
  • GROUP_FLUSH_MS 2000 → 1200 ms

ĐO LẠI trên chính file log 12:19 (3 352 dòng có giờ):
     3 352 dòng  →  33 nhóm
     🚫 1 520 dòng  →  2 nhóm
     nhóm lớn nhất: 1 519 dòng

TÊN CHAT KHÔNG MẤT:
  • mỗi nhóm vẫn in "· vd: A, B, C, D" (tối đa 4 tên)
  • sổ kiểm chứng trong file .txt vẫn ghi ĐỦ từng chat (auditPush chạy TRƯỚC khi gộp)

KHÔNG ĐỔI: đường gửi · số lệnh gửi (fetch 15=15) · reply_inbox · wave · pacing · làn.

Nghiệm thu: node tools/test-w135.mjs → 18 đạt · 0 hỏng
Test chạy khoá gộp THẬT bóc từ file phát hành trên CHÍNH 3 352 dòng log của bạn.
Đột biến: bỏ luật "· vd:" ⇒ 1 đỏ · bỏ luật tên chat ⇒ 4 đỏ.
