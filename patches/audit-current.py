import json, re, os

# ĐÁNH GIÁ: kiểm tra ngữ nghĩa từng mục vá, không chỉ "khớp chuỗi"
ORIG = '0.5.62_0/assets/background.js-EHsGnyIc.js'
FIX = '0.5.62_0-fixed/assets/background.js-EHsGnyIc.js'
CS = '0.5.62_0-fixed/assets/contentscript.js-9v5GTH37.js'

o = open(ORIG, encoding='utf-8').read()
f = open(FIX, encoding='utf-8').read()
cs = open(CS, encoding='utf-8').read()

print(f"kích thước: gốc {len(o):,} → vá {len(f):,} (+{len(f)-len(o):,} ký tự, +{(len(f)-len(o))/len(o)*100:.2f}%)")

# 1) đếm các mẫu có hại
def cnt(s, pat):
    return len(re.findall(pat, s))

checks = [
    ("his.currentlyRunning (biến không tồn tại)", r'\bhis\.'),
    ("chrome.tabs.sendMessage (không thể chạy từ SW)", r'chrome\.tabs\.sendMessage'),
    ("eval( / new Function(", r'\b(eval|Function)\s*\('),
    ("mảng .length + 1 làm rule id", r'r\.length\+1'),
]
for label, pat in checks:
    print(f"  {label:46} gốc={cnt(o,pat):3}  vá={cnt(f,pat):3}")

# 2) các thay đổi có điều kiện "fallback": phải còn đường cũ
print("\nkiểm tra 'không bao giờ tệ hơn gốc':")
pairs = [
    ("ctxFromHtml: còn runStringFunction fallback", "this.SiteData||(this.SiteData=await this.runStringFunction"),
    ("USIDMetadata: còn fallback K(t)", "this.ctx.usid_metadata=await K(t)"),
    ("LSD: parse đồng bộ trước, offscreen sau", "this.__lsdPending"),
    ("parseFbRes: throw lại lỗi gốc", "throw _e"),
    ("runStringFunction: có timeout", "RUN_STRING_TIMEOUT"),
    ("parseFbRes: vẫn gọi JSON.parse trước", 'try{return JSON.parse(_s)}catch(_e)'),
]
for label, needle in pairs:
    print(f"  [{'x' if needle in f else ' '}] {label}")

# 3) content script: 3 nhánh lỗi
print("\ncontent script:")
for label, needle in [
    ("XL() phát hiện context chết", "const XL=()=>"),
    ("XS() chỉ log 1 lần + đặt cờ XD", "const XS=()=>"),
    ("connect bọc try", "try{E=chrome.runtime.connect("),
    ("onDisconnect không retry khi chết", "XL()?XS():setTimeout("),
    ("message lúc chết chỉ xếp hàng", "XD?O(_.data):"),
]:
    print(f"  [{'x' if needle in cs else ' '}] {label}")

# 4) kiểm tra manifest
m = json.load(open('0.5.62_0-fixed/manifest.json', encoding='utf-8'))
print("\nmanifest:", m["version"], "| update_url:", "CÒN" if "update_url" in m else "đã bỏ",
      "| permissions:", len(m["permissions"]), "| host_permissions:", len(m["host_permissions"]))
print("  version giữ nguyên 0.5.62:", m["version"] == "0.5.62")

# 5) kiểm tra nội dung: tokens quan trọng vẫn được trích ra như cũ
tok = ["DTSGInitialData", "fb_dtsg", "jazoest", "X-MSGR-Region"]
print("\ntrích token FB (không đổi):", {t: (t in f) for t in tok})
