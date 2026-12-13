// status-retry.js — ks() phải dừng sau 12 lần (chống timer rác vô hạn)
const fs=require('fs');
const src=fs.readFileSync('0.5.62_0-fixed/assets/background.js-EHsGnyIc.js','utf8');
const i=src.indexOf('ks=async(n,e=0)=>');
let d=0,s0=src.indexOf('{',i),end=-1;
for(let k=s0;k<src.length;k++){const c=src[k];if(c==='{')d++;else if(c==='}'){d--;if(d===0){end=k+1;break;}}}
const body=src.slice(src.indexOf('ks=',i),end).replace(/^ks=/,'');
let calls=0, warns=[], posts=0;
const timers=[];
const env={
  so: async()=>({a:null}),                 // luôn thiếu => nhánh retry
  C:{warning:s=>warns.push(s)},
  self:{pancake_ext_version:269},
  setTimeout:(f,ms)=>{timers.push(f);return timers.length},
  q:{},
};
const fn=new Function('so','C','self','setTimeout','console',`let ks=${body.replace(/^ks=/,'')};return ks;`)(env.so,env.C,env.self,env.setTimeout,console);
(async()=>{
  await fn({port:{postMessage(){posts++}}},0);
  console.log('lần 1 xong, số timer chờ:', timers.length);
  // chạy 15 lần "chu kỳ" để xem có dừng
  for(let k=0;k<15 && timers.length;k++){ const f=timers.pop(); await f(); }
  const ok = timers.length===0 && warns.length===1 && /12 lan thu/.test(warns[0]);
  console.log(ok?'  [x] ks() dừng sau 12 lần và có cảnh báo':'  [ ] FAIL ks() vẫn retry vô hạn');
  process.exit(ok?0:1);
})();
