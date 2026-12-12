const fs=require('fs'),vm=require('vm');
const target=process.argv[2];
const code=fs.readFileSync(target,'utf8');
let uncaught=[]; let connects=0; let alive=true; let handler=null; let portMsgCb=null;
function makePort(){
  return {postMessage(m){ if(!alive) throw new Error('Extension context invalidated.'); },
          onMessage:{addListener(f){portMsgCb=f;}}, onDisconnect:{addListener(){}}};
}
const win={addEventListener:(t,f)=>{if(t==='message')handler=f;}, postMessage(){}};
const ctx={
  window:win, console:{log(){},error(){}},
  chrome:{runtime:{get id(){return alive?'abc':undefined},
    connect(){ connects++; if(!alive) throw new Error('Extension context invalidated.'); return makePort(); }}},
  setInterval, clearInterval, setTimeout, clearTimeout, Date, Math, JSON,
};
ctx.self=ctx;
process.on('uncaughtException',e=>uncaught.push(e.message));
vm.createContext(ctx);
vm.runInContext(code, ctx);
portMsgCb({type:'PANCAKE_SW_READY'});   // phiên đã sẵn sàng
alive=false;                            // extension bị reload/gỡ
for(let i=0;i<5;i++){ try{ handler({source:win, data:{type:'SEND_COMMENT', taskId:'t'+i}}); }catch(e){uncaught.push('sync:'+e.message);} }
setTimeout(()=>{ console.log(target.split('/')[0],'| connects:',connects,'| uncaught:',uncaught.length,'|',[...new Set(uncaught)]); },300);
