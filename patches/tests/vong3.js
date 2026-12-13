// vong3.js — kiểm chứng #41 (parse an toàn), #42 (giới hạn 200), #43 (watchdog), #44 (referer cache)
const fs = require('fs');
const dir = process.argv[2] || '0.5.62_0-fixed';
const src = fs.readFileSync(dir + '/assets/background.js-EHsGnyIc.js', 'utf8');

let failed = 0;
const check = (n, c, d) => { console.log((c ? '  [x] ' : '  [ ] FAIL ') + n + (d ? '  — ' + d : '')); if (!c) failed++; };

// lấy 1 method/arrow theo ngoặc cân bằng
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

// ---------------- #41
console.log('41) isUploadBlocked: cache hỏng không được ném');
{
  const m = grab('async isUploadBlocked(e){');
  const mk = (store) => {
    const removed = [];
    const q = { getItem: async k => store[k] ?? null, removeItems: async ks => removed.push(...ks) };
    const C = { warning: () => {} };
    const Cls = new Function('q', 'C', `return class { ${m} }`)(q, C);
    return { o: new Cls(), removed };
  };
  (async () => {
    // cache hỏng
    const a = mk({ uploadBlocked: '{broken json' });
    let threw = false, r;
    try { r = await a.o.isUploadBlocked('p1'); } catch (e) { threw = true; }
    check('không ném khi JSON hỏng', !threw);
    check('trả false khi cache hỏng', r === false);
    check('xoá key hỏng', a.removed.includes('uploadBlocked'));
    // cache tốt còn hạn
    const b = mk({ uploadBlocked: JSON.stringify({ p1: { expiredAt: Date.now() + 1e6 } }) });
    check('cache tốt còn hạn => true', (await b.o.isUploadBlocked('p1')) === true);
    // cache tốt hết hạn
    const c = mk({ uploadBlocked: JSON.stringify({ p1: { expiredAt: Date.now() - 1e6 } }) });
    check('cache tốt hết hạn => false', (await c.o.isUploadBlocked('p1')) === false);
    // thiếu key
    const d = mk({});
    check('không có cache => false', (await d.o.isUploadBlocked('p1')) === false);
    next42();
  })();
}

// ---------------- #42
function next42() {
  console.log('42) feedback cache: parse an toàn + giới hạn 200 entry');
  {
    // dựng hàm cachefeedbackId(postViewShare) từ source
    const m = grab('U(this,"cachefeedbackId",async()=>{try{const e=await q.getItem("postViewShare")');
    // m có dạng U(this,"cachefeedbackId",async()=>{...})  -> lấy phần thân
    const bodyStart = m.indexOf('async()=>{') + 'async()=>{'.length;
    const body = m.slice(bodyStart, m.lastIndexOf('}'));
    check('cache post dùng try', /try\{/.test(body));
    check('cache post giới hạn 200', /_k\.length>200/.test(body));
    check('feedbackFromCache post có try', /feedbackFromCache",async\(\)=>\{try\{/.test(src) || /async\(\)=>\{try\{[^}]*postViewShare/.test(src));

    const store = {};
    const q = { getItem: async k => store[k] ?? null, setItem: async (k, v) => { store[k] = v; } };
    const C = { warning: () => {} };
    const f = new Function('q', 'C', `return async function(){ ${body} }`)(q, C);

    (async () => {
      for (let i = 0; i < 300; i++) {
        await f.call({ postId: 'p' + i, feedbackId: 'f' + i });
      }
      const obj = JSON.parse(store.postViewShare || '{}');
      const cnt = Object.keys(obj).length;
      check('sau 300 lần ghi chỉ còn <=200 entry', cnt > 0 && cnt <= 200, 'entries=' + cnt);
      check('entry mới nhất vẫn còn', obj.p299 === 'f299');
      next43();
    })();
  }
}

// ---------------- #43
function next43() {
  console.log('43) listen(): không hẹn giờ lại sau khi stop');
  check('có kiểm tra shouldStop trước setTimeout', /if\(s!="success"\)\{if\(t\.shouldStop\)return;/.test(src));
  check('không còn nhánh hẹn giờ không điều kiện',
    !/if\(s!="success"\)\{t\.currentlyRunning=setTimeout/.test(src));
  next44();
}

// ---------------- #44
function next44() {
  console.log('44) referer: cache RAM + giới hạn 300');
  check('Wa dùng self.__refCache', /Wa=function\(\)\{const _c=\(\)=>self\.__refCache/.test(src));
  check('Wa giới hạn 300', /_k\.length>300/.test(src));
  check('Wa.get đọc cache trước', /if\(Object\.keys\(a\)\.length\)return a\[e\]/.test(src));
  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
}
