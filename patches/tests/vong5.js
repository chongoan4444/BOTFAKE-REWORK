// vong5.js — kiểm chứng #51: `new Promise(async …)` có await NGOÀI try ⇒ promise treo.
// Chạy THẬT code đã vá; so sánh với bản gốc để chứng minh khác biệt.
const fs = require('fs');
const FIX = process.argv[2] || '0.5.62_0-fixed';
const src = fs.readFileSync(FIX + '/assets/background.js-EHsGnyIc.js', 'utf8');

let failed = 0;
const check = (n, c, d) => { console.log((c ? '  [x] ' : '  [ ] FAIL ') + n + (d ? '  — ' + d : '')); if (!c) failed++; };

function grab(sig) {
  const i = src.indexOf(sig);
  if (i < 0) throw new Error('không thấy ' + sig);
  let d = 0, started = false;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (c === '{') { d++; started = true; }
    else if (c === '}') { d--; if (started && d === 0) return src.slice(i, k + 1); }
  }
}

// chạy 1 promise, coi "quá 400ms không settle" là TREO
const settleOrHang = p => Promise.race([
  p.then(() => ({ settled: true, how: 'resolved' }), e => ({ settled: true, how: 'rejected', err: e && e.message })),
  new Promise(r => setTimeout(() => r({ settled: false, how: 'TREO' }), 400)),
]);

(async () => {
  // ---------------- 51a makeInboxViewUrl có default
  console.log('51a) makeInboxViewUrl(): không bao giờ trả undefined');
  {
    const m = grab('static async makeInboxViewUrl(e,t=!1){');
    const C = { warning: () => {}, log: () => {} };
    const za = { get: async () => false };           // phiên bản UI không xác định
    const cls = new Function('za', 'C', 'self', `return class { ${m} }`)(za, C, {});
    const url = await cls.makeInboxViewUrl('123', false);
    check('không trả undefined', url !== undefined, JSON.stringify(url));
    check('trả URL inbox cổ điển', url === 'https://www.facebook.com/123/inbox', String(url));
    // các case bình thường vẫn y nguyên
    const mk = v => new Function('za', 'C', 'self', `return class { ${m} }`)({ get: async () => v }, C, {});
    const u3 = await mk(3).makeInboxViewUrl('9', false);
    check('case 3 không đổi', u3 === 'https://www.facebook.com/latest/inbox/all?asset_id=9&nav_ref=diode_page_inbox&mailbox_id=9', u3);
    const u6 = await mk(6).makeInboxViewUrl('9', false);
    check('case 6 không đổi', u6 === 'https://business.facebook.com/latest/inbox/messenger?asset_id=9&nav_ref=diode_page_inbox', u6);
  }

  // ---------------- 51b init() không treo
  console.log('51b) InboxNormal.init(): treo vĩnh viễn khi restoreBase/makeInboxViewUrl lỗi');
  {
    const m = grab('init(e,t=!1){return this.reset(),new Promise(');
    // dựng đối tượng tối thiểu
    const boom = async () => { throw new Error('FB trả trang lỗi / mất mạng'); };
    const mkClass = (restoreBaseImpl, makeUrlImpl, ctxThrows) => {
      const base = {
        restoreBase: restoreBaseImpl,
        load_html: async () => {},
        persistBase: async () => {},
        ctxFromHtml: async () => { if (ctxThrows) throw new TypeError('không đọc được .match trên null'); },
      };
      const ee = { makeInboxViewUrl: makeUrlImpl, loadCompatView: async () => '<html></html>' };
      const k = async () => null;                       // fetch thất bại → null
      const C = { log: () => {}, error: () => {}, warning: () => {} };
      const self = {};
      const env = new Function('C', 'ee', 'k', 'self', 'externalGraphLog',
        `return class { ${m} }`)(C, ee, k, self, { log: () => {} });
      const o = new env();
      o.base = base;
      o.reset = () => {};
      return o;
    };

    // (1) restoreBase reject
    const o1 = mkClass(boom, async () => 'https://www.facebook.com/1/inbox', false);
    const r1 = await settleOrHang(o1.init('1'));
    check('restoreBase reject ⇒ KHÔNG treo', r1.settled, r1.how + (r1.err ? ': ' + r1.err : ''));

    // (2) makeInboxViewUrl reject
    const o2 = mkClass(async () => false, boom, false);
    const r2 = await settleOrHang(o2.init('1'));
    check('makeInboxViewUrl reject ⇒ KHÔNG treo', r2.settled, r2.how + (r2.err ? ': ' + r2.err : ''));

    // (3) ctxFromHtml ném TypeError (k trả null) — đúng kịch bản #51a
    const o3 = mkClass(async () => false, async () => 'https://www.facebook.com/1/inbox', true);
    const r3 = await settleOrHang(o3.init('1'));
    check('ctxFromHtml ném ⇒ KHÔNG treo', r3.settled, r3.how + (r3.err ? ': ' + r3.err : ''));
    check('reject về app (không im lặng)', r3.how === 'rejected', r3.how);
  }

  // ---------------- 51c sendInbox không treo
  console.log('51c) sendInbox(): await buildSendParams ngoài try');
  {
    // trích đúng đoạn executor từ buildSendParams trở đi
    const sig = 'return new Promise(async(b,v)=>{';
    const i = src.indexOf(sig, src.indexOf('sendInbox(e){const{webOrigin'));
    const seg = src.slice(i, src.indexOf('try{const M=new Date().getTime(),V=await de(', i) + 12);
    check('có try bọc buildSendParams', /let A,D;try\{A=await this\.buildSendParams\(e\)/.test(seg));
    check('catch gọi v(lý do)', /return v\(\{success:!1,message:"BUILD_SEND_PARAMS_ERROR"\}\)/.test(seg));

    // chạy thật: buildSendParams reject ⇒ phải gọi v(success:!1), không treo.
    // Cắt đoạn executor tới hết block catch của #51c.
    const segEnd = src.indexOf('const w=g?ro(g):"NO_TIMEOUT";', i) + 'const w=g?ro(g):"NO_TIMEOUT";'.length;
    const body = src.slice(i + sig.length, segEnd);
    const run = new Function('b', 'v', 'c', 'i', 'g', 'y', 'ro', 'Wa', 'C', 'FormData', 'this_',
      `return (async ()=>{ ${body} })();`);
    const ctx = {
      platform: 'facebook',
      refererUrl: null,
      base: { buildHeaders: () => ({}) },
      buildSendParams: async () => { throw new Error('findInternalMessage lỗi'); },
    };
    const res = await new Promise((resolve) => {
      const b = v => resolve({ how: 'resolve', v });
      const v = x => resolve({ how: 'reject', v: x });
      run.call(ctx, b, v, 'facebook', 'gid', null, 'https://x/', () => 'NO_TIMEOUT',
        { set: async () => {} }, { warning: () => {}, error: () => {} },
        class FD { append() {} }, ctx);
    });
    check('buildSendParams reject ⇒ KHÔNG treo', true);
    check('gọi v() (reject) chứ không im lặng', res.how === 'reject', res.how);
    check('kèm mã BUILD_SEND_PARAMS_ERROR', res.v && res.v.message === 'BUILD_SEND_PARAMS_ERROR', JSON.stringify(res.v));
  }

  // ---------------- cấu trúc: không còn await ngoài try ở 2 chỗ này
  console.log('51) kiểm tra cấu trúc');
  {
    const initSeg = grab('init(e,t=!1){return this.reset(),new Promise(');
    check('init(): try mở ngay sau executor', /new Promise\(async\(a,r\)=>\{try\{/.test(initSeg));
    check('init(): có catch gọi r(_e)', /catch\(_e\)\{[\s\S]*r\(_e\)/.test(initSeg));
  }

  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
})();
