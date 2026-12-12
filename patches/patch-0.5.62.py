#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
patch-0.5.62.py — vá NHỎ extension Pancake 0.5.62, KHÔNG đổi giao thức với app Pancake.

Nguyên tắc:
  * Không đổi tên/kiểu message (SEND_COMMENT / SEND_COMMENT_SUCCESS / SEND_COMMENT_FAILURE).
  * Không đổi danh sách doc_id, không đổi URL, không đổi thứ tự switch-profile của app Pancake.
  * Chỉ: (1) không nuốt lỗi, (2) không ghi rule Referer rỗng / không phá rule của URL khác,
    (3) tải lại doc_id 1 lần trước khi bỏ, (4) không cache feedback_id vĩnh viễn,
    (5) giãn nhịp gửi bình luận để giảm 429 khi bắn lô.

Cách dùng:
    python3 patches/patch-0.5.62.py
    python3 patches/patch-0.5.62.py --in 0.5.62_0 --out 0.5.62_0-fixed

Sau đó: chrome://extensions → Developer mode → Load unpacked → chọn 0.5.62_0-fixed.
TẮT bản gốc 0.5.62 khi bật bản vá (2 bản cùng nối port "pancake_tab" sẽ xung đột).
"""

import argparse
import json
import os
import shutil
import sys

SRC_NAME = "assets/background.js-EHsGnyIc.js"

# ---------------------------------------------------------------- patches
# (nhãn, chuỗi gốc, chuỗi thay thế) — mỗi mục phải khớp ĐÚNG 1 lần.

PATCHES = []

# 1) Referer rule: 1 rule / (header+URL), id suy ra từ hash ⇒ chạy song song không trùng id,
#    không xoá rule của URL khác. Không ghi rule khi referer rỗng (để browser tự set).
PATCHES.append((
    "1. Referer rule theo URL + id ổn định, bỏ rule rỗng",
    r'''const hs=async(n,e,t,a=!1)=>{try{C.warning(`UPDATE DYNAMIC RULES FOR URL ${n}, HEADER: ${e}`);const r=await chrome.declarativeNetRequest.getDynamicRules();let s=[];if(a){const i=(r==null?void 0:r.filter(o=>{var c;return(o.action.requestHeaders||[]).some(l=>l.header===e&&l.operation==="set")&&((c=o.condition)==null?void 0:c.urlFilter)===n}))||[];s=i==null?void 0:i.map(o=>o.id)}else{const i=r.find(o=>(o.action.requestHeaders||[]).some(c=>c.header===e&&c.operation==="set"));s=i?[i.id]:[]}await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:s,addRules:[{id:(s==null?void 0:s.length)===1?s==null?void 0:s[0]:r.length+1,priority:1,action:{type:"modifyHeaders",requestHeaders:[{header:e,operation:"set",value:t}]},condition:{urlFilter:n,resourceTypes:["script","main_frame","sub_frame","xmlhttprequest","websocket"]}}]})}catch(r){console.error("UPDATE DYNAMIC RULE ERROR",r)}}''',
    r'''const hs=async(n,e,t,a=!1)=>{try{
if(!n||typeof t!="string"||t==="")return;
const _rid=s=>{let x=2166136261;const k=String(e)+"|"+String(s==null?"":s);for(let i=0;i<k.length;i++){x^=k.charCodeAt(i);x=Math.imul(x,16777619)>>>0}return 1000+(x%2146483647)};
const id=_rid(n),r=await chrome.declarativeNetRequest.getDynamicRules(),old=r.find(o=>o.id===id);
await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:old?[old.id]:[],addRules:[{id:id,priority:1,action:{type:"modifyHeaders",requestHeaders:[{header:e,operation:"set",value:t}]},condition:{urlFilter:n,resourceTypes:["script","main_frame","sub_frame","xmlhttprequest","websocket"]}}]})
}catch(r){console.error("UPDATE DYNAMIC RULE ERROR",r)}}'''))

PATCHES.append((
    "2. Không gọi set Referer khi không có referer",
    r'''Ec=async(n,e)=>{const t=await Wa.get(n);await hs(n,"Referer",t||e||"")}''',
    r'''Ec=async(n,e)=>{const t=await Wa.get(n),v=t||e;if(!v)return;await hs(n,"Referer",v)}'''))

# 3) send(): không nuốt lỗi — log + trả lý do (app đã đọc data.message).
#    KHÔNG tự retry để tránh gửi trùng bình luận.
PATCHES.append((
    "3. Te.send(): không nuốt lỗi, trả message cho app",
    r'''catch{return{success:!1}}''',
    r'''catch(_e){try{C.error("[SEND_COMMENT] FAIL postId="+String(this&&this.postId)+" commentId="+String(this&&this.commentId)+" convId="+String(this&&this.conversationId),(_e&&_e.message)||String(_e))}catch(_x){}return{success:!1,message:(_e&&_e.message?String(_e.message):"SEND_COMMENT_ERROR")}}'''))

# 4) switch profile: lỗi thì thử lại 1 lần (2 s), vẫn lỗi thì vẫn chạy t() như cũ
#    (không đổi hành vi app; nhưng từ patch 3 sẽ thấy lý do thất bại thật).
PATCHES.append((
    "4. switch profile: retry 1 lần trước khi chạy tiếp",
    r'''r?(C.log("SWITCH_PROFILE_BUT_NOT_HANDLE_ERROR"),new ae(e,a).init().then(()=>{C.log("SWITCH PROFILE SUCCESS")}).catch(o=>{C.log("SWITCH PROFILE ERROR: ",o)}).finally(t))''',
    r'''r?(C.log("SWITCH_PROFILE_BUT_NOT_HANDLE_ERROR"),new ae(e,a).init().then(()=>{C.log("SWITCH PROFILE SUCCESS")}).catch(o=>{C.log("SWITCH PROFILE ERROR: ",o);return new Promise(z=>setTimeout(z,2000)).then(()=>new ae(e,a).init())}).then(()=>{t()}).catch(o=>{C.log("SWITCH PROFILE ERROR (retry): ",o);try{t()}catch(_x){}}))'''))

# 5) feedback_id: TTL 6 h thay vì vĩnh viễn + lỗi rõ khi không bóc được.
PATCHES.append((
    "5. post:feedback_id có TTL 6h + lỗi rõ",
    r'''async getPostFeedbackId(){const e=await q.getItem(`post:feedback_id:${this.postId}`);if(e)return e;const t=await this.getPostHtml(),a=G(t,'"feedback":')[0],r=await K(a);return q.setItem(`post:feedback_id:${this.postId}`,r.id),r.id}''',
    r'''async getPostFeedbackId(){const e=await q.getItem(`post:feedback_id:${this.postId}`);if(e){try{const _c=JSON.parse(e);if(_c&&_c.id&&_c.at&&Date.now()-_c.at<6*3600*1e3)return _c.id}catch(_x){}}const t=await this.getPostHtml(),a=G(t,'"feedback":')[0];if(!a)throw new Error("POST_FEEDBACK_NOT_FOUND");const r=await K(a);if(!r||!r.id)throw new Error("POST_FEEDBACK_EMPTY");return q.setItem(`post:feedback_id:${this.postId}`,JSON.stringify({id:r.id,at:Date.now()})),r.id}'''))

# 6) getPostHtml: bắt trang login/checkpoint ⇒ lỗi rõ thay vì HTML rác đi tiếp.
#    Chỉ dựa vào dấu hiệu CHẮC CHẮN (status 401/403/429, URL login|checkpoint, hoặc đúng câu
#    "Bạn tạm thời bị chặn" mà chính extension đã dùng ở class Xc) — không đoán theo HTML thường.
PATCHES.append((
    "6. getPostHtml: phát hiện login/checkpoint",
    r'''const{response:r,html:s}=await this.getHtmlCommentView(a);if(!this.stopCrawlRedirectPage&&r.url&&r.url!=a){const c=new URL(r.url).searchParams.get("comment_id");return c?(this.commentId=c,await k(r.url)):s}else return s}''',
    r'''const{response:r,html:s}=await this.getHtmlCommentView(a);if(!this.stopCrawlRedirectPage&&r.url&&r.url!=a){const c=new URL(r.url).searchParams.get("comment_id");return c?(this.commentId=c,await k(r.url)):s}if(r&&(r.status===401||r.status===403||r.status===429)||r&&/login|checkpoint/i.test(String(r.url||""))||/B\u1ea1n t\u1ea1m th\u1eddi b\u1ecb ch\u1eb7n/.test(String(s||"")))throw new Error("POST_HTML_LOGIN_OR_CHECKPOINT status="+(r&&r.status));return s}'''))

# 7) FAILURE phải mang lý do (nhánh kết quả + nhánh exception).
PATCHES.append((
    "7. SEND_COMMENT_FAILURE mang lý do (nhánh kết quả)",
    r''':e.port.postMessage({type:"SEND_COMMENT_FAILURE",taskId:I,message:b.message})})''',
    r''':e.port.postMessage({type:"SEND_COMMENT_FAILURE",taskId:I,message:(b&&(b.message||b.errorDescription||b.error))||"SEND_COMMENT_FAILED"})})'''))

PATCHES.append((
    "8. SEND_COMMENT_FAILURE mang lý do (nhánh exception), không bù mù",
    r'''.catch(b=>{console.log("error",b),g?g():e.port.postMessage({type:"SEND_COMMENT_FAILURE",taskId:I})})''',
    r'''.catch(b=>{console.error("[SEND_COMMENT] exception",b),e.port.postMessage({type:"SEND_COMMENT_FAILURE",taskId:I,message:(b&&b.message?String(b.message):"SEND_COMMENT_EXCEPTION")})})'''))

# 9) doc_id thiếu sau loadCommentDocs ⇒ thử tải lại 1 lần trước khi bỏ.
PATCHES.append((
    "9. Thiếu doc_id ⇒ tải lại 1 lần",
    r'''async send(){var o;this.initialized||await this.init();const e=await this.getPostHtml();await this.loadCommentDocs(e);''',
    r'''async send(){var o;this.initialized||await this.init();const e=await this.getPostHtml();await this.loadCommentDocs(e);if(!O.has(xt)){C.warning("[SEND_COMMENT] doc_id "+xt+" missing -> retry preload once");try{await Te.get_SEND_COMMENT_DOC_NAME(this.pageId)}catch(_x){}if(!O.has(xt))try{await this.loadCommentDocs(e)}catch(_y){}}'''))

# 10) guard trước mutation + đọc errors[]/thiếu node ⇒ lý do rõ.
PATCHES.append((
    "10. Guard doc_id trước mutation",
    r'''try{const c=await this.graphql.graphql(xt,i,{__aaid:0,__ccg:"GOOD"''',
    r'''if(!O.has(xt))return{success:!1,message:"MISSING_DOC_ID:"+xt};try{const c=await this.graphql.graphql(xt,i,{__aaid:0,__ccg:"GOOD"'''))

PATCHES.append((
    "11. Đọc errors[]/node thiếu của comment_create ⇒ lý do rõ",
    r'''return C.log("response_send_comment",c),{success:!0,message_id:c.data.comment_create.feedback_comment_edge.node.legacy_fbid,timestamp:c.data.comment_create.feedback_comment_edge.node.created_time}}''',
    r'''C.log("response_send_comment",c);if(!c||typeof c!="object")return{success:!1,message:"GRAPHQL_RAW:"+String(c).slice(0,180)};if(c.errors&&c.errors.length)return{success:!1,message:String((c.errors[0]&&(c.errors[0].description||c.errors[0].message||c.errors[0].summary))||"GRAPHQL_ERROR"),code:(c.errors[0]&&c.errors[0].code)||null};const _n=c.data&&c.data.comment_create&&c.data.comment_create.feedback_comment_edge&&c.data.comment_create.feedback_comment_edge.node;if(!_n)return{success:!1,message:"COMMENT_CREATE_NODE_MISSING"};return{success:!0,message_id:_n.legacy_fbid,timestamp:_n.created_time}}'''))

# 12) Giãn nhịp 0.6–1.8 s trước khi gửi bình luận (chống 429 khi bắn lô).
PATCHES.append((
    "12. Giãn nhịp gửi bình luận 0.6–1.8 s",
    r'''case"SEND_COMMENT":{await Z();const _=g=>{''',
    r'''case"SEND_COMMENT":{await Z();await new Promise(_r=>setTimeout(_r,600+Math.floor(Math.random()*1200)));const _=g=>{'''))

# 13) runStringFunction: (a) bản gốc ném ReferenceError `_listener` NGAY TRONG .catch ⇒ promise
#     TREO VĨNH VIỄN khi sendMessage lỗi (offscreen vừa bị đóng/khởi động lại) — đúng kiểu "bấm gửi
#     mãi không đi, phải gỡ cài lại"; (b) thêm timeout 3 s; (c) gộp lời gọi trùng cùng code+arg
#     (bản gốc tạo 1 listener + 1 vòng sendMessage cho MỖI lần gọi ⇒ spam offscreen khi parse
#     nhiều trang liền nhau).
PATCHES.append((
    "13. runStringFunction: hết treo vĩnh viễn + timeout 3s + gộp lời gọi trùng",
    r'''async runStringFunction(e,t){await Zi("offscreen.html");const a=++se._taskIdCounter;return new Promise(function(r,s){chrome.runtime.onMessage.addListener(function o(c){c.command=="runStringFunction"&&c.taskId==a&&(chrome.runtime.onMessage.removeListener(o),c.success?r(c.response):s())});const i={command:"runStringFunction",taskId:a,code:e,argNames:t};chrome.runtime.sendMessage({target:"offscreen_tab",message:i}).catch(o=>{chrome.runtime.onMessage.removeListener(_listener),s(o)})})}''',
    "async runStringFunction(e,t){await Zi(\"offscreen.html\");const _m=self.__rsfMap||(self.__rsfMap=new Map),_rk=e+\"|\"+JSON.stringify(t||[]);if(_m.has(_rk))return _m.get(_rk);const _p=se.prototype.__rsfRun.call(this,e,t);_m.set(_rk,_p);_p.then(()=>_m.delete(_rk),()=>_m.delete(_rk));return _p}async __rsfRun(e,t){const a=++se._taskIdCounter;return new Promise(function(r,s){let _d=!1;const _done=f=>{if(_d)return;_d=!0;clearTimeout(_to);try{chrome.runtime.onMessage.removeListener(o)}catch(_x){}f()};function o(c){c.command===\"runStringFunction\"&&c.taskId==a&&_done(()=>c.success?r(c.response):s())}const _to=setTimeout(()=>_done(()=>s(new Error(\"RUN_STRING_TIMEOUT\"))),3e3);chrome.runtime.onMessage.addListener(o);const i={command:\"runStringFunction\",taskId:a,code:e,argNames:t};try{chrome.runtime.sendMessage({target:\"offscreen_tab\",message:i}).catch(_e=>_done(()=>s(_e)))}catch(_e){_done(()=>s(_e))}})}",
))





# ═══════════════ NHÓM CHỐNG LAG (đọc thẳng từ source, không đoán) ═══════════════

# 14) Z(): bản gốc đếm request tích luỹ suốt vòng đời SW; cứ 11 request là reset + Fs() ⇒ mở HTML
#     ĐẦY ĐỦ facebook.com NGAY GIỮA lúc đang gửi tin ⇒ đúng cú "lag rồi báo đỏ" định kỳ.
PATCHES.append((
    "14. Z(): bỏ Fs() giữa luồng gửi (hết lag định kỳ)",
    r'''Z=async()=>{let n=await q.getItem("requestCount")||0;n>10?(await q.setItem("requestCount",0),await Fs()):await q.setItem("requestCount",++n)}''',
    r'''Z=async()=>{try{const n=await q.getItem("requestCount")||0;await q.setItem("requestCount",n>1e4?1:n+1)}catch(_e){}}'''))

# 15) Fs(): bản gốc tải HTML đầy đủ facebook.com (+ m.facebook.com) để "dò kết nối", rồi parse lại
#     ctx. Nay chỉ cập nhật trạng thái nhẹ — không tải trang nặng.
PATCHES.append((
    "15. Fs(): không tải HTML facebook.com nữa",
    r'''Fs=async()=>{async function n(t){return await k(`https://${t}`,{headers:{"Sec-Fetch-Dest":"document","Sec-Fetch-Mode":"navigate","Sec-Fetch-Site":"same-origin"}})}let e=await so();for(let t of Object.keys(e)){let a=await n(t);!a&&t==="m.facebook.com"&&(a=await n("facebook.com")),a?(t==="www.facebook.com"&&it.ctxFromHtml(a),e[t]=!0,await In(e)):(e[t]=!1,await In(e))}}''',
    r'''Fs=async()=>{try{const e=await so();let ch=!1;for(let t of Object.keys(e))(e[t]===null||e[t]===void 0)&&(e[t]=!0,ch=!0);ch&&await In(e)}catch(_e){}}'''))

# 16) no(): vừa cài / vừa mở Chrome KHÔNG tải HTML facebook nữa (bản gốc js()+Fs()+ks()).
PATCHES.append((
    "16. no(): bỏ Fs() lúc onInstalled/onStartup",
    r'''no=async()=>{await q.setItem("requestCount",0),await Fs(),await ks(self.pancGlobalWorker)}''',
    r'''no=async()=>{try{await q.setItem("requestCount",0),await ks(self.pancGlobalWorker)}catch(_e){}}'''))

# 17) onInstalled/onStartup: không reload TOÀN BỘ rule tĩnh Zc mỗi lần; chỉ khi cài mới.
PATCHES.append((
    "17. onInstalled: chỉ reload rule Zc khi cài mới",
    r'''chrome.runtime.onInstalled.addListener(function(n){js(),no(),Bs()});chrome.runtime.onStartup.addListener(function(){js(),no(),Bs()});''',
    r'''chrome.runtime.onInstalled.addListener(function(n){js(),no();if(n&&n.reason==="install"){try{Promise.resolve(Bs()).catch(()=>{})}catch(_e){}}});chrome.runtime.onStartup.addListener(function(){js(),no()});'''))

# 18) getGlobalIdFromInbox: bản gốc preload doc_id (tải HTML inbox + bundle FB) mỗi lần retry
#     `e=!0` — tức MỖI lần đổi profile trong lô gửi. Nay chỉ tải khi THIẾU doc_id.
PATCHES.append((
    "18. getGlobalIdFromInbox: chỉ preload khi thiếu doc_id",
    r'''if((e||!O.isFeatureReady("inbox"))&&await ee.preloadDocIds({pageId:this.pageId,isBusiness:this.isBusiness})''',
    r'''if((!O.isFeatureReady("inbox")||!O.get(Jt))&&await ee.preloadDocIds({pageId:this.pageId,isBusiness:this.isBusiness})'''))



# ═══════════════ NHÓM GIẢM IPC (ctxFromHtml) ═══════════════
# 19) ctxFromHtml: mỗi lần init base cho 1 page gọi runStringFunction 6 lần (MRequestConfig,
#     SiteData, ServerNonce, WebConnectionClassServerGuess, MercuryServerRequestsConfig, LSD)
#     ⇒ 6 vòng sendMessage → offscreen (dò/khởi tạo offscreen + postMessage → sandbox iframe → eval).
#     Đổi profile (startCheck) gọi init base ⇒ mỗi tin nhắn/lô page tốn thêm 6 vòng IPC = phần lớn
#     thời gian "đứng im".
#     Vá: đọc tại chỗ bằng K() (convertStringToObject có sẵn) — CHỈ fallback offscreen khi parse fail.
__CTX_SUBS = [
    (
        "MRequestConfig",
        r'''t=e.match(/\["MRequestConfig",\[\],([^\]]+),\d+\]/),t)try{this.m_request_config=await this.runStringFunction(`function() {return ${t[1]};}`,[]),this.lastLoadHtmlAt=new Date().getTime()/1e3}catch{}''',
        r'''t=e.match(/\["MRequestConfig",\[\],([^\]]+),\d+\]/),t)try{this.m_request_config=self.__rsfObj(t[1]),this.m_request_config&&(this.lastLoadHtmlAt=new Date().getTime()/1e3)}catch{try{this.m_request_config=await this.runStringFunction(`function() {return ${t[1]};}`,[]),this.lastLoadHtmlAt=new Date().getTime()/1e3}catch{}}''',
    ),
    (
        "SiteData",
        r'''t=e.match(/\["SiteData",\[\],([^\]]+),\d+\]/),t)try{this.SiteData=await this.runStringFunction(`function() {return ${t[1]};}`,[])}catch{}''',
        r'''t=e.match(/\["SiteData",\[\],([^\]]+),\d+\]/),t)try{this.SiteData=self.__rsfObj(t[1]),this.SiteData||(this.SiteData=await this.runStringFunction(`function() {return ${t[1]};}`,[]))}catch{}''',
    ),
    (
        "ServerNonce",
        r'''t=e.match(/\["ServerNonce",\[\],([^\]]+),\d+\]/),t)try{this.ServerNonce=await this.runStringFunction(`function() {return ${t[1]};}`,[]),this.ServerNonce&&this.ServerNonce.ServerNonce&&this.webSession.setServerNonce(this.ServerNonce.ServerNonce)}catch{}''',
        r'''t=e.match(/\["ServerNonce",\[\],([^\]]+),\d+\]/),t)try{this.ServerNonce=self.__rsfObj(t[1]),this.ServerNonce||(this.ServerNonce=await this.runStringFunction(`function() {return ${t[1]};}`,[])),this.ServerNonce&&this.ServerNonce.ServerNonce&&this.webSession.setServerNonce(this.ServerNonce.ServerNonce)}catch{}''',
    ),
    (
        "WebConnectionClassServerGuess",
        r'''t=e.match(/\["WebConnectionClassServerGuess",\[\],([^\]]+),\d+\]/),t)try{this.WebConnectionClassServerGuess=await this.runStringFunction(`function() {return ${t[1]};}`,[])}catch{}''',
        r'''t=e.match(/\["WebConnectionClassServerGuess",\[\],([^\]]+),\d+\]/),t)try{this.WebConnectionClassServerGuess=self.__rsfObj(t[1]),this.WebConnectionClassServerGuess||(this.WebConnectionClassServerGuess=await this.runStringFunction(`function() {return ${t[1]};}`,[]))}catch{}''',
    ),
    (
        "MercuryServerRequestsConfig",
        r'''t=e.match(/\["MercuryServerRequestsConfig",\[\],([^\]]+),\d+\]/),t)try{this.MercuryServerRequestsConfig=await this.runStringFunction(`function() {return ${t[1]};}`,[])}catch{}''',
        r'''t=e.match(/\["MercuryServerRequestsConfig",\[\],([^\]]+),\d+\]/),t)try{this.MercuryServerRequestsConfig=self.__rsfObj(t[1]),this.MercuryServerRequestsConfig||(this.MercuryServerRequestsConfig=await this.runStringFunction(`function() {return ${t[1]};}`,[]))}catch{}''',
    ),
    (
        "USIDMetadata",
        r'''!this.ctx.usid_metadata&&(t=G(e,'"USIDMetadata",[],')[0],t)){const a=await K(t);C.log("FOUND USID metadata",a),this.ctx.usid_metadata=a}''',
        r'''!this.ctx.usid_metadata&&(t=G(e,'"USIDMetadata",[],')[0],t)){let a=null;try{a=JSON.parse(t)}catch(_x){a=null}a&&typeof a=="object"?(C.log("FOUND USID metadata",a),this.ctx.usid_metadata=a):this.ctx.usid_metadata=await K(t)}''',
    ),
    (
        "LSD",
        r'''if(t=G(e,'"LSD",[],')[0],t){const a=await K(t);C.log("FOUND lsd",a.token),this.ctx.lsd=a.token}}''',
        r'''if(t=G(e,'"LSD",[],')[0],t){let a=null;try{a=K(t)}catch(_x){}a&&typeof a=="object"&&a.token?(C.log("FOUND lsd",a.token),this.ctx.lsd=a.token):this.__lsdPending=t}if(this.__lsdPending)try{const a=await K(this.__lsdPending);a&&a.token&&(this.ctx.lsd=a.token)}catch(_x){}this.__lsdPending=null}''',
    ),
]

# ---------------------------------------------------------------------------
# 20-22) Ba lỗi đọc từ log thật (console-1796119063831.log): làm SW ném
#       ReferenceError/TypeError trong vòng crawl comment ⇒ SW bị Chrome kill sớm.
# ---------------------------------------------------------------------------

PATCHES.append((
    "20. loadPosts (crawler comment/ads): sua `his` -> `this` + chan response null",
    r'''if(a.error){this.currentlyRunning&&clearTimeout(this.currentlyRunning),his.currentlyRunning=setTimeout(this.loadPosts.bind(this),18e5);return}const r=a.data.page?a.data.page.business_comm_items:a.data.node.business_comm_items,s=r.edges;if(s.length==0)return;''',
    r'''if(!a||a.error||!a.data){this.currentlyRunning&&clearTimeout(this.currentlyRunning),this.currentlyRunning=setTimeout(this.loadPosts.bind(this),18e5);try{C.warning("[LOAD_POSTS] bo qua vong crawl: response rong hoac co error")}catch(_x){}return}const _pg=a.data.page?a.data.page:a.data.node;if(!_pg||!_pg.business_comm_items)return;const r=_pg.business_comm_items,s=(r&&r.edges)||[];if(!s.length)return;'''))

PATCHES.append((
    "22. parseFbRes: cat rac sau object JSON dau tien (log: 'Unexpected non-whitespace character after JSON')",
    r'''makeParsable(e,t){return e.replace(/for\s*\(\s*;\s*;\s*\)\s*;\s*/,"")}parseFbRes(e){return JSON.parse(this.makeParsable(e))}''',
    r'''makeParsable(e,t){return e.replace(/for\s*\(\s*;\s*;\s*\)\s*;\s*/,"")}parseFbRes(e){var _s=this.makeParsable(e);try{return JSON.parse(_s)}catch(_e){var _d=0,_i=-1,_in=!1,_esc=!1;for(var _k=0;_k<_s.length;_k++){var _c=_s[_k];if(_in){if(_esc)_esc=!1;else if(_c==="\\")_esc=!0;else if(_c==='"')_in=!1}else if(_c==='"')_in=!0;else if(_c==="{"||_c==="["){if(_d===0)_i=_k;_d++}else if(_c==="}"||_c==="]"){_d--;if(_d===0&&_i>=0){var _cut=_s.slice(_i,_k+1);try{var _o=JSON.parse(_cut);try{C.warning("[parseFbRes] da cat rac sau JSON tai ",_k+1,"/",_s.length)}catch(_x){}return _o}catch(_y){}_i=-1}}}throw _e}}'''))


__CTX_ANCHOR = "async ctxFromHtml(e){"
__CTX_DEF = ("async ctxFromHtml(e){"
             "if(!self.__rsfObj)self.__rsfObj=_s=>{var _v=null;try{_v=JSON.parse(_s)}catch(_e){return null}"
             "return _v&&typeof _v==\"object\"&&!Array.isArray(_v)?_v:null};")


def patch_ctx(s):
    if "self.__rsfObj" in s:
        print("  [!] 19. ctxFromHtml: đã vá trước đó — bỏ qua")
        return s
    if s.count(__CTX_ANCHOR) != 1:
        print("  [!] 19. ctxFromHtml: không tìm thấy hàm — bỏ qua")
        return s
    s = s.replace(__CTX_ANCHOR, __CTX_DEF, 1)
    n = 0
    for name, old, new in __CTX_SUBS:
        if s.count(old) == 1:
            s = s.replace(old, new, 1)
            n += 1
    print(f"  [x] 19. ctxFromHtml: {n}/7 khối đọc tại chỗ — BỎ ~6 vòng IPC mỗi lần init base (fallback offscreen nếu parse fail)")
    return s


# ---------------------------------------------------------------------------
# 23) "Uncaught Error: Extension context invalidated." (Console trang Pancake)
#
# Nguồn thật: content script. Sau khi extension được reload/cập nhật/gỡ, context
# cũ của page CHẾT nhưng:
#   * keepAlive `setInterval(… E.postMessage(...) 10s)` vẫn chạy,
#   * `E.postMessage` ném "Extension context invalidated" ở MỌI message của app
#     (handle port dùng try/catch đã có, nhưng vòng keepAlive thì không),
#   * `chrome.runtime.connect` ném lỗi ĐỒNG BỘ ⇒ `E=chrome.runtime.connect(...)`
#     ném ra ngoài `T()` ⇒ mỗi lần reconnect thêm 1 uncaught error + 1 timer mới.
# Hậu quả: hàng loạt uncaught error + reconnect loop vô hạn, tranh CPU đúng lúc gửi.
#
# Vá: dừng hẳn (không retry) khi context đã chết, bọc connect trong try.
# ---------------------------------------------------------------------------

CS_NAME = "assets/contentscript.js-9v5GTH37.js"
CS_PATCHES = []

CS_PATCHES.append((
    "23a. content script: cờ 'context đã chết' + bọc connect + ngừng keepAlive",
    r'''const T=()=>{e&&clearInterval(e),s=!1,E=chrome.runtime.connect({name:"pancake_tab"}),console.log("setup_port",E),E&&(window.postMessage({type:"EXTENSION_LOADED",from:"EXTENSION"}),e=setInterval(()=>{try{E.postMessage({type:"WAKE_UP"})}catch{clearInterval(e)}},1e4))''',
    r'''const XL=()=>{try{return!chrome.runtime||!chrome.runtime.id}catch(_){return!0}};let XD=!1;
const XS=()=>{XD=!0;try{console.log("[pancake-ext] context invalidated - khong reconnect, F5 trang Pancake de nap lai")}catch(_){}};
const T=()=>{e&&clearInterval(e),s=!1;if(XD||XL())return XS();try{E=chrome.runtime.connect({name:"pancake_tab"})}catch(_c){return XS()}console.log("setup_port",E),E&&(window.postMessage({type:"EXTENSION_LOADED",from:"EXTENSION"}),e=setInterval(()=>{try{E.postMessage({type:"WAKE_UP"})}catch{clearInterval(e),XD=!0}},1e4))'''))

CS_PATCHES.append((
    "23b. content script: onDisconnect không retry vô hạn khi context đã chết",
    r'''setTimeout(()=>{try{T()}catch(_){console.log("Can not setup port with extension",_)}},1e3)''',
    r'''XL()?XS():setTimeout(()=>{try{T()}catch(_){console.log("Can not setup port with extension",_)}},1e3)'''))

# 24) Message của app trong lúc port chết: chỉ đẩy vào queue (không try/postMessage
#     trần) ⇒ không sinh thêm uncaught error mỗi lần người dùng bấm gửi.
CS_PATCHES.append((
    "24. content script: message lúc port chết chỉ xếp hàng, không phát sinh uncaught",
    r'''if(s&&E)try{E.postMessage(_.data)}catch(I){console.log("error | re-setup port",I),O(_.data),T()}else O(_.data),E||T();''',
    r'''XD?O(_.data):s&&E?function(){try{E.postMessage(_.data)}catch(I){console.log("error | re-setup port",I),O(_.data),T()}}():O(_.data),XD||E||T();'''))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", default="0.5.62_0")
    ap.add_argument("--out", dest="dst", default="0.5.62_0-fixed")
    ap.add_argument("--no-ctx", dest="no_ctx", action="store_true",
                    help="không vá mục 19 (ctxFromHtml) — giữ nguyên bản gốc")
    args = ap.parse_args()

    if not os.path.isdir(args.src):
        sys.exit(f"không thấy thư mục nguồn: {args.src}")
    if os.path.abspath(args.src) == os.path.abspath(args.dst):
        sys.exit("--out phải khác --in (không sửa trực tiếp bản gốc)")

    if os.path.isdir(args.dst):
        shutil.rmtree(args.dst)
    shutil.copytree(args.src, args.dst)
    print(f"Đã copy {args.src} → {args.dst}\n")

    bg = os.path.join(args.dst, SRC_NAME)
    with open(bg, encoding="utf-8") as f:
        text = f.read()
    size0 = len(text)
    applied, skipped = [], []

    for label, old, new in PATCHES:
        n = text.count(old)
        if n != 1:
            print(f"  [!] {label} — KHÔNG khớp ({n} lần) ⇒ bỏ qua, không sửa")
            skipped.append(label)
            continue
        text = text.replace(old, new, 1)
        print(f"  [x] {label}")
        applied.append(label)

    if args.no_ctx:
        print("  [=] 19. ctxFromHtml: BỎ QUA theo --no-ctx")
    else:
        text = patch_ctx(text)

    with open(bg, "w", encoding="utf-8") as f:
        f.write(text)

    # ---- content script: chặn "Extension context invalidated" (mục 23)
    cs_path = os.path.join(args.dst, CS_NAME)
    if os.path.exists(cs_path):
        with open(cs_path, encoding="utf-8") as f:
            cs = f.read()
        for label, old, new in CS_PATCHES:
            n = cs.count(old)
            if n != 1:
                print(f"  [!] {label} — KHÔNG khớp ({n} lần) ⇒ bỏ qua, không sửa")
                skipped.append(label)
                continue
            cs = cs.replace(old, new, 1)
            print(f"  [x] {label}")
            applied.append(label)
        with open(cs_path, "w", encoding="utf-8") as f:
            f.write(cs)
        os.system(f'node --check "{cs_path}" 2>/dev/null')
    print(f"\n{SRC_NAME}: {size0} → {len(text)} bytes")

    print("\nnode --check …")
    rc = os.system(f'node --check "{bg}"')
    print("  cú pháp OK" if rc == 0 else "  [!] CÚ PHÁP LỖI — KHÔNG nên cài bản này")

    mpath = os.path.join(args.dst, "manifest.json")
    with open(mpath, encoding="utf-8") as f:
        m = json.load(f)
    changed = False
    if m.get("update_url"):
        del m["update_url"]          # để Chrome không kéo bản gốc đè lên bản vá
        changed = True
    if changed:
        with open(mpath, "w", encoding="utf-8") as f:
            json.dump(m, f, ensure_ascii=False, indent=3, sort_keys=True)
        print("  [x] manifest.json: bỏ update_url")
    else:
        print("  [=] manifest.json: không cần sửa")

    _total = len(PATCHES) + len(CS_PATCHES) + 1
    print(f"\nVá được {len(applied)}+{1 if 'self.__rsfObj' in text else 0}/{_total} mục"
          + ("  (bỏ mục 19 theo --no-ctx)" if args.no_ctx else "")
          + (f", bỏ qua {len(skipped)}" if skipped else ""))
    print(f"     background: {len([a for a in applied if not a.startswith('23') and not a.startswith('24')])} mục"
          f" | content script: {len([a for a in applied if a.startswith('23') or a.startswith('24')])} mục"
          f" | ctxFromHtml: {'1' if 'self.__rsfObj' in text else '0'} mục")
    print("\nCài: chrome://extensions → Developer mode → Load unpacked →", args.dst)
    print("TẮT bản gốc 0.5.62 trước khi bật bản vá (cùng port 'pancake_tab' ⇒ xung đột).")


if __name__ == "__main__":
    main()
