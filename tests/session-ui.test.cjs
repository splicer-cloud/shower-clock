const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const api = require('../session-log.js');
const source = fs.readFileSync(require.resolve('../session-ui.js'),'utf8');
const text = node => node.textContent + node.children.map(text).join(' ');
const tick = () => new Promise(r => setImmediate(r));
function fixture({records=[], blocked=false, unavailable=false}={}) {
  let now=Date.parse('2026-11-22T16:00:00Z'), blockedWrites=false, seed=0, downloaded, clickUrl, heartbeat;
  const slots=new Map([[api.KEY,JSON.stringify({version:1,active:null,sessions:records})],
    ['shower-clock.sync.v1','old settings deliberately ignored']]);
  const storage={getItem:k=>slots.get(k)??null,setItem:(k,v)=>{if(blockedWrites)throw Error('Storage unavailable');slots.set(k,v);}};
  function element() {
    return {open:false,textContent:'',children:[],style:{},events:{},
      setAttribute(){},append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},
      addEventListener(k,fn){this.events[k]=fn;},showModal(){this.open=true;},close(){this.open=false;},remove(){},
      click(){clickUrl=this.href;this.events.click?.({stopPropagation(){}});}};
  }
  const els={},dh={},wh={},document={hidden:false,body:element(),createElement:element,
    getElementById:k=>els[k]??=element(),addEventListener:(k,fn)=>dh[k]=fn};
  const window={localStorage:storage,resetSessionTimer(){},addEventListener:(k,fn)=>wh[k]=fn};
  let tail=Promise.resolve();
  const locks={request(_,opts,fn){
    return new Promise((resolve,reject)=>{
      const abort=()=>reject(Object.assign(new Error(),{name:'AbortError'}));
      opts.signal.addEventListener('abort',abort,{once:true});
      if(blocked)return;
      tail=tail.then(async()=>{if(opts.signal.aborted)return;opts.signal.removeEventListener('abort',abort);try {resolve(await fn());}catch(e){reject(e);}});
    });
  }};
  class TestLog extends api.SessionLog{constructor(store){super(store,()=>now,()=>String(++seed));}}
  vm.runInNewContext(source,{document,window,navigator:unavailable?{}:{locks},AbortController,Intl,
    ShowerSessions:{...api,SessionLog:TestLog},setInterval:fn=>heartbeat=fn,setTimeout(){},Blob,
    URL:{createObjectURL(blob){downloaded=blob;return 'blob:synthetic-csv';},revokeObjectURL(){} }});
  return {els,clock:ms=>now+=ms,heart:()=>heartbeat(),fail:on=>blockedWrites=on,
    state:()=>JSON.parse(storage.getItem(api.KEY)),csv:()=>downloaded.text(),url:()=>clickUrl,
    life:hidden=>{document.hidden=hidden;dh.visibilitychange();},windowEvent:k=>wh[k]()};
}
test('same-cycle hide/show reacquires; next >=60s session is recorded',async()=>{
 const f=fixture();await tick();f.els['session-log-btn'].click();
 assert.match(f.els['log-status'].textContent,/Recording now/);
 f.clock(69000);f.life(true);f.life(false);await tick();
 assert.equal(f.state().sessions[0].durationMs,69000);
 assert.equal(f.els['session-count'].textContent,'1 completed');
 assert.equal(f.state().active.id,'2');
 f.clock(60000);f.windowEvent('pagehide');f.windowEvent('pageshow');await tick();
 assert.deepEqual(f.state().sessions.map(row=>row.durationMs),[69000,60000]);
 assert.equal(f.state().active.id,'3');
});
test('opening local Log groups preserved rows and exports offline without fetching',async()=>{
 const a=Date.parse('2026-11-22T00:45:00Z'), row=(id,start,ms,estimated)=>({id,start,end:start+ms,durationMs:ms,estimated,timezone:'America/New_York'});
 const f=fixture({records:[row('old-one',a,65000),row('old-two',a+600000,125000,true)]});await tick();
 f.els['session-log-btn'].click();
 assert.equal(f.els['session-count'].textContent,'2 completed');
 assert.match(text(f.els['log-days']),/Nov 21, 2026.*3:10.*Estimated end/);
 f.els['log-export'].click();
 assert.equal(f.url(),'blob:synthetic-csv');
 assert.match(await f.csv(),/"old-one"[\s\S]*"old-two"/);
});
test('unavailable Web Locks remains visibly actionable',()=>{
 const f=fixture({unavailable:true});f.els['session-log-btn'].click();
 assert.match(f.els['log-status'].textContent,/cannot record/);
});
test('another tab holding the lock is visible; no background session is invented',()=>{
 const f=fixture({blocked:true});f.els['session-log-btn'].click();
 assert.match(f.els['log-status'].textContent,/Waiting for the other clock tab/);
 assert.equal(f.state().active,null);
});
test('temporarily failed save retains exportable row through resume',async()=>{
 const f=fixture();await tick();f.clock(69000);f.heart();f.fail(true);f.life(true);f.life(false);await tick();
 f.els['session-log-btn'].click();f.els['log-export'].click();
 assert.match(await f.csv(),/"69"/);
 assert.match(f.els['log-status'].textContent,/Could not save/);
 f.fail(false);f.life(true);f.life(false);await tick();
 assert.equal(f.state().sessions.length,1);
 assert.equal(f.state().sessions[0].durationMs,69000);
});
