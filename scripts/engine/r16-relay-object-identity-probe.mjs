import { app, BrowserWindow, ipcMain } from 'electron';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { join } from 'node:path';
const out = process.argv[2], fixture = deserialize(readFileSync(join(out, 'packets.bin')));
let win, current = fixture.full, refreshes = 0;
const cases = [], pause = ms => new Promise(r => setTimeout(r, ms));
const js = source => win.webContents.executeJavaScript(source);
const send = value => win.webContents.send('studio:workspace:runtime-state', value);
ipcMain.handle('studio:workspace:runtime-refresh', e => {
  assert.equal(e.sender, win.webContents); assert.equal(e.senderFrame, win.webContents.mainFrame);
  refreshes++; send(current); return { ok: true, value: undefined };
});
async function until(fn, label) { for (let i=0;i<700;i++) { if (await fn()) return; await pause(10); } throw Error('TIMEOUT:'+label); }
const check=(id,details={})=>cases.push({id,status:'PASS',details});
const work=()=>js('window.relayProbe.work()');
const closed=()=>until(async()=> (await work()).listeners===0,'all IPC listeners retired');
async function start(){await js('window.start()');await until(async()=>await js('window.values.length')===1,'initial state');await until(async()=>{const w=await work();return w.last.ack===w.last.sent;},'ACK drained');}
async function error(code){await until(async()=>await js('window.errors.includes('+JSON.stringify(code)+')'),code);await closed();}
app.setPath('userData',join(out,'user-data'));
void app.whenReady().then(async()=>{let failure;try{
 win=new BrowserWindow({show:false,webPreferences:{preload:join(out,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});await win.loadFile(join(out,'index.html'));
 await start();assert.deepEqual(await js('window.values[0]'),fixture.initial);assert.equal((await work()).channels,1);assert.equal(await js('Object.isFrozen(window.values[0])'),false);check('actual-native32actor-full-all-values-and-mutable-root');
 current=fixture.refresh;send(fixture.delta);await until(async()=>await js('window.values.length')===2,'binary delta');assert.deepEqual(await js('window.values[1]'),fixture.changed);check('actual-binary-controller-delta-all-values');
 const malformed=structuredClone(fixture.delta);new DataView(malformed.controller.values).setFloat64(malformed.controller.values.byteLength-8,NaN,true);const before=refreshes;send(malformed);await until(()=>refreshes===before+1,'original refresh');await until(async()=>await js('window.values.length')===3,'recovered value');assert.deepEqual(await js('window.values[2]'),fixture.changed);check('invalid-delta-suppressed-original-refresh');
 send(fixture.stop);send(fixture.reopen);current=fixture.reopen;await until(async()=>await js('window.values.length')===5,'stop/reopen');assert.equal(await js('window.values[3].status'),'stopped');assert.deepEqual(await js('window.values[4]'),fixture.reopened);check('stop-reopen-generation-and-values');
 await js('window.stop();window.stop()');await closed();const old=await js('window.calls');send(current);await pause(30);assert.equal(await js('window.calls'),old);check('idempotent-cancel-suppresses-later-delivery');
 await js('for(let i=0;i<8;i++){window.start();window.stop();}');await closed();await until(async()=>await js('window.closedReceiverPorts>=8'),'late handoffs closed');assert.equal(await js('window.calls'),0);assert.deepEqual(await js('window.errors'),[]);check('eight-immediate-cancels-close-late-transferred-ports');
 current=fixture.full;await start();await js('window.valuesB=[];window.stopB=window.aiGameStudio.workspace.onRuntimeState(v=>window.valuesB.push(v));void 0');await until(async()=>await js('window.valuesB.length')===1,'second subscriber');assert.equal((await work()).listeners,2);
 await js('window.values.at(-1).renderSnapshot.payload.drawables[0].id="MUTATED"');assert.deepEqual(await js('window.valuesB[0]'),fixture.initial);send(fixture.delta);await until(async()=>await js('window.valuesB.length')===2,'both delta');assert.deepEqual(await js('window.values.at(-1)'),fixture.changed);assert.deepEqual(await js('window.valuesB[1]'),fixture.changed);await js('window.stop()');assert.equal((await work()).listeners,1);send(fixture.refresh);await until(async()=>await js('window.valuesB.length')===3,'other subscriber remains');await js('window.stopB()');await closed();check('independent-subscribers-and-mutation-do-not-change-baselines');
 current=fixture.full;await js('window.throwOnce=true;window.start()');await until(async()=>await js('window.errors.includes("CONSUMER_FAILURE")'),'callback exception');assert.equal((await work()).listeners,1);send(fixture.delta);await until(async()=>await js('window.values.length')===1,'after callback throw');assert.deepEqual(await js('window.values[0]'),fixture.changed);assert.equal(await js('window.calls'),2);await js('window.stop()');await closed();check('callback-exception-visible-and-following-state-still-delivers');
 await start();await js('window.captured.at(-1).postMessage({version:"full-state-relay/1",kind:"ack",serial:999})');await error('FULL_STATE_RELAY_ACK');check('malformed-real-port-ack-retires-subscription');
 await start();await js('window.relayProbe.corrupt({version:"full-state-relay/1",kind:"state",serial:999,value:{}})');await error('FULL_STATE_RELAY_DELIVERY');check('out-of-order-native-port-envelope-not-delivered');
 await start();await js('(()=>{const c=new MessageChannel();window.postMessage({version:"full-state-relay/1",kind:"ready",id:window.ids.at(-1)},"*",[c.port2]);c.port1.close();})()');await error('FULL_STATE_RELAY_HANDOFF');check('duplicate-matching-handoff-fails-and-closes-extra-port');
 await start();const count=await js('window.calls');
 const foreignScript='<script>const c=new MessageChannel();parent.postMessage({version:"full-state-relay/1",kind:"ready",id:parent.ids.at(-1)},"*",[c.port2]);c.port1.close();</script>';
 await js('new Promise(resolve=>{const f=document.createElement("iframe");f.onload=resolve;f.srcdoc='+JSON.stringify(foreignScript)+';document.body.appendChild(f);})');await pause(30);assert.deepEqual(await js('window.errors'),[]);assert.equal((await work()).listeners,1);send(fixture.refresh);await until(async()=>await js('window.calls')>count,'foreign handoff ignored');await js('document.querySelector("iframe").remove();window.stop()');await closed();check('foreign-frame-handoff-cannot-replace-owned-port');
 await js('window.blockHandoff=true;window.start()');await error('FULL_STATE_RELAY_HANDOFF_TIMEOUT');assert.equal(await js('window.calls'),0);await js('window.blockHandoff=false;for(const p of window.captured)p.close();');check('five-second-handoff-timeout-retires-with-no-callback');
 await start();await js('window.captured.at(-1).onmessage=()=>{};void 0');send(fixture.refresh);await error('FULL_STATE_RELAY_ACK_TIMEOUT');check('five-second-stalled-ack-timeout-retires');
 await start();await js('window.captured.at(-1).onmessage=()=>{};void 0');for(let i=0;i<257;i++)send(fixture.refresh);await error('FULL_STATE_RELAY_OVERFLOW');assert.equal((await work()).last.sent,257);check('real-native-queue-256-outstanding-overflow',{publishedIncludingAcknowledgedWarmState:257});
 await start();await js('window.dispatchEvent(new Event("pagehide"))');await closed();check('pagehide-retires-owned-IPC-and-ports');
 const beforeNavigation=await js('({rows:window.identities,portMessages:window.portMessageCount})');
 await win.loadFile(join(out,'index.html'));assert.equal((await work()).listeners,0);await start();assert.deepEqual(await js('window.values[0]'),fixture.initial);await js('window.stop()');await closed();check('navigation-creates-fresh-preload-and-subscription');
 const identity=await js('({rows:window.identities,portMessages:window.portMessageCount})');
 identity.rows.unshift(...beforeNavigation.rows);identity.portMessages+=beforeNavigation.portMessages;writeFileSync(join(out,'identity.json'),JSON.stringify(identity,null,2));assert(identity.rows.length>0);assert(identity.portMessages>=identity.rows.length);
 assert(identity.rows.every(r=>r.rootSame&&r.rootMutable&&r.nested.every(n=>n.same)));
 assert(identity.rows.some(r=>r.nested.length>=4));
 check('current-port-data-and-public-callback-share-root-and-nested-identities',identity);
 const control=await js('window.noteIdentity(structuredClone(window.lastWireValue))');
 assert.equal(control.rootSame,false);assert(control.nested.length>=4);assert(control.nested.every(n=>!n.same));
 check('deliberately-copied-control-is-detected',control);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases,refreshes,final:await work(),versions:process.versions,qualification:'NOT_RUN'},null,2));
 }catch(e){failure=String(e.stack??e);writeFileSync(join(out,'result.json'),JSON.stringify({status:'FAIL',failure,cases,refreshes,renderer:await js('({values:window.values?.map(v=>({tick:v.tick,status:v.status})),errors:window.errors,calls:window.calls,work:window.relayProbe?.work()})').catch(String)},null,2));}
 finally{win?.destroy();app.exit(failure?1:0);}});
