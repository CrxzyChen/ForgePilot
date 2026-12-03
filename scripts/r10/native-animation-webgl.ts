import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildModelResourcePreview } from '../../studio/model/model-resource-preview.ts';
import { startAnimationResourcePreview } from '../../studio/model/model-import-preview-executor.ts';
import { verifyModelQueryReceipt } from '../../studio/model/model-query-receipt.ts';

const out = resolve(process.argv[2]!);
mkdirSync(out, { recursive: true });
const reference = resolve(
  'artifacts/r10-native-animation-projection-v1/run-bvpv1z9z',
);
const fixture = JSON.parse(
  readFileSync(join(reference, 'inputs/fixture.json'), 'utf8'),
);
const cases = [];
for (const sourceCase of fixture.cases) {
  const root = join(reference, `inputs/materials-${sourceCase.materials}`);
  const resources = [];
  const unique = [
    ...new Map<string, any>(
      sourceCase.frames[0].snapshot.payload.drawables.map((d: any) => [
        d.asset.id,
        d,
      ]),
    ).values(),
  ];
  for (const draw of unique) {
    const input = {
      requestId: 'native_webgl',
      projectRoot: root,
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      resourceId: draw.asset.id,
      expectedArtifactHash: draw.asset.derivedHash ?? draw.asset.sourceHash,
    };
    const model = buildModelResourcePreview({
      ...input,
      kind: 'resource-preview',
    });
    const animation = await startAnimationResourcePreview({
      ...input,
      kind: 'animation-resource-preview',
      expectedSourceHash: draw.animation.sourceHash,
      binding: draw.animation,
    }).result;
    await verifyModelQueryReceipt(root, animation.guards);
    resources.push({
      asset: draw.asset,
      binding: draw.animation,
      model: {
        ...model,
        preview: {
          ...model.preview,
          images: model.preview.images.map((i) => ({
            ...i,
            bytes: [...i.bytes],
          })),
        },
      },
      animation: {
        ...animation,
        parts: animation.parts.map((p) => ({
          ...p,
          vertexBytes: [...p.vertexBytes],
        })),
      },
    });
  }
  cases.push({
    materials: sourceCase.materials,
    frames: sourceCase.frames,
    resources,
  });
}
const modulePath = (p: string) =>
  JSON.stringify(resolve(p).replaceAll('\\', '/'));
writeFileSync(
  join(out, 'index.html'),
  '<canvas></canvas><script type="module" src="./renderer.js"></script>',
);
writeFileSync(
  join(out, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${modulePath('studio/electron/renderer/webgl3d-renderer.ts')};
import {animationResourceKey} from ${modulePath('studio/electron/renderer/animation-resource-loader.ts')};
import {loadImportedModelTextures} from ${modulePath('studio/electron/renderer/model-import-texture-loader.ts')};
const cases=${JSON.stringify(cases)},canvas=document.querySelector('canvas'),frames=[];
const check=(v,m)=>{if(!v)throw Error(m);};
try {
for(const c of cases) {
  const models=[],animations=[],pixelsByTick=new Map();
  for(const r of c.resources) {
    r.model.preview.images.forEach(i=>i.bytes=new Uint8Array(i.bytes));
    r.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
    const hash=r.asset.derivedHash??r.asset.sourceHash;
    const textures=await loadImportedModelTextures({images:r.model.preview.images,textures:r.model.preview.draw.textures},new AbortController().signal);
    models.push({resourceId:r.asset.id,expectedArtifactHash:hash,key:r.asset.id+'@'+hash,status:'ready',data:r.model,textures});
    const a={resourceId:r.asset.id,expectedArtifactHash:hash,binding:r.binding,status:'ready',data:r.animation};a.key=animationResourceKey(a);animations.push(a);
  }
  for(const f of c.frames) {
    let stats;
    const regions=drawWebGl3D({canvas,snapshot:f.snapshot,width:320,height:240,pixelRatio:1,modelResources:models,animationResources:animations,animationBatch:{onStats:s=>stats=s}});
    const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(320*240*4);gl.readPixels(0,0,320,240,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    check(gl.getError()===gl.NO_ERROR,'WebGL error');
    check(stats && stats.sampled<=2,'Pose sampling scales with material parts: '+JSON.stringify(stats));
    const sides=[0,0];for(let i=0;i<pixels.length;i+=4)if(pixels[i+1]>pixels[i]+10&&pixels[i+2]>pixels[i]+10)sides[(i/4)%320<160?0:1]++;
    check(sides.every(n=>n>50),'Missing actor pixels '+JSON.stringify(sides));
    pixelsByTick.set(f.tick,pixels);
    frames.push({materials:c.materials,tick:f.tick,sides,stats,regions:regions.length,png:canvas.toDataURL()});
  }
  check(pixelsByTick.get(0).some((v,i)=>v!==pixelsByTick.get(20)[i]),'Animation did not move');
  const a=pixelsByTick.get(3),b=pixelsByTick.get(4);for(let y=0;y<240;y++)for(let x=0;x<160;x++)for(let k=0;k<4;k++)check(a[(y*320+x)*4+k]===b[(y*320+x)*4+k],'Paused actor changed');
  disposeWebGl3D(canvas);for(const r of models)r.textures.close();
}
const gl=canvas.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
window.result={status:'PASS',frames,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
}catch(error){window.result={status:'FAIL',frames,error:String(error),stack:error.stack};}
`,
);
await build({
  entryPoints: [join(out, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(out, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,sandbox:true}});try{
await w.loadFile(${JSON.stringify(join(out, 'index.html'))});let r;for(let i=0;i<600;i++){r=await w.webContents.executeJavaScript('window.result');if(r)break;await new Promise(resolve=>setTimeout(resolve,50));}
if(!r)throw Error('Renderer timeout');for(const f of r.frames){fs.writeFileSync(${JSON.stringify(out)}+'/m'+f.materials+'-t'+f.tick+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}
fs.writeFileSync(${JSON.stringify(join(out, 'webgl.json'))},JSON.stringify(r,null,2));w.destroy();app.exit(r.status==='PASS'?0:1);
}catch(e){console.error(e);w.destroy();app.exit(1);}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(out, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(
  join(out, 'electron.log'),
  (result.stdout ?? '') + (result.stderr ?? ''),
);
assert.equal(result.status, 0, readFileSync(join(out, 'webgl.json'), 'utf8'));
console.log(
  'PASS production WebGL native animation, pause and shared pose counts',
);
