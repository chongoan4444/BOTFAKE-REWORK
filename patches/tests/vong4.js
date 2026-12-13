// vong4.js — kiểm chứng #45..#50 (quét AST: định danh không khai báo).
// Khác các file test trước: ở đây chạy THẬT code đã vá trong sandbox, không chỉ grep.
const fs = require('fs');
const src = fs.readFileSync((process.argv[2] || '0.5.62_0-fixed') + '/assets/background.js-EHsGnyIc.js', 'utf8');

let failed = 0;
const check = (n, c, d) => { console.log((c ? '  [x] ' : '  [ ] FAIL ') + n + (d ? '  — ' + d : '')); if (!c) failed++; };

// lấy 1 đoạn theo ngoặc cân bằng, bắt đầu từ chuỗi sig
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

(async () => {
  // ---------------- #45 _n() / Wa
  console.log('45) referer cache: đọc được và không ghi đè mất entry');
  {
    const store = { fb_referer_config: JSON.stringify({ 'https://a/': 'ref-a', 'https://b/': 'ref-b' }) };
    const q = { getItem: async k => store[k] ?? null, setItem: async (k, v) => { store[k] = v; }, removeItems: async () => {} };
    // lấy nguyên cụm Xi/_n/Ic/Wa từ bản vá
    const i = src.indexOf('const Xi="fb_referer_config"');
    const j = src.indexOf('class xc{', i);
    const code = src.slice(i, j);
    const Wa = new Function('q', 'self', code + '; return Wa;')(q, {});
    check('đọc lại được entry đã lưu (trước vá: luôn undefined)', (await Wa.get('https://a/')) === 'ref-a');
    await Wa.set('https://c/', 'ref-c');
    const after = JSON.parse(store.fb_referer_config);
    check('set không xoá entry cũ', after['https://a/'] === 'ref-a' && after['https://b/'] === 'ref-b');
    check('set ghi thêm entry mới', after['https://c/'] === 'ref-c');
    check('get đọc được entry vừa ghi', (await Wa.get('https://c/')) === 'ref-c');
  }

  // ---------------- #46 ec()
  console.log('46) ec(): nhánh catch không còn ném ReferenceError');
  {
    const m = grab('function ec(n,e){');
    const C = { error: () => {} };
    const ec = new Function('C', m + '; return ec;')(C);
    let threw = false, r;
    try { r = ec({ notAnArray: 1 }, 'x'); } catch (e) { threw = true; }
    check('không ném khi đầu vào sai', !threw);
    check('trả mảng rỗng', Array.isArray(r) && r.length === 0);
    check('vẫn tìm đúng phần tử lồng nhau', JSON.stringify(ec([[1, [2, 'k']], 3], 'k')) === '[[2,"k"]]');
  }

  // ---------------- #47 getFacebookThreads()
  console.log('47) getFacebookThreads(): reject có lý do, không ReferenceError');
  {
    const m = grab('async getFacebookThreads(e,t){');
    const C = { error: () => {} };
    // O.get() phải trả doc_id, nếu không hàm reject ngay từ đầu
    const O = { get: () => 'docid' }, rt = 'rt', st = 'st';
    const cls = new Function('C', 'O', 'rt', 'st', `return class { ${m} }`)(C, O, rt, st);
    const o = new cls();
    o.graphQLInstance = { graphqlbatch: async () => ([{ data: null }]) };
    let err = null;
    try { await o.getFacebookThreads(null, 20); } catch (e) { err = e; }
    check('reject thay vì ném ReferenceError', err === 'MALFORMED_LOAD_THREADS_RESPONSE', String(err));
  }

  // ---------------- #48 Ml.get()
  console.log('48) Ml.get(): không còn this.he / productId / m[1] null');
  {
    check('không còn `this.he`', !/this\.he\.decode/.test(src));
    check('không còn `product_id:productId`', !/product_id:productId/.test(src));
    check('có chặn exec() null', /l&&l\[1\]/.test(src) && /d&&d\[1\]/.test(src));
    check('regex ảnh có kiểm null', /if\(m&&m\[1\]\)try\{p=JSON\.parse/.test(src));
    // chạy thật nhánh giải mã: exec() trả null thì phải ra false, không ném
    const seg = src.slice(src.indexOf('l=o.exec(i),d=c.exec(i)'), src.indexOf('if(f&&h){'));
    const run = new Function('i', 'o', 'c', 'var l,d,f,h;' + seg + 'return [f,h];');
    let ok = true, out;
    try { out = run('<html></html>', /x(y)/, /a(b)/); } catch (e) { ok = false; }
    check('không ném khi exec() trả null', ok);
    check('trả false thay vì undefined khi không khớp', ok && out[0] === false && out[1] === false, JSON.stringify(out));
    // khớp thì phải giải mã được
    const out2 = run('<meta content="abc%20def">', /content="([^"]+)"/, /content="([^"]+)"/);
    check('khớp thì decode ra chuỗi', out2[0] === 'abc def', JSON.stringify(out2));
  }

  // ---------------- #49 listen() / .always
  console.log('49) listen(): không còn .always, điều kiện dừng có thật');
  {
    check('không còn `.always(` trong file', !/\.always\(/.test(src));
    // #49a mặc định TẮT (xem patch-0.5.62.py). Chỉ kiểm phần đang bật.
    const listenOn = /listen\(e\)\{if\(this\.shouldStop\|\|!this\.ctx\.userID\)return;/.test(src);
    if (listenOn) {
      check('ĐÃ BẬT #49a: không còn ctx.loggedIn', !/ctx\.loggedIn/.test(src));
      check('ĐÃ BẬT #49a: dùng ctx.userID', true);
    } else {
      check('ĐANG TẮT #49a: listen() giữ nguyên bản gốc (an toàn)', /ctx\.loggedIn/.test(src));
      console.log('      → bỏ qua phần chạy thử listen() vì mục này mặc định tắt');
    }
    const m = listenOn ? grab('listen(e){') : '';
    if (!listenOn) { /* bản gốc: chỉ kiểm cấu trúc, không chạy thử */ }
    let called = false;
    const cls = new Function('setTimeout', `return class { constructor(){this.ctx={};this.shouldStop=false} ${m} graphqlbatch(){called=true;return Promise.resolve('')} }`)(() => {});
    if (m) {
      const o = new cls();
      o.listen();
      check('chưa có userID thì không gửi request', called === false);
    }
  }

  // ---------------- #50 sa()
  console.log('50) sa(): fallback không còn `obj`');
  {
    check('không còn Object.keys(obj)', !/Object\.keys\(obj\)/.test(src));
    const i = src.indexOf('sa=n=>Object.entries?');
    const m = 'var ' + src.slice(i, src.indexOf(',$c=', i));
    const sa = new Function(m + '; return sa;')();
    check('sa() chạy đúng', JSON.stringify(sa({ a: 1, b: 2 })) === '[["a",1],["b",2]]');
  }

  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
})();
