import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R16-UI-CAPACITY-PEAKS-v1.json';
const profile=JSON.parse(readFileSync(profilePath,'utf8'));
profile.cases=['glyph-pressure-and-retained-peaks'];
const original='artifacts/engine-functional/r16-ui2-electron-resources/run-IdBp6s/electron-result.json';
const imagePath='artifacts/engine-functional/r16-ui2-electron-resources/run-IdBp6s/project/assets/neutral-ui.png';
const fontPath='third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const old=JSON.parse(readFileSync(original,'utf8'));
assert.equal(old.status,'PASS');
const publication=old.sent[0];
assert.equal(publication.updates.length,24);
const image={id:'image:neutral',sha256:hashFile(imagePath),width:16,height:16,encodedBytes:readFileSync(imagePath).length,decodedBytes:1024};
const fixture={publication,image};
mkdirSync('artifacts/engine-functional/r16-ui-capacity-leased-limit',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r16-ui-capacity-leased-limit/run-'));
const electron=createRequire(import.meta.url)('electron');
const inputs=new Set([profilePath,original,imagePath,fontPath,electron,'package-lock.json',process.argv[1],'scripts/engine/evidence.ts']);
const artifacts=[];
const probePath='scripts/engine/r16-ui-capacity-probe.mjs';
const before="checks.push('2048-entry pressure'";
const injection=`const uniqueChars=[...new Map(chars.map(ch=>[coverage.glyphId(ch.codePointAt(0)),ch])).values()];
        check(uniqueChars.length>2048,'Need2049distinctglyphs');
        const heldCache=new NativeUiGlyphCacheV2('CapacityPinned',coverage);let heldRun;
        try {
          heldRun=heldCache.prepare(uniqueChars.slice(0,2048).join(''),{size:16,align:'left'},1);
          const charged=heldCache.capacity,work=heldCache.work;
          check(work.entries===2048&&work.leases===2048,'Expected2048leasedentries');
          let rejection;try{heldCache.prepare(uniqueChars[2048],{size:16,align:'left'},1);}catch(error){rejection=error;}
          check(rejection?.message==='NATIVE_UI_GLYPH_CAPACITY','Capacityadmitted2049thleasedglyph');
          equal(heldCache.capacity,charged,'Rejectedglyphchangedcharge');
          check(heldCache.work.rasterizations===work.rasterizations&&heldCache.work.evictions===work.evictions,'Rejectedglyphallocatedorevicted');
          heldRun.release();heldRun=undefined;heldCache.dispose();
          equal(heldCache.capacity.peaks,charged.peaks,'Limitretirementerasedpeaks');
          check(heldCache.work.leases===0&&heldCache.work.entries===0,'Leasedlimitcleanup');
          checks.push('2048activeleases-reject2049-before-raster','rejection-does-not-charge-or-evict');
        }finally{heldRun?.release();heldCache.dispose();}
        `+before;
const originalProbe=readFileSync(probePath,'utf8');assert.equal(originalProbe.split(before).length,2);
const instrumented=originalProbe.replace(before,injection);assert.equal(instrumented.replace(injection,before),originalProbe);
writeFileSync(join(out,'probe-with-limit.mjs'),instrumented);
writeFileSync(join(out,'probe-patch.json'),JSON.stringify({source:probePath,sha256:hashFile(probePath),before,after:injection},null,2));
artifacts.push(join(out,'probe-with-limit.mjs'),join(out,'probe-patch.json'));
const result=await build({entryPoints:[probePath],plugins:[{name:'leased-limit-scenario',setup(api){api.onLoad({filter:/r16-ui-capacity-probe\.mjs$/},()=>({contents:instrumented,loader:'js',resolveDir:resolve('scripts/engine')}));}}],outfile:join(out,'renderer.js'),bundle:true,metafile:true,platform:'browser',logLevel:'silent'});
for(const p of Object.keys(result.metafile.inputs))inputs.add(p);
for(const name of ['renderer.js','renderer.css'])artifacts.push(join(out,name));
copyFileSync(fontPath,join(out,'font.ttf'));copyFileSync(imagePath,join(out,'image.png'));
writeFileSync(join(out,'fixture.json'),JSON.stringify(fixture));
writeFileSync(join(out,'index.html'),'<!doctype html><html><head><link rel="stylesheet" href="renderer.css"></head><body><div id="view" style="position:relative;width:1280px;height:720px"></div><script src="renderer.js"></script></body></html>');
const main=join(out,'main.mjs');
writeFileSync(main,`
import {app,BrowserWindow} from 'electron';
import {readFileSync,writeFileSync} from 'node:fs';
const out=${JSON.stringify(out)},kind=process.argv[2];
app.setPath('userData',out+'/user-'+kind);app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{let win;let result;
try{win=new BrowserWindow({show:false,width:1280,height:720,webPreferences:{contextIsolation:true,nodeIntegration:false}});
await win.loadFile(out+'/index.html');
const fixture=JSON.parse(readFileSync(out+'/fixture.json','utf8'));
result=await win.webContents.executeJavaScript('window.runCleanup('+JSON.stringify(kind)+','+JSON.stringify(fixture)+')');
result.versions=process.versions;
}catch(error){result={kind,status:'FAIL',error:String(error.stack??error)};}
finally{win?.destroy();writeFileSync(out+'/'+kind+'.json',JSON.stringify(result,null,2));app.exit(result.status==='PASS'?0:1);}});
`);
for(const name of ['font.ttf','image.png','fixture.json','index.html','main.mjs'])artifacts.push(join(out,name));
writeFileSync(join(out,'metafile.json'),JSON.stringify(result.metafile,null,2));artifacts.push(join(out,'metafile.json'));
await runEngineGate('R16','r16-game-ui-audio/1','ui-capacity-leased-limit','REAL_ELECTRON_ACTIVE_GLYPH_CAPACITY_REJECTION',profile.cases.map(kind=>({id:kind,async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;delete env.NODE_PATH;
  const child=spawn(electron,[main,kind],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',timedOut=false;
  child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
  const timer=setTimeout(()=>{timedOut=true;child.kill();},45000);
  const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
  const log=join(out,kind+'-process.json');writeFileSync(log,JSON.stringify({kind,exit,timedOut,stdout,stderr},null,2));artifacts.push(log);
  const path=join(out,kind+'.json');const row=JSON.parse(readFileSync(path,'utf8'));artifacts.push(path);
  assert(!timedOut,'Electron cleanup deadline exceeded');
  assert.equal(exit,0,JSON.stringify(row));assert.equal(row.status,'PASS',JSON.stringify(row));
  return {receipt:path,checks:row.checks.length,scope:'Current real Electron renderer with controlled publication/API failures; logical UI capacity only; no native host or process memory qualification'};
}})),[...inputs],()=>artifacts);
console.log(JSON.stringify({raw:out}));
