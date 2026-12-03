import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import electron from 'electron';
const baseline=process.argv.includes('--baseline');
mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-product/N02/audio-commits-'+(baseline?'before-':'')));
const bundle=await build({entryPoints:['scripts/engine-product/studio-audio-commits-probe.tsx'],outfile:join(out,'renderer.js'),bundle:true,
  platform:'browser',format:'esm',jsx:'automatic',metafile:true,define:{'process.env.NODE_ENV':'"production"'}});
const own=['scripts/engine-product/check-studio-audio-commits.ts','docs/development/contracts/N02-RELIABLE-OUTPUTS.md',
  ...Object.keys(bundle.metafile!.inputs)];
const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes=Object.fromEntries(own.map(p=>[p,hash(p)]));
if(baseline)own.forEach((p,i)=>copyFileSync(p,join(out,'before-'+i)));
writeFileSync(join(out,'index.html'),'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="renderer.js"></script>');
const main=join(out,'main.mjs');
writeFileSync(main,`import {app,BrowserWindow} from 'electron';import {writeFileSync} from 'node:fs';
app.setPath('userData',${JSON.stringify(join(out,'user-data'))});
void(async()=>{await app.whenReady();const w=new BrowserWindow({width:800,height:600,show:false,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});
let result;try{await w.loadFile(${JSON.stringify(join(out,'index.html'))});const probe=await w.webContents.executeJavaScript('window.probe()');result={status:'PASS',probe,versions:process.versions};}
catch(error){result={status:'FAIL',error:String(error.stack??error),versions:process.versions};}
writeFileSync(${JSON.stringify(join(out,'electron.json'))},JSON.stringify(result,null,2));w.destroy();app.exit(result.status==='PASS'?0:1);})();`);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron as unknown as string,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
const timer=setTimeout(()=>child.kill(),30000);
const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));
assert(existsSync(join(out,'electron.json')),out+': missing renderer result');
const receipt=JSON.parse(readFileSync(join(out,'electron.json'),'utf8'));
const changed=own.filter(p=>hash(p)!==hashes[p]);assert.deepEqual(changed,[]);
const report={...receipt,baseline,exit,hashes,changed,stdout,stderr,qualification:'NOT_RUN',
  scope:'Real Electron/React ordinary WorkbenchRuntimeEffects/store to audio lease; downstream sound terminal delivery remains separate.'};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({out,status:report.status,probe:report.probe,error:report.error}));
assert(baseline?report.status==='FAIL':report.status==='PASS');assert.equal(exit,baseline?1:0);
