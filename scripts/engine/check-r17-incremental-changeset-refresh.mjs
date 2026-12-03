import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {syncBuiltinESMExports} from 'node:module';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {ChangeSetRefreshWatcher} from '../../studio/electron/changeset-refresh-watcher.ts';
import {EventEmitter} from 'node:events';
let protocol,host,view;
try{protocol=await import('../../studio/contracts/changeset-refresh.ts');host=await import('../../studio/electron/changeset-refresh-notifications.ts');view=await import('../../studio/electron/renderer/changeset-refresh-queue.ts');}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const requireModules=()=>{assert(protocol&&host&&view,'NOT_IMPLEMENTED: incremental proposal refresh modules');};
const id=n=>'changeset:00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const change=(n,date='2026-10-14T00:00:00Z')=>({id:id(n),createdAt:date,summary:String(n)});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const wait=()=>new Promise(r=>setTimeout(r,100));
const notification=(ids,projectRoot='project-A')=>({format:'changeset-refresh/1',projectRoot,scope:'records',ids});

void test('C01 strict version/project/bounded semantic selection',()=>{
 requireModules();assert.deepEqual(protocol.parseChangeSetRefresh(notification([id(1)])),notification([id(1)]));
 for(const value of [null,{},notification([]),notification([id(1),id(1)]),notification(['../escape']),notification(Array.from({length:65},(_,i)=>id(i))),{...notification([id(1)]),format:'unknown'},{...notification([id(1)]),projectRoot:''}])assert.throws(()=>protocol.parseChangeSetRefresh(value));
 assert.deepEqual(protocol.parseChangeSetRefresh({format:'changeset-refresh/1',projectRoot:'A',scope:'all'}),{format:'changeset-refresh/1',projectRoot:'A',scope:'all'});
 assert.throws(()=>protocol.parseChangeSetRefresh({format:'changeset-refresh/1',projectRoot:'A',scope:'all',ids:[id(1)]}));
});
void test('C02 watcher batches addressed records and ignores unrelated files',async()=>{
 requireModules();const published=[],n=new host.ChangeSetRefreshNotifications('A',v=>published.push(v),5);
 assert.equal(n.request('scenes/main.game.json'),false);assert.equal(n.request('.aigame/local/test-results/test.json'),false);
 assert.equal(n.request('.aigame\\local\\changes\\'+id(2).replace(':','_')+'.json'),true);
 n.request('.aigame/local/changes/'+id(2).replace(':','_')+'.json');n.request('.aigame/local/changes/'+id(1).replace(':','_')+'.json');await wait();
 assert.deepEqual(published,[notification([id(1),id(2)],'A')]);n.dispose();
});
void test('C03 overflow and unknown changes become full invalidations',async()=>{
 requireModules();const published=[],n=new host.ChangeSetRefreshNotifications('A',v=>published.push(v),5);
 for(let i=0;i<65;i++)n.request('.aigame/local/changes/'+id(i).replace(':','_')+'.json');await wait();
 n.request(null);await wait();n.request('.aigame/local/changes/unrecognized.json');await wait();n.request('.aigame/local/changes');await wait();
 assert.equal(published.length,4);assert(published.every(v=>v.scope==='all'&&!('ids'in v)));n.dispose();
});
void test('C04 disposed notifications never publish',async()=>{
 requireModules();const published=[],n=new host.ChangeSetRefreshNotifications('A',v=>published.push(v),5);n.request(null);n.dispose();n.request(null);await wait();assert.deepEqual(published,[]);
});
function queue(options={}){
 requireModules();let state=[change(1),change(2)];const calls=[],errors=[];
 const q=new view.ChangeSetRefreshQueue({projectRoot:'A',readAll:async()=>{calls.push('all');return [change(1),change(2)];},readSelected:async ids=>{calls.push(ids);return ids.map(i=>({id:i,change:{id:i,createdAt:'2026-10-15',summary:'new'}}));},publish:fn=>{state=fn(state);},onError:e=>errors.push(String(e)),...options});
 return{q,calls,errors,get state(){return state;}};
}
void test('C05 duplicate deltas coalesce and preserve unrelated record identity',async()=>{
 const x=queue(),untouched=x.state[1];const a=x.q.request(notification([id(1)],'A')),b=x.q.request(notification([id(1)],'A'));await Promise.all([a,b]);assert.deepEqual(x.calls,[[id(1)]]);assert.equal(x.state[1],untouched);assert.equal(x.state[0].summary,'new');
});
void test('C06 in-flight full read retains subsequent record invalidation',async()=>{
 const entered=deferred(),release=deferred();const x=queue({readAll:()=>{entered.resolve();return release.promise;}});const first=x.q.requestFull();await entered.promise;const second=x.q.request(notification([id(3)],'A'));release.resolve([change(1)]);await Promise.all([first,second]);assert.deepEqual(x.calls,[[id(3)]]);assert.deepEqual(x.state.map(c=>c.id),[id(3),id(1)]);
});
void test('C07 repeated changes during read re-read the same record',async()=>{
 const entered=deferred(),release=deferred();let reads=0;const x=queue({readSelected:async ids=>{reads++;if(reads===1){entered.resolve();await release.promise;}return ids.map(i=>({id:i,change:{id:i,createdAt:'2026',summary:String(reads)}}));}});
 const a=x.q.request(notification([id(1)],'A'));await entered.promise;const b=x.q.request(notification([id(1)],'A'));release.resolve();await Promise.all([a,b]);assert.equal(reads,2);assert.equal(x.state.find(c=>c.id===id(1)).summary,'2');
});
void test('C08 full invalidation supersedes pending IDs; pending overflow is full',async()=>{
 const x=queue();await Promise.all([x.q.request(notification([id(3)],'A')),x.q.requestFull()]);assert.deepEqual(x.calls,['all']);
 x.calls.length=0;await Promise.all(Array.from({length:65},(_,i)=>x.q.request(notification([id(i)],'A'))));assert.deepEqual(x.calls,['all']);
});
void test('C09 delete and restore records without losing other history',async()=>{
 let missing=true;const x=queue({readSelected:async ids=>ids.map(i=>({id:i,change:missing?null:change(1,'2026-10-16')}))});await x.q.request(notification([id(1)],'A'));assert.deepEqual(x.state.map(c=>c.id),[id(2)]);missing=false;await x.q.request(notification([id(1)],'A'));assert.deepEqual(x.state.map(c=>c.id),[id(1),id(2)]);
});
void test('C10 failed refresh preserves state and later notification recovers',async()=>{
 let fail=true;const x=queue({readSelected:async ids=>{if(fail)throw Error('corrupt record');return ids.map(i=>({id:i,change:change(3)}));}});const before=x.state;await x.q.request(notification([id(3)],'A'));assert.equal(x.state,before);assert.equal(x.errors.length,1);fail=false;await x.q.request(notification([id(3)],'A'));assert.equal(x.state.length,3);
});
void test('C11 wrong-project notifications and disposed late replies are ignored',async()=>{
 const entered=deferred(),release=deferred();const x=queue({readAll:()=>{entered.resolve();return release.promise;}});await x.q.request(notification([id(1)],'B'));assert.deepEqual(x.calls,[]);const before=x.state,p=x.q.requestFull();await entered.promise;x.q.dispose();release.resolve([]);await p;assert.equal(x.state,before);await x.q.requestFull();assert.deepEqual(x.errors,[]);
});
void test('C12 malformed selected reply cannot partially replace records',async()=>{
 const x=queue({readSelected:async()=>[{id:id(1),change:change(2)}]});const before=x.state;await x.q.request(notification([id(1)],'A'));assert.equal(x.state,before);assert.equal(x.errors.length,1);
});
function serviceFixture(){
 requireModules();assert.equal(typeof StudioChangeSetService.prototype.readSelected,'function','NOT_IMPLEMENTED: selected durable read');
 const source=read('artifacts/engine-functional/r17-workbench-long-session-repaired/diagnostic-erBZ0g/1-mixed-common/result.json');
 const root=fs.mkdtempSync(resolve('artifacts/engine-functional/r17-incremental-changeset-refresh/unit-')),folder=join(root,'.aigame/local/changes');fs.mkdirSync(folder,{recursive:true});
 const selected=source.transactions.slice(0,3),receipts=new Map();for(const t of selected){fs.copyFileSync(t.storedProposal.path,join(folder,t.proposal.id.replace(':','_')+'.json'));const r=read(t.transactionReceipt.path);receipts.set(r.identity.id,r);}
 const registry={withTransactionReceipts:(ids,cb)=>cb(ids.map(i=>receipts.get(i.id)??null))};const service=new StudioChangeSetService({projectRoot:root,kernelCliPath:'unused-unit-fixture',registry});
 return{service,selected,folder,receipts};
}
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
void test('C13 selected durable reads never enumerate full history and isolate caller writes',()=>{
 const x=serviceFixture(),ids=x.selected.slice(0,2).map(t=>t.proposal.id);let reads=0,enumerations=0;const fsRead=fs.readFileSync,fsDir=fs.readdirSync;
 fs.readFileSync=function(p,...args){if(String(p).startsWith(x.folder))reads++;return fsRead(p,...args);};fs.readdirSync=function(...args){enumerations++;return fsDir(...args);};syncBuiltinESMExports();let result;
 try{result=x.service.readSelected(ids);}finally{fs.readFileSync=fsRead;fs.readdirSync=fsDir;syncBuiltinESMExports();}
 assert.equal(reads,2);assert.equal(enumerations,0);assert.deepEqual(result.map(r=>r.id),ids);const expected=structuredClone(result);result[0].change.summary='mutated';result[0].change.files[0].path='mutated';assert.deepEqual(x.service.readSelected(ids),expected);
});
void test('C14 same-size same-mtime edit, deletion and restoration stay visible',()=>{
 const x=serviceFixture(),target=x.selected[0].proposal.id,p=join(x.folder,target.replace(':','_')+'.json'),original=fs.readFileSync(p,'utf8');fs.utimesSync(p,1700000000,1700000000);const before=fs.statSync(p);const c=JSON.parse(original);const changedSummary=(c.summary[0]==='N'?'n':'N')+c.summary.slice(1),changed=original.replace(JSON.stringify(c.summary),JSON.stringify(changedSummary));assert.notEqual(changed,original);assert.equal(changed.length,original.length);fs.writeFileSync(p,changed);fs.utimesSync(p,1700000000,1700000000);assert.equal(fs.statSync(p).mtimeMs,before.mtimeMs);assert.equal(x.service.readSelected([target])[0].change.summary,changedSummary);fs.unlinkSync(p);assert.deepEqual(x.service.readSelected([target]),[{id:target,change:null}]);fs.writeFileSync(p,original);assert.equal(x.service.readSelected([target])[0].change.summary,c.summary);
});
void test('C15 corrupt/mismatched records and invalid selections are errors',()=>{
 const x=serviceFixture(),target=x.selected[0].proposal.id,p=join(x.folder,target.replace(':','_')+'.json'),raw=fs.readFileSync(p,'utf8');
 for(const ids of [[],[target,target],['../escape'],Array.from({length:65},(_,i)=>id(i)),null])assert.throws(()=>x.service.readSelected(ids));
 fs.writeFileSync(p,'{bad');assert.throws(()=>x.service.readSelected([target]));fs.writeFileSync(p,JSON.stringify({...JSON.parse(raw),id:id(99)}));assert.throws(()=>x.service.readSelected([target]));fs.writeFileSync(p,raw);
});
void test('C16 atomic temporary and final notifications address one durable record',async()=>{
 requireModules();const published=[],n=new host.ChangeSetRefreshNotifications('A',v=>published.push(v),5),path='.aigame/local/changes/'+id(1).replace(':','_')+'.json';
 n.request(path+'.11111111-1111-1111-1111-111111111111.tmp');n.request(path);await wait();assert.deepEqual(published,[notification([id(1)],'A')]);n.dispose();
});
void test('C17 malformed notification reports error without losing the view',async()=>{
 const x=queue(),before=x.state;await x.q.request({format:'unknown',projectRoot:'A',scope:'all'});assert.equal(x.errors.length,1);assert.equal(x.state,before);assert.deepEqual(x.calls,[]);
});
void test('C18 selected desktop request rejects stale project before reading',()=>{
 requireModules();assert.deepEqual(protocol.parseSelectedChangeSetRequest({projectRoot:'A',ids:[id(1)]},'A'),[id(1)]);
 assert.throws(()=>protocol.parseSelectedChangeSetRequest({projectRoot:'A',ids:[id(1)]},'B'),e=>e.code==='WORKSPACE_CHANGED');
 assert.throws(()=>protocol.parseSelectedChangeSetRequest({projectRoot:'A',ids:[id(1)],extra:true},'A'));
});
void test('C19 receipt mismatch rejects and committed receipt recovery remains active',()=>{
 const x=serviceFixture(),target=x.selected[0].proposal.id,p=join(x.folder,target.replace(':','_')+'.json'),stored=read(p),receipt=x.receipts.get(stored.transactionId),original=structuredClone(receipt.files);
 receipt.files[0].afterHash='bad';assert.throws(()=>x.service.readSelected([target]),e=>e.code==='CHANGESET_RECEIPT_MISMATCH');receipt.files=original;
 fs.writeFileSync(p,JSON.stringify({...stored,status:'approved',transactionId:undefined}));assert.equal(x.service.readSelected([target])[0].change.status,'applied');assert.equal(read(p).status,'applied');
});
void test('C20 actual Electron watcher events retain record scope through atomic writes',async()=>{
 requireModules();const raw=read('artifacts/engine-functional/r17-incremental-changeset-refresh/watch-iGihe0/result.json');assert.equal(raw.versions.electron,'44.1.1');
 const published=[],n=new host.ChangeSetRefreshNotifications('A',v=>published.push(v),5);
 for(const stage of ['create','replace','same-size-edit','delete','restore']){
  const events=raw.events.filter(e=>e.stage===stage);assert(events.length>0);for(const e of events)n.request(e.filename,e.event);await wait();
 }
 assert.equal(published.length,5);assert(published.every(v=>v.scope==='records'&&v.ids.length===1&&v.ids[0]===id(1)));
 for(const e of raw.events.filter(e=>e.stage==='replace-directory'))n.request(e.filename,e.event);await wait();assert.equal(published.at(-1).scope,'all');n.dispose();
});
void test('C21 metadata-only directory changes do not suppress replacement invalidation',async()=>{
 requireModules();const published=[],n=new host.ChangeSetRefreshNotifications('A',v=>published.push(v),5);n.request('.aigame/local/changes','change');await wait();assert.deepEqual(published,[]);
 for(const path of ['.aigame/local/changes','.aigame/local','.aigame']){n.request(path,'rename');await wait();assert.equal(published.at(-1).scope,'all');}assert.equal(published.length,3);n.dispose();
});

function watchFixture() {
 const root=fs.mkdtempSync(resolve('artifacts/engine-functional/r17-incremental-changeset-refresh/watch-unit-')),folder=join(root,'.aigame/local/changes');fs.mkdirSync(folder,{recursive:true});return{root,folder,published:[]};
}
void test('C22 dedicated native watcher reads addressed files despite unknown project events',async()=>{
 const x=watchFixture(),w=new ChangeSetRefreshWatcher(x.root,v=>x.published.push(v),5);
 try{await wait();x.published.length=0;w.request(null,'change');fs.writeFileSync(join(x.root,'unrelated.json'),'{}');await wait();assert.deepEqual(x.published,[]);
 fs.writeFileSync(join(x.folder,id(1).replace(':','_')+'.json'),'{}');w.request(null,'change');await wait();assert.deepEqual(x.published,[notification([id(1)],x.root)]);
 }finally{w.dispose();}
});
void test('C23 replaced proposal directory retires old watch and follows new contents',async()=>{
 const x=watchFixture(),w=new ChangeSetRefreshWatcher(x.root,v=>x.published.push(v),5),name=id(1).replace(':','_')+'.json';
 try{await wait();x.published.length=0;fs.renameSync(x.folder,x.folder+'-old');fs.mkdirSync(x.folder);w.request('.aigame/local/changes','rename');await wait();assert.equal(x.published.at(-1).scope,'all');x.published.length=0;
 fs.writeFileSync(join(x.folder+'-old',name),'{}');await wait();assert.deepEqual(x.published,[]);fs.writeFileSync(join(x.folder,name),'{}');await wait();assert.deepEqual(x.published,[notification([id(1)],x.root)]);
 }finally{w.dispose();}
});
void test('C24 missing directory recovers on an unknown project event',async()=>{
 const x=watchFixture(),w=new ChangeSetRefreshWatcher(x.root,v=>x.published.push(v),5);
 try{await wait();x.published.length=0;fs.rmdirSync(x.folder);w.request(null,'change');await wait();assert.equal(x.published.at(-1).scope,'all');fs.mkdirSync(x.folder);w.request(null,'change');await wait();assert.equal(x.published.at(-1).scope,'all');x.published.length=0;
 fs.writeFileSync(join(x.folder,id(2).replace(':','_')+'.json'),'{}');await wait();assert.deepEqual(x.published,[notification([id(2)],x.root)]);
 }finally{w.dispose();}
});
void test('C25 dedicated missing filename/error invalidates all and retired callbacks cannot publish',async()=>{
 const x=watchFixture(),native=fs.watch,watches=[];let fail=false;
 fs.watch=(_path,_options,callback)=>{if(fail)throw Error('watch unavailable');const watcher=new EventEmitter();watcher.close=()=>{watcher.closed=true;};watches.push({watcher,callback});return watcher;};syncBuiltinESMExports();
 let w;try{w=new ChangeSetRefreshWatcher(x.root,v=>x.published.push(v),5);await wait();x.published.length=0;
 watches[0].callback('change',null);await wait();assert.equal(x.published.at(-1).scope,'all');fail=true;watches[0].watcher.emit('error',Error('lost watch'));await wait();assert.equal(x.published.at(-1).scope,'all');assert(watches[0].watcher.closed);
 x.published.length=0;w.request(null);await wait();assert.equal(x.published.at(-1).scope,'all');assert.equal(watches.length,1);fail=false;w.request(null);await wait();assert.equal(watches.length,2);x.published.length=0;
 watches[0].callback('change',null);await wait();assert.deepEqual(x.published,[]);watches[1].callback('rename',id(1).replace(':','_')+'.json');await wait();assert.deepEqual(x.published,[notification([id(1)],x.root)]);
 w.dispose();x.published.length=0;watches[1].callback('change',null);w.request(null);await wait();assert.deepEqual(x.published,[]);assert(watches[1].watcher.closed);
 }finally{w?.dispose();fs.watch=native;syncBuiltinESMExports();}
});
