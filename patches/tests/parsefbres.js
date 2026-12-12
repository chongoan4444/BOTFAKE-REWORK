const fs=require('fs');
function slice(file){
  const s=fs.readFileSync(file,'utf8');
  const i=s.indexOf('makeParsable(e,t){');
  const j=s.indexOf('async runStringFunction', i);
  return s.slice(i, j); // 'makeParsable(...)parseFbRes(...)'
}
function mk(file){
  const body=slice(file);
  const s='class X{'+body+'}; module.exports=new X();';
  const mod={exports:{}};
  new Function('module','C',s)(mod,{warning(){}});
  return mod.exports;
}
const orig=mk('0.5.62_0/assets/background.js-EHsGnyIc.js');
const fix =mk('0.5.62_0-fixed/assets/background.js-EHsGnyIc.js');
const cases={
 'ok json': '{"a":1}',
 'for(;;);': 'for (;;);{"a":1}',
 'rác sau json': '{"a":1}{"b":2}',
 'rác text sau json': '{"a":1}<!-- x -->',
 'ngoặc trong chuỗi': '{"a":"}not end{","b":[1,2]}',
 'hỏng hoàn toàn': 'not json at all',
 'rỗng': '',
};
for(const [k,v] of Object.entries(cases)){
  let o,f;
  try{o=JSON.stringify(orig.parseFbRes(v));}catch(e){o='THROW '+e.message.slice(0,42);}
  try{f=JSON.stringify(fix.parseFbRes(v));}catch(e){f='THROW '+e.message.slice(0,42);}
  console.log((o===f?' = ':' ≠ '), k.padEnd(20), '| gốc:', String(o).slice(0,44).padEnd(46), '| vá:', String(f).slice(0,44));
}
