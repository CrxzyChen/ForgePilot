import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
// Usage: node scripts/engine-product/check-native-preview-ui-retirement.mjs <project> [player-executable]
// The regression fixture must select a native UI1 document, whose retained
// diagnostic state previously prevented the ordinary host's CLOSED receipt.
if (!process.argv[2]) throw Error('A native UI1 project fixture is required');
const projectRoot = resolve(process.argv[2]);
const out = resolve('artifacts/engine-product/native-preview-ui-retirement-' + Date.now());
mkdirSync(out);
const executable = resolve(process.argv[3] ?? 'target/debug/ai-game-player.exe');
const original = cp.spawn;
const children = [];
cp.spawn = function (file, args, options) {
  const owned = resolve(file) === executable;
  const uiVersion = owned
    ? JSON.parse(readFileSync(args[args.indexOf('--package') + 1], 'utf8')).runtime?.native?.ui?.version
    : null;
  if (owned && !['native-ui-bundle/1','native-ui-bundle/2'].includes(uiVersion))
    throw Error('Regression requires a compiled native UI1 document');
  const child = original(file, args, options);
  if (owned) {
    const row = { pid: child.pid, args, uiVersion, stdout: '', stderr: '', exit: null, close: null };
    children.push(row);
    child.stdout.on('data', data => { row.stdout = (row.stdout + data.toString()).slice(-65536); });
    child.stderr.on('data', data => { row.stderr = (row.stderr + data.toString()).slice(-65536); });
    child.on('exit', (code,signal) => { row.exit = {code,signal}; });
    child.on('close', (code,signal) => { row.close = {code,signal}; });
  }
  return child;
};
syncBuiltinESMExports();
const { NativePreviewService } = await import('../../studio/workspace/native-preview-service.ts');
const paths = [executable,'crates/player/src/native_ui_window.rs','studio/workspace/native-preview-service.ts','studio/runtime-host/adapters/native-game-host-client.ts',import.meta.filename];
const report = { version:'native-preview-ui-retirement/1', projectRoot, scope:'Two bounded ordinary native UI1 preview retirement probes; no performance qualification', hashes:Object.fromEntries(paths.map(p => [p,createHash('sha256').update(readFileSync(p)).digest('hex')])), cases:[], children };
for (const method of ['control-close','window-close']) {
  const row = {method, states:[], result:'RUNNING'}; report.cases.push(row);
  const service = new NativePreviewService({projectRoot,executable,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  try {
    row.states.push(await service.execute('player.preview.start',{}));
    await delay(800);
    row.states.push(await service.execute('player.preview.status',{}));
    if (row.states.at(-1).status !== 'running' || row.states.at(-1).tick < 1)
      throw Error('Native preview did not advance before close');
    if (method === 'control-close') row.states.push(await service.execute('player.preview.stop',{}));
    else {
      const pid = children.at(-1).pid;
      const close = original('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$p=Get-Process -Id ${pid} -ErrorAction Stop; if($p.Path -ne '${executable.replaceAll("'","''")}'){throw 'Owned process path changed'}; if(-not $p.CloseMainWindow()){throw 'Window close request rejected'}`],{windowsHide:true,stdio:['ignore','pipe','pipe']});
      let error=''; close.stderr.on('data',v=>{error+=v});
      const code = await new Promise(r => close.on('close',r));
      if(code!==0) throw Error(error);
      const deadline=performance.now()+12000;
      while(!service.snapshot().processRetired&&performance.now()<deadline) {
        row.states.push(await service.execute('player.preview.status',{}));
        await delay(100);
      }
    }
    row.final = service.snapshot();
    row.result = row.final.status==='stopped'&&row.final.processRetired&&!row.final.error&&!row.final.forced&&row.final.terminal ? 'PASS' : 'FAIL';
  } catch(error) { row.result='FAIL'; row.error=String(error.stack??error); }
  finally { await service.dispose().catch(error=>{row.disposeError=String(error)}); writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)); }
}
report.status = report.cases.every(row => row.result === 'PASS') ? 'PASS' : 'FAIL';
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({out,cases:report.cases.map(({method,result,final,error})=>({method,result,final,error})),children:children.map(({pid,exit,close,stderr})=>({pid,exit,close,stderr}))}));
if(report.cases.some(row=>row.result!=='PASS'))process.exitCode=1;
