// optimizations.js — kiểm chứng các mục tối ưu #25, #28, #31, #33, #34
//   node patches/tests/optimizations.js [thư mục build, mặc định 0.5.62_0-fixed]
const fs = require('fs');
const path = require('path');

const dir = process.argv[2] || '0.5.62_0-fixed';
const file = path.join(dir, 'assets/background.js-EHsGnyIc.js');
const src = fs.readFileSync(file, 'utf8');

// ---- tiện ích: lấy 1 method bằng cách cân bằng ngoặc
function method(sig) {
  const i = src.indexOf(sig);
  if (i < 0) throw new Error('không thấy ' + sig);
  let d = 0, started = false;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (c === '{') { d++; started = true; }
    else if (c === '}') { d--; if (started && d === 0) return src.slice(i, k + 1); }
  }
  throw new Error('ngoặc không cân bằng: ' + sig);
}

let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? '  [x] ' : '  [ ] FAIL ') + name + (detail ? '  — ' + detail : ''));
  if (!cond) failed++;
}

// =====================================================================
console.log('25) ctxFromHtml: cảnh báo token thiếu (thay cho catch{} im lặng)');
{
  const m = method('__ctxAudit(){');
  const warns = [];
  const ctx = {C: {warning: s => warns.push(s)}};
  const fn = new Function('C', `return class { ${m} }`)(ctx.C);
  const a1 = new fn(); a1.ctx = {}; a1.SiteData = {};
  a1.__ctxAudit();
  check('báo đủ các token thiếu', warns.length === 1 && /MRequestConfig/.test(warns[0]) &&
        /LSD/.test(warns[0]) && !/SiteData/.test(warns[0]), warns[0]);
  const warns2 = [];
  const fn2 = new Function('C', `return class { ${m} }`)({warning: s => warns2.push(s)});
  const a2 = new fn2();
  Object.assign(a2, {ctx: {lsd: 'x'}, SiteData: {}, ServerNonce: {}, WebConnectionClassServerGuess: {},
            MercuryServerRequestsConfig: {}, m_request_config: {}});
  a2.__ctxAudit();
  check('không báo gì khi đủ token', warns2.length === 0);
}

// =====================================================================
console.log('28) offscreen: tối đa 2 lời gọi song song');
{
  const m = method('async runStringFunction(e,t){');
  let running = 0, maxRunning = 0, done = 0;
  const se = {_taskIdCounter: 0};
  se.prototype = {__rsfRun: function () {
    running++; maxRunning = Math.max(maxRunning, running);
    return new Promise(r => setTimeout(() => { running--; done++; r('ok'); }, 20));
  }};
  const env = {self: {}, q: {}, se, Zi: async () => {}, JSON};
  const factory = new Function('self', 'se', 'Zi', 'JSON', `return class { ${m} }`);
  const Cls = factory(env.self, se, env.Zi, JSON);
  const obj = new Cls();
  Promise.all(Array.from({length: 6}, (_, i) => obj.runStringFunction('code' + i, [])))
    .then(res => {
      check('cả 6 lời gọi đều xong', done === 6, 'done=' + done);
      check('không quá 2 lời gọi đồng thời', maxRunning <= 2, 'max=' + maxRunning);
      check('kết quả không bị đổi', res.every(r => r === 'ok'));
      next33();
    });
}

// =====================================================================
function next33() {
  console.log('33) log: gộp vào RAM, không ghi storage mỗi dòng');
  const m = method('async log(e,t){');
  let setItemCalls = 0, getItemCalls = 0, sent = 0;
  let store = {};
  const q = {
    getItem: async k => { getItemCalls++; return store[k] ?? null; },
    setItem: async (k, v) => { setItemCalls++; store[k] = v; },
  };
  const C = {log: () => {}};
  const li = 30, ya = 'CACHE_REQUEST_FREQUENCY';
  const factory = new Function('q', 'C', 'li', 'ya', 'setTimeout', 'JSON', 'self', `return class { ${m} }`);
  const Cls = factory(q, C, li, ya, setTimeout, JSON, {});
  const obj = new Cls();
  obj.sendLog = async () => { sent++; };

  const p = (async () => {
    for (let i = 0; i < 50; i++) await obj.log('page1', 'init_inbox_normal');
  })();
  p.then(() => {
    check('50 dòng log ⇒ gần như không ghi storage ngay', setItemCalls === 0, 'setItem=' + setItemCalls);
    setTimeout(() => {
      check('sau 5 s mới ghi 1 lần', setItemCalls === 1, 'setItem=' + setItemCalls);
      check('vẫn gửi telemetry khi vượt ngưỡng 30', sent === 1, 'sent=' + sent);
      check('chỉ đọc storage 1 lần', getItemCalls === 1, 'getItem=' + getItemCalls);
      next31();
    }, 5300);
  });
}

// =====================================================================
function next31() {
  console.log('31) GraphQL: chỉ retry 1 lần');
  check('graphql() có chặn khi đã retry', /if\(x==="retry"\)return r\?/.test(src));
  check('graphqlbatch() có chặn khi đã retry', /if\(u==="retry"\)return r\?/.test(src));
  check('không còn retry không điều kiện',
    !/if\(x==="retry"\)return await Ze\(\),\s*await\(await le/.test(src));

  console.log('34) Z(): không còn đọc/ghi storage');
  const zi = src.indexOf('Z=async()=>');
  check('Z() là no-op', src.slice(zi, zi + 16) === 'Z=async()=>{},el',
        src.slice(zi, zi + 20));
  check('Z() không còn requestCount', !/Z=async\(\)=>\{[^}]*requestCount/.test(src));

  console.log(failed ? `\n${failed} kiểm tra THẤT BẠI` : '\nTẤT CẢ OK');
  process.exit(failed ? 1 : 0);
}
