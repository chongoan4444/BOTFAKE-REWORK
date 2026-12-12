const fs=require('fs');
const file=process.argv[2];
const s=fs.readFileSync(file,'utf8');
const ui=s.indexOf('class Uc{');
const gi=s.indexOf('const G=(n,e)=>{');
let d=0,start=gi+'const G='.length,end=-1;
for(let i=start;i<s.length;i++){const c=s[i];if(c==='{')d++;else if(c==='}'){d--;if(d===0){end=i+1;break;}}}
const helpers=s.slice(ui,end);
const ci=s.indexOf('async ctxFromHtml(e)');
const cj=s.indexOf('buildHeaders(){',ci);
const body=s.slice(ci,cj);
let calls=0;
const html=[
 `["MRequestConfig",[],{"a":1},258]`,
 `["SiteData",[],{"server_revision":1},141]`,
 `["ServerNonce",[],{"ServerNonce":"x"},141]`,
 `["WebConnectionClassServerGuess",[],{"connectionClass":"x"},141]`,
 `["MercuryServerRequestsConfig",[],{"msgrRegion":"prn"},141]`,
 `["USIDMetadata",[],{"k":"v"},141]`,
 `["LSD",[],{"token":"t"},323]`,
].join('');
const K=async x=>{calls++; return JSON.parse(x);};
const G=new Function('return (function(){'+helpers+'; return G;})()')();
const Cls=new Function('self','C','K','G','return class{'+body+'}')(globalThis.self={},{log(){}},K,G);
const obj=new Cls();
obj.ctx={}; obj.webSession={setServerNonce(){}}; obj.runStringFunction=async(c)=>{calls++;console.log('   [FALLBACK] offscreen:',String(c).replace(/\n/g,' ').slice(0,80));return{}};
(async()=>{
  await obj.ctxFromHtml(html);
  await new Promise(r=>setTimeout(r,50));
  console.log(file.split('/')[0].padEnd(16),'| vòng offscreen:',String(calls).padStart(2),
    '| lsd:',String(obj.ctx.lsd),'| mercury:',JSON.stringify(obj.MercuryServerRequestsConfig||null),
    '| usid:',JSON.stringify(obj.ctx.usid_metadata||null),'| SiteData:',!!obj.SiteData);
})().catch(e=>console.log('ERR',e.message));
