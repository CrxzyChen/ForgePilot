import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { build } from 'esbuild';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

const source = resolve(process.argv[2]!);
const snapshot = JSON.parse(
  readFileSync(join(source, 'snapshot.json'), 'utf8'),
);
assert(
  snapshot.payload.drawables.some((d: { space: string }) => d.space === '2d'),
);
assert(
  snapshot.payload.drawables.some((d: { space: string }) => d.space === '3d'),
);
const player = readRgbaCapture(join(source, 'player.png'));
const { width, height } = player;
const base = resolve('artifacts/r10-native-mixed-viewport-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const save = (name: string, value: unknown) =>
  writeFileSync(join(output, name), JSON.stringify(value, null, 2));
const renderer = join(output, 'renderer.tsx');
writeFileSync(
  join(output, 'index.html'),
  `<style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}.engine-viewport{position:relative;width:100%;height:100%}.engine-viewport-surface{position:absolute;inset:0;width:100%;height:100%;display:block}.engine-viewport-overlay{background:transparent}</style><div id="root"></div><script type="module" src="renderer.js"></script>`,
);
writeFileSync(
  renderer,
  `
import {createRoot} from 'react-dom/client';
import {EngineViewport} from ${JSON.stringify(resolve('studio/electron/renderer/EngineViewport.tsx').replaceAll('\\', '/'))};
// No resource files in this fixture. Supply only the shell subscription;
// unexpected resource I/O rejects instead of fabricating assets.
window.aiGameStudio={workspace:new Proxy({onExternalChange:()=>()=>{}},{get(target,key){if(key in target)return target[key];return ()=>{throw Error('Unexpected resource API: '+String(key))};}})};
window.probeErrors=[];window.addEventListener('error',e=>window.probeErrors.push(e.message));
createRoot(document.querySelector('#root')).render(<EngineViewport snapshot={${JSON.stringify(snapshot)}} mode="game"/>);
window.ready=(async()=>{
 for(let i=0;i<300;i++){
  await new Promise(r=>setTimeout(r,20));
  const canvas=document.querySelector('.engine-viewport-overlay');
  if(!canvas||canvas.width!==${width}||canvas.height!==${height})continue;
  const p=canvas.getContext('2d').getImageData(${Math.floor(width / 2)},${Math.floor(height / 2)},1,1).data;
  if(p[0]>240&&p[1]<16&&p[2]>240&&p[3]>240)return {status:'PASS',center:Array.from(p),width:canvas.width,height:canvas.height};
 }
 return {status:'FAIL',errors:window.probeErrors,message:document.body.innerText,visibility:document.visibilityState,dpr:devicePixelRatio,html:document.querySelector('#root').innerHTML,canvases:Array.from(document.querySelectorAll('canvas')).map(c=>({width:c.width,height:c.height,rect:c.getBoundingClientRect().toJSON()}))};
})();
`,
);
const built = await build({
  entryPoints: [renderer],
  outfile: join(output, 'renderer.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  jsx: 'automatic',
  metafile: true,
  logLevel: 'error',
});
const files = [
  ...Object.keys(built.metafile!.inputs),
  renderer,
  join(output, 'index.html'),
  join(source, 'snapshot.json'),
  join(source, 'player.png'),
  'scripts/check-r10-native-mixed-viewport.ts',
  'docs/testing/R10-NATIVE-MIXED-PROJECT-v1.json',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(files.map((p) => [p, hash(p)]));
writeFileSync(
  join(output, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{try{
const w=new BrowserWindow({show:false,width:${width},height:${height},useContentSize:true,webPreferences:{backgroundThrottling:false}});
await w.loadFile(${JSON.stringify(join(output, 'index.html'))});
const result=await w.webContents.executeJavaScript('window.ready');
fs.writeFileSync(${JSON.stringify(join(output, 'studio.png'))},(await w.webContents.capturePage()).toPNG());
fs.writeFileSync(${JSON.stringify(join(output, 'renderer-result.json'))},JSON.stringify(result));app.exit(result.status==='PASS'?0:1);
}catch(e){console.error(e);app.exit(1);}});
`,
);
let status = 'FAIL',
  failure: string | null = null;
let geometry: unknown;
try {
  const run = spawnSync(
    electron as unknown as string,
    [join(output, 'main.cjs')],
    { encoding: 'utf8', windowsHide: true, timeout: 45000 },
  );
  writeFileSync(
    join(output, 'electron.log'),
    `${run.stdout ?? ''}${run.stderr ?? ''}`,
  );
  assert.equal(run.status, 0, String(run.error ?? run.stdout + run.stderr));
  const studio = readRgbaCapture(join(output, 'studio.png'));
  assert.equal(studio.width, width);
  assert.equal(studio.height, height);
  const mask = (pixels: Buffer, i: number) =>
    [0, 1, 2].reduce(
      (sum, c) => sum + Math.abs(pixels[i * 4 + c]! - pixels[c]!),
      0,
    ) > 24;
  const magenta = (pixels: Buffer, i: number) =>
    pixels[i * 4]! > 240 && pixels[i * 4 + 1]! < 16 && pixels[i * 4 + 2]! > 240;
  let intersection = 0,
    union = 0,
    overlayIntersection = 0,
    overlayUnion = 0;
  for (let i = 0; i < width * height; i++) {
    const a = mask(studio.pixels, i),
      b = mask(player.pixels, i);
    if (a && b) intersection++;
    if (a || b) union++;
    const c = magenta(studio.pixels, i),
      d = magenta(player.pixels, i);
    if (c && d) overlayIntersection++;
    if (c || d) overlayUnion++;
  }
  geometry = {
    intersection,
    union,
    iou: intersection / union,
    overlayIntersection,
    overlayUnion,
    overlayIou: overlayIntersection / overlayUnion,
    threshold: 0.98,
  };
  assert(union > 400 && overlayUnion > 400);
  assert(intersection / union >= 0.98);
  assert(overlayIntersection / overlayUnion >= 0.98);
  for (const file of files) assert.equal(hash(file), hashes[file]);
  status = 'PASS';
} catch (error) {
  failure = String(error);
  process.exitCode = 1;
}
save('result.json', {
  status,
  qualification: 'NOT_RUN',
  source,
  geometry,
  hashes,
  hashesVerified: status === 'PASS',
  error: failure,
  scope:
    'Isolated real EngineViewport component in Electron compared with independent Player GPU capture; not a complete Workbench/input journey',
});
console.log(status, 'mixed real viewport', output, failure ?? '');
