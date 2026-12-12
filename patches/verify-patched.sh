#!/usr/bin/env bash
# Kiểm tra nhanh bản vá: cú pháp + các dấu hiệu vá phải có mặt.
set -euo pipefail
DIR="${1:-0.5.62_0-fixed}"
BG="$DIR/assets/background.js-EHsGnyIc.js"
echo "→ node --check $BG"; node --check "$BG"
echo "→ manifest"
python3 - "$DIR/manifest.json" <<'PY'
import json,sys
m=json.load(open(sys.argv[1],encoding='utf-8'))
print("   version:",m.get("version"),"| update_url:",m.get("update_url","(đã bỏ)"))
assert m["manifest_version"]==3
PY
echo "→ dấu hiệu vá"
python3 - "$BG" <<'PY'
import sys
s=open(sys.argv[1],encoding='utf-8').read()
need=[("[SEND_COMMENT] FAIL","không nuốt lỗi (#3)"),
      ("MISSING_DOC_ID:","guard doc_id (#10)"),
      ("COMMENT_CREATE_NODE_MISSING","đọc errors[] (#11)"),
      ("POST_HTML_LOGIN_OR_CHECKPOINT","login/checkpoint (#6)"),
      ("_rid=s=>{","rule Referer theo URL (#1)"),
      ("6*3600*1e3","feedback_id TTL 6h (#5)"),
      ("SWITCH PROFILE ERROR (retry)","switch profile retry (#4)"),
      ("SEND_COMMENT_EXCEPTION","FAILURE có lý do (#8)"),
      ("retry preload once","doc_id retry (#9)"),
      ("setTimeout(_r,600+","giãn nhịp (#12)")]
ok=True
for needle,label in need:
    got = needle in s
    ok = ok and got
    print(("   [x] " if got else "   [ ] KHÔNG ") + label)
sys.exit(0 if ok else 1)
PY
echo "OK"
