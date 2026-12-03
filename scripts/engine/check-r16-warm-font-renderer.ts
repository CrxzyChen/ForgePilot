import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate, readJson } from './evidence.ts';
import type { NativeUiPresentationResourcesV2 } from '../../studio/electron/renderer/native-ui-resources-v2.ts';

type ResourceWork = NativeUiPresentationResourcesV2['work'];
type Observation = {
  owners: Array<{ live: ResourceWork; closed: ResourceWork; ink: number; digest: string }>;
  reads: Array<{ id: string; token: string; bytes: number }>;
  verifications: Array<{ id: string; token: string }>;
  negatives: Array<{ id: string; error: string; work: ResourceWork }>;
  cancellation: { error: string; work: ResourceWork };
  rejected: { error: string; work: ResourceWork };
  concurrent: { both: number; one: number; closed: ResourceWork };
};

const base = 'artifacts/engine-functional/r16-warm-font-renderer';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const font = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
copyFileSync(font, join(out, 'font.ttf'));
const path = (p: string) => JSON.stringify(resolve(p));
const bundled = await build({ bundle: true, platform: 'browser', metafile: true,
  outfile: join(out, 'renderer.js'), logLevel: 'silent', stdin: { resolveDir: process.cwd(), contents: `
import {NativeUiPresentationResourcesV2} from ${path('studio/electron/renderer/native-ui-resources-v2.ts')};
import {NATIVE_UI_FONT_V2 as font} from ${path('studio/contracts/native-ui-resources-v2.ts')};
window.run = async () => {
 const bytes = new Uint8Array(await (await fetch('font.ttf')).arrayBuffer());
 const reads=[],verifications=[],owners=[];
 for(let i=0;i<3;i++){
  const summary={version:'native-ui-view/2',token:'ui:warm-'+i,source:{source:'ui/test.json',sha256:'0'.repeat(64),bytes:1},nodes:[],font,images:[],observeWork:true};
  const read=async id=>{reads.push({id,token:summary.token,bytes:bytes.byteLength});return {token:summary.token,kind:'font',metadata:font,mime:'font/ttf',bytes:bytes.slice()};};
  const verify=async id=>{verifications.push({id,token:summary.token});return {version:'native-ui-font-verification/1',token:summary.token,kind:'font',metadata:font,mime:'font/ttf'};};
  // Reflect permits the failure baseline before the fourth port is implemented.
  const resource=Reflect.construct(NativeUiPresentationResourcesV2,[summary,read,'transferred',verify]);
  await resource.load();
  const canvas=new OffscreenCanvas(160,40),ctx=canvas.getContext('2d');
  ctx.font='20px "'+resource.family+'"';ctx.fillText('中国Game\\ufffd',0,25);
  const pixels=ctx.getImageData(0,0,160,40).data;
  const ink=pixels.filter((v,i)=>i%4===3&&v>0).length;
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).map(v=>v.toString(16).padStart(2,'0')).join('');
  const live=resource.work;resource.dispose();owners.push({live,closed:resource.work,ink,digest});
 }
 const negatives=[];
 const summary={version:'native-ui-view/2',token:'ui:negative',source:{source:'ui/test.json',sha256:'0'.repeat(64),bytes:1},nodes:[],font,images:[],observeWork:true};
 const proof=()=>({version:'native-ui-font-verification/1',token:summary.token,kind:'font',metadata:{...font},mime:'font/ttf'});
 const noRead=async()=>{throw Error('UNEXPECTED_WARM_FULL_READ');};
 const bad=[['null',()=>null],['version',p=>({...p,version:'bad'})],['token',p=>({...p,token:'stale'})],['kind',p=>({...p,kind:'image'})],['mime',p=>({...p,mime:'bad'})],['payload',p=>({...p,bytes:new Uint8Array()})],
 ...['id','sha256','bytes','weight'].map(key=>[key,p=>({...p,metadata:{...p.metadata,[key]:null}})]),['extra-metadata',p=>({...p,metadata:{...p.metadata,extra:true}})]];
 for(const [id,mutate] of bad){
  const resource=Reflect.construct(NativeUiPresentationResourcesV2,[summary,noRead,'transferred',async()=>mutate(proof())]);
  let error;try{await resource.load();}catch(e){error=e.message;}finally{resource.dispose();}
  negatives.push({id,error,work:resource.work});
 }
 let complete;const verification=new Promise(resolve=>{complete=resolve;});
 const canceled=Reflect.construct(NativeUiPresentationResourcesV2,[summary,noRead,'transferred',async()=>verification]);
 const loading=canceled.load().then(()=>null,e=>e.message);canceled.dispose();complete(proof());
 const cancellation={error:await loading,work:canceled.work};
 const rejected=Reflect.construct(NativeUiPresentationResourcesV2,[summary,noRead,'transferred',async()=>{throw Error('NATIVE_UI_RESOURCE_CHANGED');}]);
 let rejectedError;try{await rejected.load();}catch(e){rejectedError=e.message;}finally{rejected.dispose();}
 const left=Reflect.construct(NativeUiPresentationResourcesV2,[summary,noRead,'transferred',async()=>proof()]);
 const right=Reflect.construct(NativeUiPresentationResourcesV2,[summary,noRead,'transferred',async()=>proof()]);
 await Promise.all([left.load(),right.load()]);const both=left.work.sharedFont.registeredOwners;
 left.dispose();const one=right.work.sharedFont.registeredOwners;right.dispose();const closed=right.work;
 return {reads,verifications,owners,negatives,cancellation,rejected:{error:rejectedError,work:rejected.work},concurrent:{both,one,closed},scope:'Real Electron production resource component;verification callback is a fixture,not host/IPC or RSS proof'};
};` } });
const html = join(out, 'index.html');
writeFileSync(html, '<!doctype html><script src="renderer.js"></script>');
const output = join(out, 'observed.json');
const main = join(out, 'main.cjs');
writeFileSync(main, `const {app,BrowserWindow}=require('electron');const {writeFileSync}=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{try{const win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,sandbox:true}});await win.loadFile(${JSON.stringify(html)});const observed=await win.webContents.executeJavaScript('window.run()');writeFileSync(${JSON.stringify(output)},JSON.stringify({versions:process.versions,...observed},null,2));app.exit(0);}catch(e){writeFileSync(${JSON.stringify(output)},JSON.stringify({error:e.stack}));app.exit(1);}});`);
const electron = createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16', 'r16-warm-font-verification/1', 'warm-font-renderer', 'PRODUCTION_COMPONENT_WARM_FONT_TRANSFER_NOT_HOST_OR_RSS_QUALIFICATION', [{
  id: 'three-owners-one-cold-font-transfer-and-two-current-verifications',
  async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => child.kill(), 60000);
    let code;
    try { code = await new Promise<number | null>((done, reject) => { child.once('exit', done); child.once('error', reject); }); }
    finally { clearTimeout(timer); }
    writeFileSync(join(out, 'command.json'), JSON.stringify({ command: [electron, main], code, stdout, stderr }, null, 2));
    const actual = readJson<Observation>(output);
    assert.equal(code, 0, JSON.stringify(actual));
    assert.equal(actual.owners.length, 3);
    for (const owner of actual.owners) {
      assert.equal(owner.live.sharedFont.realizations, 1);
      assert.equal(owner.live.sharedFont.registeredOwners, 1);
      assert.equal(owner.closed.sharedFont.registeredOwners, 0);
      assert.equal(owner.closed.fontRegistered, false);
      assert(owner.ink > 0);
      assert.equal(owner.digest, actual.owners[0].digest);
    }
    assert.equal(actual.reads.length, 1, 'WARM_OWNER_REQUESTED_FULL_FONT_AGAIN');
    assert.equal(actual.verifications.length, 2);
    assert.deepEqual(actual.verifications.map((r: {token: string}) => r.token), ['ui:warm-1', 'ui:warm-2']);
    return { receipt: output, ...actual };
  },
}, {
  id: 'warm-proof-validation-cancellation-and-concurrent-lease-retirement',
  run() {
    const actual = readJson<Observation>(output);
    assert.equal(actual.negatives.length, 11);
    for (const negative of actual.negatives) {
      assert.equal(negative.error, 'NATIVE_UI_FONT_VERIFICATION_INVALID', negative.id);
      assert.equal(negative.work.fontRegistered, false);
      assert.equal(negative.work.sharedFont.registeredOwners, 0);
    }
    assert.equal(actual.cancellation.error, 'NATIVE_UI_VIEW_CLOSED');
    assert.equal(actual.cancellation.work.sharedFont.registeredOwners, 0);
    assert.equal(actual.rejected.error, 'NATIVE_UI_RESOURCE_CHANGED');
    assert.equal(actual.rejected.work.sharedFont.registeredOwners, 0);
    assert.equal(actual.concurrent.both, 2); assert.equal(actual.concurrent.one, 1);
    assert.equal(actual.concurrent.closed.sharedFont.registeredOwners, 0);
    assert.equal(actual.concurrent.closed.sharedFont.realizations, 1);
    return { malformedProofs: 11, cancellation: actual.cancellation, rejection: actual.rejected, concurrent: actual.concurrent };
  },
}], [process.argv[1]!, font, electron, 'package-lock.json', 'docs/testing/R16-WARM-FONT-VERIFICATION.json',
  ...Object.keys(bundled.metafile!.inputs).filter(p => p !== '<stdin>')],
() => [output, main, html, join(out, 'renderer.js'), join(out, 'font.ttf'), join(out, 'command.json')]);
