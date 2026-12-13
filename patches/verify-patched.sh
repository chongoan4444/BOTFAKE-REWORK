#!/usr/bin/env bash
# Kiểm tra nhanh bản vá: cú pháp + các dấu hiệu vá phải có mặt.
set -euo pipefail
DIR="${1:-0.5.62_0-fixed}"
BG="$DIR/assets/background.js-EHsGnyIc.js"
echo "→ node --check $BG"; node --check "$BG"
echo "→ parse bằng vm.Script (giống cách Chrome nạp)"
node -e "global.self=global;const fs=require('fs'),vm=require('vm');new vm.Script(fs.readFileSync('$BG','utf8'),{filename:'bg.js'});console.log('   OK')"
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
      ("SWITCH_PROFILE_BUT_NOT_HANDLE_ERROR","switch profile retry (#4)"),
      ("SEND_COMMENT_EXCEPTION","FAILURE có lý do (#8)"),
      ("retry preload once","doc_id retry (#9)"),
      ("setTimeout(_r,600+","giãn nhịp comment (#12)"),
      ("async __rsfRun(e,t){","runStringFunction hết treo + timeout (#13)"),
      ('Z=async()=>{},el=','Z() không còn gọi Fs()/storage (#14 + #34)'),
      ('Fs=async()=>{try{const e=await so();let ch=!1;','Fs() không tải HTML (#15)'),
      ('no=async()=>{try{await ks(','no() bỏ Fs + bỏ requestCount (#16 + #39)'),
      ('if(n&&n.reason==="install")','onInstalled chỉ reload Zc khi cài (#17)'),
      ('!O.isFeatureReady("inbox")||!O.get(Jt)','preload chỉ khi thiếu doc_id (#18)'),
      ("self.__rsfObj","ctxFromHtml đọc tại chỗ, bỏ ~6 vòng IPC (#19)"),
      ("[LOAD_POSTS] bo qua vong crawl","loadPosts không chết vì `his`/response null (#20)"),
      ("[parseFbRes] da cat rac sau JSON","parseFbRes cắt rác sau JSON (#22)"),
      ('[CTX] thieu token','báo token thiếu (#25)'),
      ('[DOCID] tai bundle bi chan','log khi bundle bị 429/5xx (#26)'),
      ('[GRAPHQL] khong parse duoc','không nuốt lỗi parse (#27)'),
      ('self.__rsfQ','offscreen tối đa 2 song song (#28)'),
      ('da retry 1 lan van loi - dung','GraphQL retry có giới hạn (#31)'),
      ('self.__logCache','log gộp RAM 5 s (#33)'),
      ('Z=async()=>{},el=','Z() no-op (#34)'),
      ('sau 12 lan thu - dung','ks() dừng sau 12 lần (#35)'),
      ('_p.catch&&_p.catch','yc() bọc catch (#36)'),
      ('[REQ] ','log timeout request (#37)'),
      ('__caSet','cache ảnh giới hạn 50 (#40)'),
      ('[UPLOAD_BLOCKED] cache hong','parse cache upload an toàn (#41)'),
      ('[FBID] khong luu duoc feedback id','cache feedback an toàn + 200 entry (#42)'),
      ('if(s!="success"){if(t.shouldStop)return','listen() không hồi sinh sau stop (#43)'),
      ('self.__refCache','referer cache RAM + 300 (#44)'),
      ('return n?(()=>{try{return JSON.parse(n)||{}}','_n(): bỏ `data` không khai báo (#45)'),
      ('[THREAD_MAPPING] findAllBlockActions loi','ec(): logger -> C (#46)'),
      ('Promise.reject("MALFORMED_LOAD_THREADS_RESPONSE")','getFacebookThreads: Project -> Promise (#47)'),
      ('product_id:this.convId','Ml.get(): productId -> convId (#48c)'),
      ('!this.ctx.userID)return','listen(): loggedIn -> userID (#49a)'),
      ('graphqlbatch(Dc,Tc,a).then(_r=>','listen(): .always -> then (#49b)'),
      ('graphqlbatch(Rc,Sc,a).then(_r=>','load_list_messages: .always -> then (#49c)'),
      ('[INBOX_VIEW_URL] khong xac dinh duoc phien ban UI','makeInboxViewUrl có default (#51a)'),
      ('new Promise(async(a,r)=>{try{const s=await this.base.restoreBase','init() bọc try toàn bộ (#51b)'),
      ('[INBOX_INIT] loi khoi tao - khong de promise treo','init() không để promise treo (#51b+)'),
      ('BUILD_SEND_PARAMS_ERROR','sendInbox() không treo khi build params lỗi (#51c)'),
      ('async load_html(e){const t=await k(e);await this.ctxFromHtml(t)}','load_html await ctxFromHtml (#52)'),
      ('await e.base.ctxFromHtml(t);var a=t.match(','Gl.send await ctxFromHtml(t) (#53)'),
      ('await e.base.ctxFromHtml(d);const f=d.match(','Gl.send await ctxFromHtml(d) (#54)'),
      ('await l.base.ctxFromHtml(h);try{const u=l.base.parseFbRes(h)','Bm.send await ctxFromHtml (#55)'),
      ('await u.ctxFromHtml(t);const m=new GraphQL(','createPageContext await ctxFromHtml (#56)'),
      ('getProfileSetting(t);return this.unblock(a.id)','handle() return unblock (#57)'),
      ('return o.trigger_post_to_pancake(f,d.node.last_modified_at)','loadPosts chờ rescue_mode (#58)'),
      ('return D.send().catch(_e=>','SEND_STICKER_COMMENT bắt lỗi (#59)'),
      ('km(I).then($=>{return $.send(D,e,y,b,A,v)})','REPLY_INBOX_PHOTO return send (#60)'),
      ('async clearUploadBlocked(e){','có clearUploadBlocked (#61a)'),
      ('&&await s.clearUploadBlocked(t)','doUpload xoá dấu chặn (#61b)'),
      ('[UPLOAD_BLOCKED] upload thanh cong','log khi xoá dấu chặn (#61a)')]
ok=True
for needle,label in need:
    got = needle in s
    ok = ok and got
    print(("   [x] " if got else "   [ ] KHÔNG ") + label)
for bad, label in [('this.pageId}/inbox`}}loadResource', 'makeInboxViewUrl không còn thiếu default (#51a)'),
                   ('.always(', 'không còn .always() (#49)'),
                   ('ctx.loggedIn', 'không còn ctx.loggedIn (#49a)'),
                   ('logger.ferror', 'không còn logger.ferror (#46)'),
                   ('Project.reject', 'không còn Project.reject (#47)'),
                   ('product_id:productId', 'không còn productId (#48c)'),
                   ('this.he.decode', 'không còn this.he (#48a)'),
                   ('data=JSON.parse(n),data', 'không còn data không khai báo (#45)'),
                   (';e.base.ctxFromHtml(t);var a=t.match(', 'không còn ctxFromHtml không await (#53)'),
                   (';e.base.ctxFromHtml(d);const f=d.match(', 'không còn ctxFromHtml không await (#54)'),
                   (');l.base.ctxFromHtml(h);try{', 'không còn ctxFromHtml không await (#55)'),
                   ('A=()=>{var D=new Gl(e,_,g,I,y,b,v);D.send()}', 'không còn send() trần (#59)'),
                   ('km(I).then($=>{$.send(D,e,y,b,A,v)})', 'không còn send() bỏ rơi (#60)')]:
    if bad in s:
        print('   [ ] KHÔNG ' + label); ok = False
    else:
        print('   [x] ' + label)
zi = s.index('Z=async()=>')
if 'Fs(' in s[zi:zi+60]:
    print('   [ ] KHÔNG Z() vẫn gọi Fs()'); ok = False
sys.exit(0 if ok else 1)
PY
echo "→ content script (Extension context invalidated)"
node --check "$DIR/assets/contentscript.js-9v5GTH37.js"
python3 - "$DIR/assets/contentscript.js-9v5GTH37.js" "$0.pylib" <<'PYEOF'
import sys
sys.path.insert(0, sys.argv[2])
s = open(sys.argv[1], encoding='utf-8').read()
for needle, label in [
    ("context invalidated - khong reconnect", "ngừng reconnect khi context chết (#23a/23b)"),
    ("XD?O(_.data):", "message lúc port chết chỉ xếp hàng (#24)"),
]:
    got = needle in s
    print(("   [x] " if got else "   [ ] KHÔNG ") + label)
    if not got:
        sys.exit(1)
PYEOF
echo "OK"
