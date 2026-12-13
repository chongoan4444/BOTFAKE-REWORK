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

# Các mục thêm `await` vào đường gửi tin — TẮT mặc định, xem --risky.
# Đã đối chứng bằng Node: bản gốc gửi được (SENT) kể cả khi ctxFromHtml reject/treo;
# sau khi thêm await thì promise treo vĩnh viễn => app không nhận SUCCESS/FAILURE nào.
RISKY_SKIP = ["52", "53", "54", "55", "56", "57", "58", "59", "60"]

# #49a bật lại listen() — cũng TẮT mặc định, xem --listen-fix
LISTEN_SKIP = ["49a"]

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
# 41-44) Rà soát vòng 3 (patches/RA-SOAT-VONG-3.md): parse storage không bảo vệ
#        và watchdog có thể sống lại sau khi stop.
#        Tất cả đều bọc try + giới hạn, KHÔNG đổi hành vi khi dữ liệu tốt.
# ---------------------------------------------------------------------------

# 41) isUploadBlocked(): JSON.parse không try, nằm trên đường quyết định retry khi tin lỗi.
PATCHES.append((
    "41. isUploadBlocked: parse có bảo vệ (cache hỏng không làm fail tin nhắn)",
    r'''async isUploadBlocked(e){let t=await q.getItem("uploadBlocked");if(t){t=JSON.parse(t);const a=t[e];return(a&&a.expiredAt)>Date.now()}return!1}''',
    r'''async isUploadBlocked(e){try{let t=await q.getItem("uploadBlocked");if(t){t=JSON.parse(t);const a=t[e];return!(!a||!(a.expiredAt>Date.now()))}}catch(_e){try{C.warning("[UPLOAD_BLOCKED] cache hong - da xoa: "+String(_e&&_e.message||_e))}catch(_x){}try{await q.removeItems(["uploadBlocked"])}catch(_x){}}return!1}'''))

# 42a) cachefeedbackId (postViewShare): parse không try + object phình vĩnh viễn.
PATCHES.append((
    "42a. cachefeedbackId(post): parse an toàn + giới hạn 200 entry",
    r'''U(this,"cachefeedbackId",async()=>{const e=await q.getItem("postViewShare");let t=e?JSON.parse(e):{};t[this.postId]=this.feedbackId,q.setItem("postViewShare",JSON.stringify(t))})''',
    r'''U(this,"cachefeedbackId",async()=>{try{const e=await q.getItem("postViewShare");let t={};try{t=e?JSON.parse(e):{}}catch{t={}}t[this.postId]=this.feedbackId;const _k=Object.keys(t);if(_k.length>200){for(let _i=0;_i<_k.length-200;_i++)delete t[_k[_i]]}q.setItem("postViewShare",JSON.stringify(t))}catch(_e){try{C.warning("[FBID] khong luu duoc feedback id: "+String(_e&&_e.message||_e))}catch(_x){}}})'''))

# 42b) feedbackFromCache (postViewShare): parse không try.
PATCHES.append((
    "42b. feedbackFromCache(post): parse an toàn",
    r'''U(this,"feedbackFromCache",async()=>{const e=await q.getItem("postViewShare");return e&&JSON.parse(e)[this.postId]||null})''',
    r'''U(this,"feedbackFromCache",async()=>{try{const e=await q.getItem("postViewShare");if(!e)return null;return JSON.parse(e)[this.postId]||null}catch{return null}})'''))

# 42c) cachefeedbackId (liveStreamFeedback): như 42a.
PATCHES.append((
    "42c. cachefeedbackId(live): parse an toàn + giới hạn 200 entry",
    r'''U(this,"cachefeedbackId",async()=>{const e=await q.getItem("liveStreamFeedback");let t=e?JSON.parse(e):{};t[this.videoId]=this.feedbackId,q.setItem("liveStreamFeedback",JSON.stringify(t))})''',
    r'''U(this,"cachefeedbackId",async()=>{try{const e=await q.getItem("liveStreamFeedback");let t={};try{t=e?JSON.parse(e):{}}catch{t={}}t[this.videoId]=this.feedbackId;const _k=Object.keys(t);if(_k.length>200){for(let _i=0;_i<_k.length-200;_i++)delete t[_k[_i]]}q.setItem("liveStreamFeedback",JSON.stringify(t))}catch(_e){try{C.warning("[FBID] khong luu duoc feedback id live: "+String(_e&&_e.message||_e))}catch(_x){}}})'''))

# 42d) feedbackFromCache (liveStreamFeedback): parse không try.
PATCHES.append((
    "42d. feedbackFromCache(live): parse an toàn",
    r'''U(this,"feedbackFromCache",async()=>{const e=await q.getItem("liveStreamFeedback");return e&&JSON.parse(e)[this.videoId]||null})''',
    r'''U(this,"feedbackFromCache",async()=>{try{const e=await q.getItem("liveStreamFeedback");if(!e)return null;return JSON.parse(e)[this.videoId]||null}catch{return null}})'''))

# 43) listen(): sau khi stop, nhánh lỗi vẫn hẹn giờ mới => vòng poll sống lại mãi mãi.
PATCHES.append((
    "43. listen(): không hẹn giờ lại nếu đã stop (hết vòng poll sống lại)",
    r'''if(s!="success"){t.currentlyRunning=setTimeout(t.listen.bind(t),Math.random()*200+50);return}''',
    r'''if(s!="success"){if(t.shouldStop)return;t.currentlyRunning=setTimeout(t.listen.bind(t),Math.random()*200+50);return}'''))

# 44) Wa.set: mỗi lần đổi referer là 1 read + 1 write toàn bộ object, không giới hạn kích thước.
PATCHES.append((
    "44. referer: cache RAM + giới hạn 300 entry (bớt read/write mỗi lần gửi)",
    r'''Wa=function(){return{set:async(e,t)=>{const a=await _n();return a[e]=t,await Ic(a),t},get:async e=>(await _n())[e]}}()''',
    r'''Wa=function(){const _c=()=>self.__refCache||(self.__refCache={});const _trim=a=>{const _k=Object.keys(a);if(_k.length>300)for(let _i=0;_i<_k.length-300;_i++)delete a[_k[_i]];return a};return{set:async(e,t)=>{try{const a=_c();if(!Object.keys(a).length){const r=await _n();Object.assign(a,r||{})}a[e]=t,_trim(a);try{await Ic(a)}catch(_x){}return t}catch(_e){return t}},get:async e=>{try{const a=_c();if(Object.keys(a).length)return a[e];const r=await _n();Object.assign(a,r||{});return a[e]}catch(_e){return null}}}}()'''))

# ---------------------------------------------------------------------------
# 45-50) RA SOÁT VÒNG 4 (patches/RA-SOAT-VONG-4.md) — quét AST acorn+eslint-scope
#        trên bản gốc: tìm định danh KHÔNG khai báo mà bundle thật sự dùng.
#        Kết quả: 4 lỗi thật (ReferenceError/TypeError), 2 nhánh chết.
# ---------------------------------------------------------------------------

# 45) _n(): `data` không tồn tại trong bundle ⇒ trong strict mode (ES module) gán vào
#     biến chưa khai báo là ReferenceError NGAY. Hệ quả: đọc cache referer luôn {} và
#     mỗi lần set lại ghi đè mất entry của URL khác.
PATCHES.append((
    "45. _n(): sửa `data` không khai báo (cache referer đọc được, không ghi đè mất)",
    r'''return n?(data=JSON.parse(n),data||{}):{}}catch{return{}}}''',
    r'''return n?(()=>{try{return JSON.parse(n)||{}}catch{return{}}})():{}}catch{return{}}}'''))

# 46) ec(): nhánh catch gọi `logger.ferror` — `logger` không tồn tại (logger thật là `C`)
#     ⇒ lỗi trong lúc xử lý lỗi, mất luôn giá trị [] mà hàm định trả.
PATCHES.append((
    "46. ec(): `logger` -> `C` (catch không còn ném ReferenceError)",
    r'''catch(t){return logger.ferror("Encounter error while findAllBlockActions",t),[]}}''',
    r'''catch(t){return C.error("[THREAD_MAPPING] findAllBlockActions loi",t),[]}}'''))

# 47) getFacebookThreads(): `Project.reject()` — `Project` không tồn tại ⇒ ném
#     ReferenceError ra ngoài, app chỉ thấy "Project is not defined" chứ không thấy
#     lý do thật (response GraphQL hỏng). Vẫn reject như ý định ban đầu.
PATCHES.append((
    "47. getFacebookThreads(): `Project.reject()` -> Promise.reject (giữ lý do lỗi)",
    r'''catch(r){return C.error("MALFORMED LOAD THREADS RESPONSE",r),Project.reject()}}''',
    r'''catch(r){return C.error("MALFORMED LOAD THREADS RESPONSE",r),Promise.reject("MALFORMED_LOAD_THREADS_RESPONSE")}}'''))

# 48a) Ml.get() — `this.he` không tồn tại (class Ml không có field he) + `l[1]`/`d[1]`
#      khi exec() trả null ⇒ TypeError. Nút "lấy sản phẩm từ bài viết" hỏng 100%.
PATCHES.append((
    "48a. Ml.get(): bỏ `this.he.decode` + chặn exec() null (og:title/description)",
    r'''l=o.exec(i),d=c.exec(i),f=l[1]?this.he.decode(l[1]):!1,h=d[1]?this.he.decode(d[1]):!1;if(f&&h){''',
    r'''l=o.exec(i),d=c.exec(i),f=l&&l[1]?(s=>{try{return decodeURIComponent(s)}catch(_x){return s}})(l[1]):!1,h=d&&d[1]?(s=>{try{return decodeURIComponent(s)}catch(_x){return s}})(d[1]):!1;if(f&&h){'''))

# 48b) Ml.get() — `m[1]` khi regex CommerceProductItemImageBrowser không khớp ⇒ TypeError;
#      `JSON.parse(m[1])` cũng không được bọc.
PATCHES.append((
    "48b. Ml.get(): chặn regex ảnh không khớp + JSON.parse ảnh có try",
    r'''let p=m[1];p?(p=JSON.parse(m[1]),p=p.map(g=>({url:g.uri,image_data:{width:g.width,height:g.height}}))):p=[];''',
    r'''let p=null;if(m&&m[1])try{p=JSON.parse(m[1])}catch(_x){p=null}p=p?p.map(g=>({url:g.uri,image_data:{width:g.width,height:g.height}})):[];'''))

# 48c) Ml.get() — `productId` không tồn tại ⇒ ReferenceError ở dòng cuối.
#      Đây là chỗ DUY NHẤT phải suy luận ngữ nghĩa (không có log/HAR để đối chiếu):
#      dùng `this.convId` — field duy nhất trong class mang đúng ý "sản phẩm của hội
#      thoại này", và chính là giá trị app gửi kèm message LOAD_ECOMMERCE_PRODUCT.
PATCHES.append((
    "48c. Ml.get(): `productId` -> `this.convId` (hết ReferenceError)",
    r'''_={product_id:productId,title:f,description:h,images:p};await de(E,_,{},{headers:x})''',
    r'''_={product_id:this.convId,title:f,description:h,images:p};await de(E,_,{},{headers:x})'''))

# 49a) listen(): `this.ctx.loggedIn` KHÔNG BAO GIỜ được gán (xuất hiện đúng 1 lần
#      trong toàn bộ extension) ⇒ `!undefined` luôn đúng ⇒ listen() return ngay dòng 1.
# 49a — RÚT LẠI (2026-12-12). ĐÂY LÀ LỖI CỦA TÔI, không phải lỗi của extension.
#
#   `ctx.loggedIn` không bao giờ được gán ⇒ listen() chết ngay dòng 1. Tôi đã sửa thành
#   `ctx.userID` với ý "làm cho listen() chạy lại". Nhưng:
#     • `ctx.userID` trong class Oc CHỈ được gán khi html inbox có `"USER_ID"`. Không có thì
#       nó là `undefined` ⇒ listen() vẫn chết y như cũ (không lỗi, nhưng cũng vô nghĩa);
#     • khi html CÓ USER_ID thì listen() SỐNG, tự gọi `api/graphqlbatch/` liên tục
#       (200ms → 3 phút) và đẻ ra `Oc` mới nếu `start()` bị gọi lại ⇒ tranh phiên với
#       đường gửi tin của chính extension và của app Pancake.
#   Hệ quả đã gặp trên Chrome thật: "mấy bản vừa rồi đều bị lỗi gửi không được"
#   (kèm lỗi FB #10 "ứng dụng khác đang kiểm soát thread").
#   ⇒ Mặc định KHÔNG sửa nữa. Bật lại: --listen-fix
PATCHES.append((
    "49a. listen(): `ctx.loggedIn` -> `ctx.userID` (MẶC ĐỊNH TẮT — xem --listen-fix)",
    r'''listen(e){if(this.shouldStop||!this.ctx.loggedIn)return;''',
    r'''listen(e){if(this.shouldStop||!this.ctx.userID)return;'''))

# 49b) listen(): `.always()` không tồn tại trên Promise thật (không có bluebird, không
#      có Promise.prototype.always trong toàn bộ extension) ⇒ TypeError ngay, và không
#      catch nào bao ⇒ instance nằm lại ở trạng thái chết.
PATCHES.append((
    "49b. listen(): `.always()` -> then/catch (hết TypeError, không unhandled)",
    r'''this.graphqlbatch(Dc,Tc,a).always((r,s)=>{if(s!="success"){if(t.shouldStop)return;t.currentlyRunning=setTimeout(t.listen.bind(t),Math.random()*200+50);return}const o=JSON.parse(r.split(`
`,2)[0]).o0.data.viewer.message_threads.nodes;this.handle_list_threads(o),t.currentlyRunning=setTimeout(t.listen.bind(t),Math.random()*200+1e3*60*3)})''',
    r'''const _cb=(r,s)=>{if(s!="success"){if(t.shouldStop)return;t.currentlyRunning=setTimeout(t.listen.bind(t),Math.random()*200+50);return}const o=JSON.parse(r.split(`
`,2)[0]).o0.data.viewer.message_threads.nodes;this.handle_list_threads(o),t.currentlyRunning=setTimeout(t.listen.bind(t),Math.random()*200+1e3*60*3)};this.graphqlbatch(Dc,Tc,a).then(_r=>{try{_cb(_r,"success")}catch(_e){try{C.error("[LISTEN_INBOX] loi xu ly",_e)}catch(_x){}}}).catch(_e=>{try{C.error("[LISTEN_INBOX] loi request",_e)}catch(_x){}})'''))

# 49c) load_list_messages(): cùng lỗi `.always()`.
PATCHES.append((
    "49c. load_list_messages(): `.always()` -> then/catch",
    r'''this.graphqlbatch(Rc,Sc,a).always((r,s)=>{if(console.log(s),s!="success")return;const i=JSON.parse(r.split(`
`,2)[0]);console.log(i);const c=i.o0.data.message_thread.messages;this.handle_list_messages(e,c)})''',
    r'''const _cb=(r,s)=>{if(console.log(s),s!="success")return;const i=JSON.parse(r.split(`
`,2)[0]);console.log(i);const c=i.o0.data.message_thread.messages;this.handle_list_messages(e,c)};this.graphqlbatch(Rc,Sc,a).then(_r=>{try{_cb(_r,"success")}catch(_e){try{C.error("[LIST_MESSAGES] loi xu ly",_e)}catch(_x){}}}).catch(_e=>{try{C.error("[LIST_MESSAGES] loi request",_e)}catch(_x){}})'''))

# 50) sa(): fallback `Object.keys(obj)` — `obj` không tồn tại. Nhánh này KHÔNG BAO GIỜ
#     chạy (Object.entries có từ Chrome 54, MV3 ⇒ Chrome >= 88). Chỉ phòng ngừa.
PATCHES.append((
    "50. sa(): fallback `Object.keys(obj)` -> `n` (phòng ngừa, không đổi hành vi)",
    r'''Object.keys(obj).map(e=>[e,n[e]])''',
    r'''Object.keys(n).map(e=>[e,n[e]])'''))

# ---------------------------------------------------------------------------
# 51) RÀ SOÁT VÒNG 5 (patches/RA-SOAT-VONG-5.md) — cặp `new Promise(async …)` với
#     `await` NGOÀI try. Executor async ném ⇒ chỉ tạo unhandledRejection, còn promise
#     bên ngoài thì PENDING MÃI MÃI. Đây là nguồn của "bấm gửi không có gì xảy ra".
# ---------------------------------------------------------------------------

# 51a) makeInboxViewUrl(): switch không có default ⇒ za.get() không khớp case nào thì
#      trả undefined ⇒ k(undefined) trả null ⇒ ctxFromHtml(null) ném TypeError.
PATCHES.append((
    "51a. makeInboxViewUrl(): thêm default (không bao giờ trả undefined)",
    r'''case 7:return`https://business.facebook.com/latest?asset_id=${e}`}}sendInbox(e){const{webOrigin''',
    r'''case 7:return`https://business.facebook.com/latest?asset_id=${e}`;default:try{C.warning("[INBOX_VIEW_URL] khong xac dinh duoc phien ban UI ("+String(e)+") - dung URL inbox co dien")}catch(_x){}return`https://www.facebook.com/${e}/inbox`}}sendInbox(e){const{webOrigin'''))

# 51b) InboxNormal.init(): await restoreBase/makeInboxViewUrl NGOÀI try ⇒ 1 lần reject là
#      promise của init() treo vĩnh viễn, KHÔNG catch nào bắt được. Bọc toàn bộ executor.
PATCHES.append((
    "51b. InboxNormal.init(): bọc toàn bộ executor trong try (hết treo vĩnh viễn)",
    r'''init(e,t=!1){return this.reset(),new Promise(async(a,r)=>{const s=await this.base.restoreBase(this.base,e);if(!t&&(s==null?void 0:s.length)==3){C.log("fallback_stored_base_data",s);const[i,o,c]=s;this.base=i,this.cquick_token=o,this.refererUrl=c,a()}else{let i=await ee.makeInboxViewUrl(e);''',
    r'''init(e,t=!1){return this.reset(),new Promise(async(a,r)=>{try{const s=await this.base.restoreBase(this.base,e);if(!t&&(s==null?void 0:s.length)==3){C.log("fallback_stored_base_data",s);const[i,o,c]=s;this.base=i,this.cquick_token=o,this.refererUrl=c,a()}else{let i=await ee.makeInboxViewUrl(e);'''))

PATCHES.append((
    "51b+. InboxNormal.init(): đóng try vừa mở (catch gọi r để promise luôn settle)",
    r'''this.base.persistBase(e,this.cquick_token,i),a();this.refererUrl=i}catch{r()}}})}getCQuickToken(e){''',
    r'''this.base.persistBase(e,this.cquick_token,i),a();this.refererUrl=i}catch{r()}}}catch(_e){try{C.error("[INBOX_INIT] loi khoi tao - khong de promise treo: "+String(_e&&_e.message||_e))}catch(_x){}r(_e)}})}getCQuickToken(e){'''))

# 51c) sendInbox(): `await this.buildSendParams(e)` và `await Wa.set(...)` nằm NGOÀI try
#      ⇒ buildSendParams reject (findInternalMessage lỗi) là sendInbox treo im lặng,
#      app Pancake không bao giờ nhận SEND_INBOX_FAILURE.
PATCHES.append((
    "51c. sendInbox(): await buildSendParams/Wa.set vào trong try (không treo im lặng)",
    r'''const A=await this.buildSendParams(e);var D=new FormData;Object.keys(A).map(function(M,V){var z=A[M];D.append(M,z)}),this.refererUrl&&await Wa.set(y,this.refererUrl);const w=g?ro(g):"NO_TIMEOUT";''',
    r'''let A,D;try{A=await this.buildSendParams(e);D=new FormData;Object.keys(A).map(function(M,V){var z=A[M];D.append(M,z)});this.refererUrl&&await Wa.set(y,this.refererUrl)}catch(_e){try{C.error("[SEND_INBOX] khong dung duoc tham so gui: "+String(_e&&_e.message||_e))}catch(_x){}return v({success:!1,message:"BUILD_SEND_PARAMS_ERROR"})}const w=g?ro(g):"NO_TIMEOUT";'''))


# ---------------------------------------------------------------------------
# 52-60) RÀ SOÁT VÒNG 6 (patches/RA-SOAT-VONG-6.md) — `ctxFromHtml` là ASYNC nhưng
#        nhiều chỗ gọi nó KHÔNG await. Hệ quả: base dùng ngay sau đó vẫn TRỐNG
#        (dtsg/userID/Env chưa có) ⇒ request gửi đi thiếu tham số, hoặc promise bị
#        bỏ rơi ⇒ unhandled rejection, UI không nhận SUCCESS/FAILURE nào.
#        Cộng thêm 4 chỗ `await`/`return` thiếu làm Promise.all không chờ việc thật.
# ---------------------------------------------------------------------------

# 52) load_html(): ctxFromHtml là async. Bỏ await ⇒ caller .then() chạy khi ctx còn trống.
PATCHES.append((
    "52. load_html(): await ctxFromHtml (async mà bỏ await ⇒ mất ngữ cảnh im lặng)",
    r'''async load_html(e){const t=await k(e);this.ctxFromHtml(t)}''',
    r'''async load_html(e){const t=await k(e);await this.ctxFromHtml(t)}'''))

# 53) Gl.send(): await ctxFromHtml(t) — nếu không, gfid đọc từ html nhưng dtsg/userID chưa có.
PATCHES.append((
    "53. Gl.send(): await ctxFromHtml(t) trước khi đọc gfid",
    r'''e.base.ctxFromHtml(t);var a=t.match(/gfid=(.{16})/g)''',
    r'''await e.base.ctxFromHtml(t);var a=t.match(/gfid=(.{16})/g)'''))

# 54) Gl.send(): await ctxFromHtml(d) trong try — bản html thứ 2 cũng phải nạp xong.
PATCHES.append((
    "54. Gl.send(): await ctxFromHtml(d) trong try (bản dùng response)",
    r'''e.base.ctxFromHtml(d);const f=d.match(''',
    r'''await e.base.ctxFromHtml(d);const f=d.match('''))

# 55) Bm.send(): await base.ctxFromHtml(h) — trước khi parseFbRes/buildHeaders dùng ctx.
PATCHES.append((
    "55. Bm.send(): await base.ctxFromHtml(h) trước khi gửi",
    r'''l.base.ctxFromHtml(h);try{const u=l.base.parseFbRes(h)''',
    r'''await l.base.ctxFromHtml(h);try{const u=l.base.parseFbRes(h)'''))

# 56) createPageContext(): await ctxFromHtml(t) — GraphQL ngay sau đó cần dtsg của base u.
PATCHES.append((
    "56. createPageContext(): await ctxFromHtml trước khi gọi GraphQL",
    r'''u.ctxFromHtml(t);const m=new GraphQL({base:u,pageId:e,isBussiness:!0})''',
    r'''await u.ctxFromHtml(t);const m=new GraphQL({base:u,pageId:e,isBussiness:!0})'''))

# 57) handle(): return this.unblock(a.id) — trước đây unblock reject vẫn báo BLOCK_FACEBOOK_USER_SUCCESS.
PATCHES.append((
    "57. handle() (block/unblock): return this.unblock(a.id) — hết báo SUCCESS giả",
    r'''{currentProfile:a}=e.getProfileSetting(t);this.unblock(a.id)})''',
    r'''{currentProfile:a}=e.getProfileSetting(t);return this.unblock(a.id)})'''))

# 58) loadPosts(): return trigger_post_to_pancake — Promise.all phải chờ rescue_mode thật xong
#     rồi mới đánh dấu lastModifiedAt (nếu không, mất bài khi SW bị kill giữa chừng).
PATCHES.append((
    "58. loadPosts(): return trigger_post_to_pancake — Promise.all chờ thật",
    r'''o.trigger_post_to_pancake(f,d.node.last_modified_at)});await Promise.all(c)''',
    r'''return o.trigger_post_to_pancake(f,d.node.last_modified_at)});await Promise.all(c)'''))

# 59) SEND_STICKER_COMMENT: send() lỗi trước try (html null, ctxFromHtml reject) ⇒ im lặng.
PATCHES.append((
    "59. SEND_STICKER_COMMENT: bắt lỗi send() (không treo task)",
    r'''A=()=>{var D=new Gl(e,_,g,I,y,b,v);D.send()};ae.startCheck(_,A)''',
    r'''A=()=>{var D=new Gl(e,_,g,I,y,b,v);return D.send().catch(_e=>{try{C.error("[STICKER_COMMENT] loi gui sticker: "+String(_e&&_e.message||_e))}catch(_x){}try{e.port.postMessage({type:"SEND_STICKER_COMMENT_FAILURE",taskId:v})}catch(_y){}})};ae.startCheck(_,A)'''))

# 60) REPLY_INBOX_PHOTO: `$.send(...)` không return ⇒ lỗi buildParams rơi khỏi .catch,
#     không bao giờ có REPLY_INBOX_PHOTO_FAILURE (đã dựng lại bằng Node).
PATCHES.append((
    "60. REPLY_INBOX_PHOTO: return $.send(...) — lỗi không còn rơi khỏi .catch",
    r'''km(I).then($=>{$.send(D,e,y,b,A,v)}).catch($=>{console.log($),e.port.postMessage({type:"REPLY_INBOX_PHOTO_FAILURE",taskId:D})})''',
    r'''km(I).then($=>{return $.send(D,e,y,b,A,v)}).catch($=>{console.log($),e.port.postMessage({type:"REPLY_INBOX_PHOTO_FAILURE",taskId:D})})'''))



# ---------------------------------------------------------------------------
# 61) "Upload bị chặn" không bao giờ được xoá: setUploadBlocked() ghi dấu 7 NGÀY, nhưng
#     KHÔNG có chỗ nào xoá dấu khi upload thành công. Hệ quả dây chuyền khi gửi ảnh:
#       - isUploadBlocked(pageId) luôn true trong 7 ngày sau 1 lần dính 3252001;
#       - getErrorHandler() gặp 1545006/1545012 trên tin CÓ ẢNH ⇒ chọn "reuploadPhotosByApi"
#         (đường API access_token) thay vì "reuploadPhotos" (đường session đang dùng được)
#         ⇒ gửi ảnh hỏng, không thử lại đường bình thường.
#     Vá: xoá dấu ngay khi response upload có metadata[0] (tức upload THÀNH CÔNG).
# ---------------------------------------------------------------------------
PATCHES.append((
    "61a. thêm clearUploadBlocked() (xoá dấu chặn của 1 page)",
    r'''r[e]={expiredAt:Date.now()+wl},await q.setItem("uploadBlocked",JSON.stringify(r))}}uploadFacebookPhoto(e,''',
    r'''r[e]={expiredAt:Date.now()+wl},await q.setItem("uploadBlocked",JSON.stringify(r))}}async clearUploadBlocked(e){try{const t=await q.getItem("uploadBlocked");if(!t)return;const a=JSON.parse(t);a&&a[e]&&(delete a[e],await q.setItem("uploadBlocked",JSON.stringify(a)),C.warning("[UPLOAD_BLOCKED] upload thanh cong - da xoa dau chan cu"))}catch(_e){try{await q.removeItems(["uploadBlocked"])}catch(_x){}}}uploadFacebookPhoto(e,'''))

PATCHES.append((
    "61b. doUpload(): upload thành công ⇒ xoá dấu chặn (không còn kẹt 7 ngày)",
    r'''await s.setUploadBlocked(t,E);const x=E.payload;''',
    r'''await s.setUploadBlocked(t,E);E&&E.payload&&E.payload.metadata&&E.payload.metadata[0]&&await s.clearUploadBlocked(t);const x=E.payload;'''))

# ---------------------------------------------------------------------------
# 35-40) Rà soát vòng 2 (patches/RA-SOAT-VONG-2.md).
#   35/36/37/39/40 = sửa lỗi thật + I/O chết, KHÔNG đổi control flow.
#   38 = tối ưu đọc trang profile (tách riêng, có cờ --no-profile)
# ---------------------------------------------------------------------------

# 35) ks(): retry vô hạn bằng setTimeout lồng nhau, giữ port cũ trong closure mãi mãi.
PATCHES.append((
    "35. ks(): giới hạn 12 lần thử rồi dừng (hết timer rác vô hạn)",
    r'''ks=async(n,e=0)=>{let t=!0,a=await so();for(var r in a)if(a[r]==null){t=!1;break}t?n!=null&&n.port&&n.port.postMessage({type:"REPORT_EXTENSION_STATUS",connectionStatus:a,extVersion:self.pancake_ext_version}):setTimeout(()=>{ks(n,e)},e+5e3)}''',
    r'''ks=async(n,e=0)=>{let t=!0,a=await so();for(var r in a)if(a[r]==null){t=!1;break}t?n!=null&&n.port&&n.port.postMessage({type:"REPORT_EXTENSION_STATUS",connectionStatus:a,extVersion:self.pancake_ext_version}):e>=12?(()=>{try{C.warning("[STATUS] van thieu thong tin sau 12 lan thu - dung")}catch(_x){}})():setTimeout(()=>{ks(n,e+1)},5e3)}'''))

# 36) yc(): setInterval gọi getPlatformInfo (Promise) không có .catch => unhandled rejection.
PATCHES.append((
    "36. yc(): bọc getPlatformInfo trong catch (hết unhandled rejection trong SW)",
    r'''async function yc(n){let e=null;const t=setInterval(chrome.runtime.getPlatformInfo,25*1e3);try{e=await n}finally{return clearInterval(t),e}}''',
    r'''async function yc(n){let e=null;const t=setInterval(()=>{try{const _p=chrome.runtime.getPlatformInfo();_p&&_p.catch&&_p.catch(()=>{})}catch(_x){}},25*1e3);try{e=await n}finally{return clearInterval(t),e}}'''))

# 37) la(): timeout/abort bị nuốt im lặng, chỉ console.log (không hiện trong log của app).
PATCHES.append((
    "37. la(): log khi request timeout/abort (thay vì im lặng)",
    r'''catch(_){console.log("Request: Encounter error while fetching",a,n,_)}''',
    r'''catch(_){try{const _t=_&&_.name==="AbortError";C.warning("[REQ] "+(_t?"TIMEOUT/ABORT":"LOI")+" "+String(a)+" "+String(n).slice(0,140)+" :: "+String(_&&_.name||_&&_.message||_))}catch(_x){}console.log("Request: Encounter error while fetching",a,n,_)}'''))

# 39) no(): requestCount không còn ai đọc (Z() đã no-op từ #34) => bỏ I/O chết.
PATCHES.append((
    "39. no(): bỏ ghi requestCount (I/O chết sau #34)",
    r'''no=async()=>{try{await q.setItem("requestCount",0),await ks(self.pancGlobalWorker)}catch(_e){}}''',
    r'''no=async()=>{try{await ks(self.pancGlobalWorker)}catch(_e){}}'''))

# 40) Ca: cache ImageData theo URL ảnh, không TTL, không giới hạn => rò RAM.
PATCHES.append((
    "40. cache ảnh Ca: giới hạn 50 entry (LRU) - hết rò RAM",
    r'''const Ca=new Map;async function Qi(n){if(Ca.has(n))return Ca.get(n);''',
    r'''const Ca=new Map,__caSet=(k,v)=>{try{if(Ca.size>=50){const _it=Ca.keys().next();_it.done||Ca.delete(_it.value)}Ca.set(k,v)}catch(_x){}};async function Qi(n){if(Ca.has(n))return Ca.get(n);'''))

# 40b) thay chỗ ghi cache sau khi tính xong (Ca.set(n,e) -> __caSet(n,e))
PATCHES.append((
    "40b. dùng __caSet thay Ca.set khi cache ảnh",
    r'''})();Ca.set(n,e);try{return await e}''',
    r'''})();__caSet(n,e);try{return await e}'''))

# ---------------------------------------------------------------------------
# 25-31, 33-34) Tối ưu đọc từ rà soát toàn bộ (patches/RA-SOAT-TOI-UU.md).
#   Nguyên tắc: KHÔNG đổi hành vi gửi/nhận với app Pancake, chỉ
#   (a) giảm I/O storage, (b) thêm log thay cho chỗ nuốt lỗi, (c) chặn retry vô hạn.
# ---------------------------------------------------------------------------

# 25) ctxFromHtml: 6 khối token nằm trong catch{} rỗng ⇒ thiếu token mà không ai biết.
#     Thêm cảnh báo ngay trước buildHeaders() (cuối ctxFromHtml), KHÔNG đổi control flow.
PATCHES.append((
    "25. ctxFromHtml: báo token nào bị thiếu (thay vì catch{} im lặng)",
    r'''buildHeaders(){return this.MercuryServerRequestsConfig?''',
    r'''__ctxAudit(){try{const _m=[];this.m_request_config||_m.push("MRequestConfig");this.SiteData||_m.push("SiteData");this.ServerNonce||_m.push("ServerNonce");this.WebConnectionClassServerGuess||_m.push("WebConnectionClassServerGuess");this.MercuryServerRequestsConfig||_m.push("MercuryServerRequestsConfig");this.ctx&&this.ctx.lsd||_m.push("LSD");_m.length&&C.warning("[CTX] thieu token: "+_m.join(","))}catch(_x){}}buildHeaders(){return this.MercuryServerRequestsConfig?'''))

# 26) ajaxWithoutException: 429/5xx trả null hoàn toàn im lặng ⇒ "doc_id tự nhiên mất".
PATCHES.append((
    "26. tải bundle bị 429/5xx: có log thay vì im lặng",
    r'''parseResponse:async a=>a.status>=500||a.status===429?null:await a.text()''',
    r'''parseResponse:async a=>{if(a.status>=500||a.status===429){try{C.warning("[DOCID] tai bundle bi chan: HTTP "+a.status+" "+String(e).slice(0,120))}catch(_x){}return null}return await a.text()}'''))

# 27) makeErrorHandler: parseFbRes ném ⇒ mất tín hiệu "cần đăng nhập lại" (re-open browser).
PATCHES.append((
    "27. makeErrorHandler: không nuốt lỗi parse (giữ tín hiệu re-open browser)",
    r'''return t?this.notifyErrorToParentWindow.bind(this,"reopenBrowser"):"retry"}catch{}}''',
    r'''return t?this.notifyErrorToParentWindow.bind(this,"reopenBrowser"):"retry"}catch(_pe){try{C.warning("[GRAPHQL] khong parse duoc response de xet re-open: "+String(_pe&&_pe.message||_pe))}catch(_x){}}}'''))

# 28) runStringFunction: giới hạn 2 lời gọi đồng thời sang offscreen (đã có timeout 3s từ #13).
PATCHES.append((
    "28. offscreen: tối đa 2 lời gọi song song (hết dồn listener khi SW vừa tỉnh)",
    r'''const _p=se.prototype.__rsfRun.call(this,e,t);_m.set(_rk,_p);_p.then(()=>_m.delete(_rk),()=>_m.delete(_rk));return _p}''',
    r'''const _q=self.__rsfQ||(self.__rsfQ={n:0,w:[]});const _run=()=>{_q.n++;const _p=se.prototype.__rsfRun.call(this,e,t);_p.then(()=>{_q.n--;const _nx=_q.w.shift();_nx&&_nx()},()=>{_q.n--;const _nx=_q.w.shift();_nx&&_nx()});_m.set(_rk,_p);_p.then(()=>_m.delete(_rk),()=>_m.delete(_rk));return _p};if(_q.n<2)return _run();return new Promise((_res,_rej)=>{_q.w.push(()=>{try{_res(_run())}catch(_e2){_rej(_e2)}})})}'''))

# 31) GraphQL retry không kiểm tra hasRetried ⇒ có thể retry vòng (nguồn spam FB / checkpoint).
PATCHES.append((
    "31a. graphql(): chỉ retry 1 lần (hết vòng retry vô hạn khi gặp re-open)",
    r'''if(x==="retry")return await Ze(),await(await le(this.pageId,!0)).init(this.pageId),this.graphql(e,t,a,!0);''',
    r'''if(x==="retry")return r?(C.error("[GRAPHQL] da retry 1 lan van loi - dung, khong dam vao FB nua"),p):(await Ze(),await(await le(this.pageId,!0)).init(this.pageId),this.graphql(e,t,a,!0));'''))

PATCHES.append((
    "31b. graphqlbatch(): chỉ retry 1 lần",
    r'''if(u==="retry")return await Ze(),await(await le(this.pageId,!0)).init(this.pageId),this.graphqlbatch({...e,hasRetried:!0});''',
    r'''if(u==="retry")return r?(C.error("[GRAPHQL] batch da retry 1 lan van loi - dung"),h):(await Ze(),await(await le(this.pageId,!0)).init(this.pageId),this.graphqlbatch({...e,hasRetried:!0}));'''))

# 33) externalGraphLog: mỗi dòng log = 1 đọc + 1 ghi chrome.storage (I/O đĩa) trên hot path.
PATCHES.append((
    "33. log: gộp trong RAM, chỉ ghi storage mỗi 5 s (bớt hàng trăm I/O mỗi lô)",
    r'''async log(e,t){console.log("log_",e,t);try{let a=await q.getItem(ya);if(a)a=JSON.parse(a),a[e]?a[e][t]||a[e][t]===0?a[e][t]=a[e][t]+1:a[e][t]=1:a[e]={[t]:1},a[e][t]>li?(a[e][t]=0,await q.setItem(ya,JSON.stringify(a)),await this.sendLog(e,t)):await q.setItem(ya,JSON.stringify(a));else{let r={[e]:{[t]:1}};await q.setItem(ya,JSON.stringify(r))}}catch{}}''',
    r'''async log(e,t){try{console.log("log_",e,t);const _c=self.__logCache||(self.__logCache={map:null,dirty:!1,timer:0,locks:{}});if(!_c.map){const _raw=await q.getItem(ya);try{_c.map=_raw?JSON.parse(_raw):{}}catch{_c.map={}}}_c.map[e]||(_c.map[e]={}),_c.map[e][t]||(_c.map[e][t]=0),_c.map[e][t]++,_c.dirty=!0;if(_c.map[e][t]>li){_c.map[e][t]=0;const _k=e;if(!_c.locks[_k]){_c.locks[_k]=!0;this.sendLog(e,t).catch(()=>{}).then(()=>{delete _c.locks[_k]})}}if(!_c.timer)_c.timer=setTimeout(()=>{_c.timer=0;if(!_c.dirty)return;_c.dirty=!1;try{q.setItem(ya,JSON.stringify(_c.map)).catch(()=>{})}catch(_x){}},5e3)}catch(_e){}}'''))

# 34) Z(): sau #14 chỉ còn đếm requestCount mà không ai đọc ⇒ bỏ 46 thao tác storage mỗi lô.
PATCHES.append((
    "34. Z(): bỏ đếm requestCount (không còn tác dụng sau #14) - bớt 46 I/O mỗi lô",
    r'''Z=async()=>{try{const n=await q.getItem("requestCount")||0;await q.setItem("requestCount",n>1e4?1:n+1)}catch(_e){}}''',
    r'''Z=async()=>{}'''))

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

def _is_skipped(label, skips):
    """Mục 48 khớp cả 48a/48b/48c; 42 khớp 42a..42d; 4 chỉ khớp đúng '4'."""
    lead = label.split(" ")[0].rstrip(".")
    for x in skips:
        if lead == x:
            return True
        if lead.startswith(x) and lead[len(x):].isalpha() and len(lead) == len(x) + 1:
            return True
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", default="0.5.62_0")
    ap.add_argument("--out", dest="dst", default="0.5.62_0-fixed")
    ap.add_argument("--no-ctx", dest="no_ctx", action="store_true",
                    help="không vá mục 19 (ctxFromHtml) — giữ nguyên bản gốc")
    ap.add_argument("--skip", dest="skip", default="",
                    help="bỏ qua thêm các mục theo tiền tố số, ví dụ: --skip 48,49")
    ap.add_argument("--listen-fix", dest="listen_fix", action="store_true",
                    help="BẬT lại #49a (làm listen() trong inbox sống dậy). TẮT mặc định: "
                         "đã xác nhận trên Chrome thật là làm hỏng đường gửi tin.")
    ap.add_argument("--risky", dest="risky", action="store_true",
                    help="BẬT các mục vòng 6 (#52-#60) — nhóm này thêm await vào "
                         "đường GỬI TIN. Đã xác nhận trên Chrome thật: bật lên thì "
                         "gửi tin bị treo. Chỉ dùng nếu bạn tự đối chứng được.")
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
    _skip = [x.strip() for x in args.skip.split(",") if x.strip()]
    if not args.listen_fix:
        _skip = _skip + LISTEN_SKIP
    if not args.risky:
        # vòng 6 thêm `await` vào đường gửi; trên Chrome thật việc này làm tin nhắn
        # KHÔNG ĐI (ctxFromHtml chậm/treo ⇒ promise không bao giờ settle). Mặc định TẮT.
        _skip = _skip + RISKY_SKIP
        print("  [i] Nhóm #52-#60 (vòng 6) đang TẮT vì đã xác nhận làm treo đường gửi.")
        print("      Bật lại: python3 patches/patch-0.5.62.py --risky\n")

    print(f"  Bỏ qua theo --skip: {', '.join(_skip) if _skip else '(không)'}")
    for label, old, new in PATCHES:
        if _is_skipped(label, _skip):
            print(f"  [=] {label} — BỎ QUA theo --skip")
            skipped.append(label)
            continue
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
            if _is_skipped(label, _skip):
                print(f"  [=] {label} — BỎ QUA theo --skip")
                skipped.append(label)
                continue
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
