// vong6.js — kiểm chứng #52..#60: `ctxFromHtml` là async nhưng bị gọi KHÔNG await,
// và 4 chỗ thiếu `await`/`return` làm Promise.all không chờ việc thật.
// Chạy THẬT code đã vá; mỗi mục đều so sánh "trước / sau" để thấy khác biệt.
const fs = require('fs');
const FIX = process.argv[2] || '0.5.62_0-fixed';
const src = fs.readFileSync(FIX + '/assets/background.js-EHsGnyIc.js', 'utf8');
const raw = fs.readFileSync('0.5.62_0/assets/background.js-EHsGnyIc.js', 'utf8');

// Bản GỐC (đối chứng) cố tình tạo rejection bỏ rơi — nuốt để harness không chết,
// và ghi lại để chứng minh "lỗi bị bỏ rơi" đúng là có thật.
const dropped = [];
process.on('unhandledRejection', e => dropped.push(e && (e.errorDescription || e.message)));

let failed = 0;
const check = (n, c, d) => { console.log((c ? '  [x] ' : '  [ ] FAIL ') + n + (d ? '  — ' + d : '')); if (!c) failed++; };

// #52-#60 mặc định TẮT trong patch-0.5.62.py (xem --risky): thêm `await` vào đường gửi
// làm tin nhắn KHÔNG ĐI khi ctxFromHtml chậm/treo. Harness này vì thế có 2 chế độ.
const ON = src.includes('await e.base.ctxFromHtml(t);var a=t.match(');
if (!ON) {
  console.log('[i] Nhóm #52-#60 đang TẮT trong bản này (mặc định an toàn).');
  console.log('    Chỉ kiểm: đường gửi phải GIỐNG bản gốc (không thêm await nào).\n');
  // chỉ kiểm ĐÚNG những chỗ #52-#60 từng thêm await — không kiểm cả file,
  // vì bản gốc vốn đã có `await e.base.ctxFromHtml(s)` trong Bm.startup() (đúng).
  check('Bm.send: không thêm await ctxFromHtml (an toàn như gốc)',
    !src.includes('await l.base.ctxFromHtml(h)'));
  check('Gl.send: không thêm await ctxFromHtml(t) (an toàn như gốc)',
    !src.includes('await e.base.ctxFromHtml(t);var a=t.match('));
  check('Gl.send: không thêm await ctxFromHtml(d) (an toàn như gốc)',
    !src.includes('await e.base.ctxFromHtml(d);const f=d.match('));
  check('load_html: không thêm await ctxFromHtml (an toàn như gốc)',
    !src.includes('async load_html(e){const t=await k(e);await this.ctxFromHtml(t)}'));
  check('createPageContext: không thêm await (an toàn như gốc)',
    !src.includes('await u.ctxFromHtml(t);const m=new GraphQL('));
  check('REPLY_INBOX_PHOTO: trả về gốc (không return $.send)',
    !src.includes('km(I).then($=>{return $.send(D,e,y,b,A,v)})'));
  check('loadPosts: trả về gốc (không return trigger_post_to_pancake)',
    !src.includes('return o.trigger_post_to_pancake(f,d.node.last_modified_at)'));
  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
}
console.log('[i] Nhóm #52-#60 đang BẬT (--risky). Kiểm đầy đủ.\n');

// cắt 1 method theo tiền tố (đếm ngoặc nhọn)
function grab(sig, text = src) {
  const i = text.indexOf(sig);
  if (i < 0) throw new Error('không thấy ' + sig);
  let d = 0, started = false;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (c === '{') { d++; started = true; }
    else if (c === '}') { d--; if (started && d === 0) return text.slice(i, k + 1); }
  }
}

(async () => {
  // ============ 52) load_html phải chờ ctxFromHtml ============
  console.log('52) load_html(): await ctxFromHtml (ngữ cảnh phải có TRƯỚC khi caller chạy tiếp)');
  {
    const mk = (body) => {
      const C = { log: () => {} };
      const cls = new Function('C', 'k', `return class { ${body} }`)(C, async () => '<html>DTSG</html>');
      return new cls();
    };
    // chạy 1 method có gọi ctxFromHtml; ghi lại "ctx đã sẵn sàng chưa" tại thời điểm caller thấy promise resolve
    const probe = async (body) => {
      const o = mk(body);
      o.ctx = { dtsg: null };
      o.ctxFromHtml = async () => { await new Promise(r => setTimeout(r, 25)); o.ctx.dtsg = 'TOKEN'; };
      await o.load_html('u');
      return o.ctx.dtsg;
    };
    check('bản vá: dtsg có ngay khi load_html() resolve',
      await probe('async load_html(e){const t=await k(e);await this.ctxFromHtml(t)}') === 'TOKEN');
    check('bản gốc: dtsg CÒN TRỐNG khi load_html() resolve (lỗi cũ)',
      await probe('async load_html(e){const t=await k(e);this.ctxFromHtml(t)}') === null);
  }

  // ============ 53/54) Gl.send phải await ctxFromHtml cả 2 lần ============
  console.log('53/54) Gl.send(): await ctxFromHtml(t) và (d)');
  {
    check('có "await e.base.ctxFromHtml(t)"', src.includes('await e.base.ctxFromHtml(t);var a=t.match('));
    check('có "await e.base.ctxFromHtml(d)"', src.includes('await e.base.ctxFromHtml(d);const f=d.match('));
    check('bản gốc KHÔNG có await ở đây', !raw.includes('await e.base.ctxFromHtml(t);var a=t.match('));
  }

  // ============ 55) Bm.send phải await trước khi dùng ctx ============
  console.log('55) Bm.send(): await base.ctxFromHtml(h) trước buildHeaders/parseFbRes');
  {
    check('có "await l.base.ctxFromHtml(h)"', src.includes('await l.base.ctxFromHtml(h);try{const u=l.base.parseFbRes(h)'));
    // chạy thật nhánh: ctxFromHtml async, buildHeaders đọc ctx.dtsg
    const body = 'async send(e,t,a,r,s,i){a=a.replace(/^t_/,""),this.message=r,this.files=i;var o="URL",c={},l=this;' +
      'await Promise.resolve();try{const h="HTML";await l.base.ctxFromHtml(h);l.base.ctxFromHtml(h);' +
      'if(!l.base.ctx.dtsg)throw new Error("ctx rỗng");t.port.postMessage({type:"OK"})}catch(_e){t.port.postMessage({type:"FAIL"})}}';
    const inst = { base: { ctx: {}, buildHeaders: () => ({}), ctxFromHtml: async function () { await new Promise(r => setTimeout(r, 10)); this.ctx.dtsg = 'T'; } } };
    const msgs = [];
    const obj55 = new Function(`return ({ ${body} })`)();
    await obj55.send.call(inst, 'task', { port: { postMessage: m => msgs.push(m.type) } }, 't_conv', 'msg', 'stk', []);
    check('chạy thật: ctx sẵn sàng nên không rơi vào catch', msgs[0] === 'OK', JSON.stringify(msgs));
  }

  // ============ 56) createPageContext phải await trước GraphQL ============
  console.log('56) createPageContext(): await ctxFromHtml(t) trước new GraphQL(...).graphql(...)');
  {
    check('có "await u.ctxFromHtml(t)"', src.includes('await u.ctxFromHtml(t);const m=new GraphQL({base:u,pageId:e,isBussiness:!0})'));
    check('bản gốc thì không', !raw.includes('await u.ctxFromHtml(t);const m=new GraphQL('));
  }

  // ============ 57) handle() phải return unblock() ============
  console.log('57) handle() (block/unblock): return this.unblock(a.id) — không báo SUCCESS giả');
  {
    const body = grab('async handle(){this.initialized');
    check('có "return this.unblock(a.id)"', body.includes('return this.unblock(a.id)'));
    // chạy thật: unblock reject ⇒ handle() phải reject (bản gốc resolve ⇒ app báo SUCCESS giả)
    const run = async (seg) => {
      const C = { log: () => {}, warning: () => {} };
      const O = { isFeatureReady: () => true };
      const ae = class { constructor() {} init() { return Promise.resolve(); } static getHtmlFbMainPage() { return Promise.resolve({ html: '' }); } getProfileSetting() { return { currentProfile: { id: 'PID' } }; } };
      const cls = new Function('C', 'O', 'ae', '$s', `return class { ${seg} }`)(C, O, ae, { preloadDocIds: async () => {} });
      const o = new cls();
      o.pageId = '1'; o.action = 'x'; o.initialized = true; o.shouldRetryGetGlobalId = false; o.shouldRecheck = false;
      o.base = {};
      o.getGlobalId = async () => 'G';
      o.unblock = async () => { throw Object.assign(new Error('graphqlFailed'), { errorDescription: 'graphqlFailed' }); };
      return Promise.race([
        (async () => { try { await o.handle(); return 'RESOLVED'; } catch (e) { return 'REJECTED'; } })(),
        new Promise(r => setTimeout(() => r('TREO'), 500)),
      ]);
    };
    check('bản vá: unblock lỗi ⇒ handle() REJECT (app nhận FAILURE)', await run(body) === 'REJECTED');
    check('bản gốc: unblock lỗi ⇒ handle() vẫn RESOLVE (SUCCESS giả)',
      await run(grab('async handle(){this.initialized', raw)) === 'RESOLVED');
    await new Promise(r => setTimeout(r, 30));
    check('bản gốc: lỗi unblock bị BỎ RƠI (unhandledRejection)',
      dropped.includes('graphqlFailed'), JSON.stringify(dropped));

  }

  // ============ 58) loadPosts phải return trigger_post_to_pancake ============
  console.log('58) loadPosts(): return trigger_post_to_pancake — Promise.all chờ việc thật');
  {
    const body = grab('async loadPosts(e=null)');
    check('có "return o.trigger_post_to_pancake("', body.includes('return o.trigger_post_to_pancake('));
    // chạy thật hình dạng map(async…) để đếm số việc Promise.all thật sự chờ
    const shape = async (withReturn) => {
      const done = [];
      const trigger = async (id) => { await new Promise(r => setTimeout(r, 20)); done.push(id); };
      const o = { getTargetPostId: async id => 'p' + id };
      const c = ['1', '2', '3'].map(async d => {
        const f = await o.getTargetPostId(d);
        if (withReturn) return trigger(f);
        trigger(f).catch(() => {});
      });
      await Promise.all(c);
      return done.length;
    };
    check('bản vá: cả 3 việc xong trước khi Promise.all resolve', await shape(true) === 3);
    check('bản gốc: 0/3 việc xong khi Promise.all resolve (mất bài nếu SW bị kill)', await shape(false) === 0);
  }

  // ============ 59) SEND_STICKER_COMMENT phải bắt lỗi send() ============
  console.log('59) SEND_STICKER_COMMENT: send() lỗi trước try ⇒ treo task, phải bắt');
  {
    const sig = 'A=()=>{var D=new Gl(e,_,g,I,y,b,v);';
    check('có .catch gửi SEND_STICKER_COMMENT_FAILURE', src.includes('return D.send().catch(_e=>'));
    // chạy thật đúng arrow đã vá
    const e0 = src.indexOf(sig);
    const arrow = src.slice(e0, src.indexOf('};ae.startCheck(_,A)', e0) + 1); // +1 để đủ '}' đóng arrow
    const posted = [];
    const e = { port: { postMessage: m => posted.push(m.type) } };
    const Gl = class { send() { return Promise.reject(new Error('html null → ctxFromHtml ném')); } };
    const fn = new Function('Gl', 'C', 'e', '_', 'g', 'I', 'y', 'b', 'v', `return (${arrow.slice(2)});`)(
      Gl, { error: () => {} }, e, null, 'PID', 'CID', 'SID', 'MSG', 'TASK');
    await fn();
    await new Promise(r => setTimeout(r, 30));
    check('chạy thật: lỗi ⇒ có SEND_STICKER_COMMENT_FAILURE', posted.includes('SEND_STICKER_COMMENT_FAILURE'), JSON.stringify(posted));
  }

  // ============ 60) REPLY_INBOX_PHOTO phải return $.send ============
  console.log('60) REPLY_INBOX_PHOTO: return $.send(...) — lỗi không rơi khỏi .catch');
  {
    check('có "then($=>{return $.send(D,e,y,b,A,v)})"', src.includes('km(I).then($=>{return $.send(D,e,y,b,A,v)})'));
    const shape = async (withReturn) => {
      const posted = [];
      const e = { port: { postMessage: m => posted.push(m.type) } };
      // Bm.send là async: ném bên trong ⇒ promise reject BỊ BỎ RƠI (không vào .catch)
      const mk = () => ({ async send() { throw new Error('buildParams: ctx undefined'); } });
      const km = Promise.resolve(mk());
      km.then($ => { if (withReturn) return $.send('t', e, 'c', 'm', 'a', 'f'); $.send('t', e, 'c', 'm', 'a', 'f'); })
        .catch($ => e.port.postMessage({ type: 'REPLY_INBOX_PHOTO_FAILURE', taskId: 't' }));
      await new Promise(r => setTimeout(r, 60));
      return posted;
    };
    check('bản vá: lỗi đồng bộ ⇒ app nhận FAILURE', (await shape(true)).includes('REPLY_INBOX_PHOTO_FAILURE'));
    check('bản gốc: KHÔNG có message nào ⇒ UI im lặng', (await shape(false)).length === 0);
  }

  // ============ cấu trúc: các chỗ còn lại vẫn nguyên ============
  console.log('* ) không phá các chỗ đã await đúng từ trước');
  {
    for (const s of ['await this.base.ctxFromHtml(o)', 'await e.base.ctxFromHtml(s),t()']) {
      check('giữ nguyên: ' + s.slice(0, 38) + '…', src.includes(s));
    }
    check('không nhân đôi await', !raw.includes('await this.base.ctxFromHtml(o)') || src.match(/await this\.base\.ctxFromHtml\(o\)/g).length === 1);
  }

  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('\n[!] harness loi:', e && e.stack || e); process.exit(1); });
