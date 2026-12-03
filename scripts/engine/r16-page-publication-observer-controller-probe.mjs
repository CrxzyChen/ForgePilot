import { app, BrowserWindow, ipcMain } from 'electron';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { join } from 'node:path';
const out=process.argv[2], fixture=deserialize(readFileSync(join(out,'packets.bin')));
let win, current=fixture.full, refreshes=0, queued=[];
const cases=[], consoleErrors=[], pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=source=>win.webContents.executeJavaScript(source);
const send=value=>win.webContents.send('studio:workspace:runtime-state',value);
ipcMain.handle('studio:workspace:runtime-refresh',e=>{
  assert.equal(e.sender,win.webContents);assert.equal(e.senderFrame,win.webContents.mainFrame);
  refreshes++;send(queued.length?queued.shift():current);return {ok:true,value:undefined};
});
async function until(fn,label){for(let i=0;i<700;i++){if(await fn())return;await pause(10);}throw Error('TIMEOUT:'+label);}
const check=id=>cases.push({id,status:'PASS'});
const closed=()=>until(async()=>await js('window.observerProbe.listeners()')===0,'listeners retired');
async function start(){await js('window.start()');await until(async()=>await js('window.values.length')===1,'initial state');}
app.setPath('userData',join(out,'user-data'));
void app.whenReady().then(async()=>{let failure;try{
  win=new BrowserWindow({show:false,webPreferences:{preload:join(out,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.on('console-message',(_event,level,message)=>{if(level>=2)consoleErrors.push({level,message});});
  await win.loadFile(join(out,'index.html'));
  await start();assert.deepEqual(await js('window.values[0]'),fixture.initial);check('actual32actor-binary-full-complete-DTO');
  current=fixture.refresh;send(fixture.delta);await until(async()=>await js('window.values.length')===2,'delta');
  assert.deepEqual(await js('window.values[1]'),fixture.changed);check('actual32actor-binary-delta-complete-DTO');
  const malformed=structuredClone(fixture.delta);
  new DataView(malformed.controller.values).setFloat64(malformed.controller.values.byteLength-8,NaN,true);
  const before=refreshes;send(malformed);await until(()=>refreshes===before+1,'one refresh');
  await until(async()=>await js('window.values.length')===3,'recovery');assert.deepEqual(await js('window.values[2]'),fixture.changed);
  await pause(40);assert.equal(refreshes,before+1);check('invalid-binary-delta-suppressed-one-refresh-full-recovery');
  send(fixture.stop);send(fixture.reopen);current=fixture.reopen;
  await until(async()=>await js('window.values.length')===5,'stop/reopen');assert.equal(await js('window.values[3].status'),'stopped');
  assert.deepEqual(await js('window.values[4]'),fixture.reopened);check('stop-and-generation-reopen-preserve-all-values');
  await js('window.stop();window.stop()');await closed();const prior=await js('window.calls');send(current);await pause(30);
  assert.equal(await js('window.calls'),prior);check('idempotent-cancel-suppresses-late-publications');
  current=fixture.full;await js('for(let i=0;i<8;i++){window.start();window.stop();}');await closed();await pause(60);
  assert.equal(await js('window.calls'),0);check('eight-cancels-before-refresh-notifications');
  queued=[fixture.delta,fixture.full];const cold=refreshes;await start();assert.deepEqual(await js('window.values[0]'),fixture.initial);
  assert.equal(refreshes,cold+2);await pause(30);assert.equal(refreshes,cold+2);await js('window.stop()');await closed();
  check('cold-delta-missing-baseline-refreshes-once-and-never-publishes-invalid-state');
  await js('window.throwOnce=true;window.start()');await until(async()=>await js('window.calls')===1,'throwing consumer invoked');
  await until(async()=>await js('window.errors.includes("OBSERVER_CONSUMER_FAILURE")')||consoleErrors.some(v=>v.message.includes('OBSERVER_CONSUMER_FAILURE')),'consumer error visible');
  assert.equal(await js('window.observerProbe.listeners()'),1);send(fixture.delta);
  await until(async()=>await js('window.values.length')===1,'following delta after consumer error');assert.deepEqual(await js('window.values[0]'),fixture.changed);
  await js('window.stop()');await closed();check('consumer-error-visible-subscription-and-next-delta-remain-valid');
  writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases,refreshes,consoleErrors,final:{listeners:await js('window.observerProbe.listeners()')},versions:process.versions,qualification:'NOT_RUN'},null,2));
}catch(e){failure=String(e.stack??e);writeFileSync(join(out,'result.json'),JSON.stringify({status:'FAIL',failure,cases,refreshes,consoleErrors,renderer:await js('({calls:window.calls,errors:window.errors,listeners:window.observerProbe.listeners()})').catch(String)},null,2));}
finally{win?.destroy();app.exit(failure?1:0);}});
