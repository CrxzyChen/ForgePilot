import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { contrastCentroid } from './fixtures/contrast-centroid.ts';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-layer-viewport-'));
const first = input.frames[0].snapshot.payload.drawables[0];
const args = {
  projectRoot: input.root,
  resourceId: first.asset.id,
  expectedArtifactHash: first.asset.derivedHash,
  requestId: 'layer_viewport',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
};
const model = buildModelResourcePreview({ ...args, kind: 'resource-preview' });
const animations: Record<
  string,
  ReturnType<typeof buildAnimationResourcePreview>
> = {};
for (const frame of input.frames) {
  const binding = frame.snapshot.payload.drawables[0].animation;
  if (!animations[binding.layerStack.path])
    animations[binding.layerStack.path] = buildAnimationResourcePreview({
      ...args,
      kind: 'animation-resource-preview',
      expectedSourceHash: binding.layerStack.sourceHash,
      binding,
    });
}
const modulePath = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(evidence, 'index.html'),
  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; img-src 'self' data:"><canvas></canvas><script type="module" src="renderer.js"></script>`,
);
writeFileSync(
  join(evidence, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${modulePath('studio/electron/renderer/webgl3d-renderer.ts')};
import {animationResourceKey} from ${modulePath('studio/electron/renderer/animation-resource-loader.ts')};
const f=${JSON.stringify({ frames: input.frames, model, animations }, (_, value) => (value instanceof Uint8Array ? [...value] : value))};
for(const animation of Object.values(f.animations))for(const part of animation.parts)part.vertexBytes=new Uint8Array(part.vertexBytes);
const canvas=document.querySelector('canvas'), asset=f.frames[0].snapshot.payload.drawables[0].asset;
const resource={resourceId:asset.id,expectedArtifactHash:asset.derivedHash,key:asset.id+'@'+asset.derivedHash,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}};
function render(snapshot){const animationResources=snapshot.payload.drawables.filter(d=>d.animation).map(d=>{const target={resourceId:d.asset.id,expectedArtifactHash:d.asset.derivedHash,binding:d.animation};return {...target,key:animationResourceKey(target),status:'ready',data:f.animations[d.animation.layerStack.path]};});const regions=drawWebGl3D({canvas,snapshot,width:320,height:240,pixelRatio:1,modelResources:[resource],animationResources});if(regions.length!==snapshot.payload.drawables.filter(d=>d.visible!==false).length)throw Error('Missing layer draw regions');return canvas.toDataURL();}
const frames=[];try{for(const frame of f.frames){const png=render(frame.snapshot);disposeWebGl3D(canvas);if(render(structuredClone(frame.snapshot))!==png)throw Error('Layer rebuild changed pixels');frames.push({index:frame.index,png});}const invalid=structuredClone(f.frames[0].snapshot);invalid.tick++;let rejected=false;try{render(invalid);}catch{rejected=true;}if(!rejected)throw Error('Layer tick mismatch accepted');const badMatrix=structuredClone(f.frames[0].snapshot);badMatrix.payload.drawables[0].worldMatrix=Array(16).fill(0);rejected=false;try{render(badMatrix);}catch{rejected=true;}if(!rejected)throw Error('Singular affine matrix accepted');window.result={status:'PASS',frames};}catch(error){window.result={status:'FAIL',message:String(error),stack:error.stack,frames};}
`,
);
await build({
  entryPoints: [join(evidence, 'renderer.ts')],
  outfile: join(evidence, 'renderer.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  logLevel: 'error',
});
writeFileSync(
  join(evidence, 'main.cjs'),
  `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(evidence, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false});w.webContents.on("console-message",(_,level,message)=>console.error(message));try{await w.loadFile(${JSON.stringify(join(evidence, 'index.html'))});const r=await w.webContents.executeJavaScript('window.result');for(const f of r.frames){fs.writeFileSync(${JSON.stringify(evidence)}+'/layer-'+f.index+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}fs.writeFileSync(${JSON.stringify(join(evidence, 'result.json'))},JSON.stringify(r,null,2));app.exit(r.status==='PASS'?0:1);}catch(e){console.error(e);app.exit(1);}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(evidence, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(evidence, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + ' ' + evidence);
const comparisons = input.frames.map((frame: { index: number }) => {
  const a = readRgbaCapture(join(evidence, `layer-${frame.index}.png`));
  const b = readRgbaCapture(join(input.output, `layer-${frame.index}.png`));
  const foreground = (pixels: Buffer, i: number) =>
    Math.max(...[0, 1, 2].map((c) => Math.abs(pixels[i * 4 + c] - pixels[c]))) >
    18;
  const geometricCentroid = (pixels: Buffer) => {
    let x = 0,
      y = 0,
      n = 0;
    for (let i = 0; i < 320 * 240; i++)
      if (foreground(pixels, i)) {
        x += i % 320;
        y += Math.floor(i / 320);
        n++;
      }
    assert(n > 100);
    return { x: x / n, y: y / n };
  };
  const p = input.assertFollowerVisible
      ? geometricCentroid(a.pixels)
      : contrastCentroid(a.pixels, 320),
    q = input.assertFollowerVisible
      ? geometricCentroid(b.pixels)
      : contrastCentroid(b.pixels, 320);
  const lightA = contrastCentroid(a.pixels, 320),
    lightB = contrastCentroid(b.pixels, 320);
  const luminanceCentroid = Math.hypot(
    lightA.x - lightB.x,
    lightA.y - lightB.y,
  );
  assert(
    luminanceCentroid < 1,
    `Cross-platform luminance centroid ${luminanceCentroid}`,
  );
  const centroid = Math.hypot(p.x - q.x, p.y - q.y);
  assert(centroid < 1, `Cross-platform layer centroid ${centroid}`);
  const mask = (pixels: Buffer) =>
    new Set(
      Array.from({ length: 320 * 240 }, (_, i) => i).filter((i) =>
        input.assertFollowerVisible
          ? foreground(pixels, i)
          : pixels[i * 4 + 1] > pixels[i * 4] + 30 &&
            pixels[i * 4 + 2] > pixels[i * 4] + 30,
      ),
    );
  const left = mask(a.pixels),
    right = mask(b.pixels);
  assert(left.size > 100 && right.size > 100);
  for (const [from, to] of [
    [left, right],
    [right, left],
  ])
    for (const i of from)
      assert(
        [-1, 0, 1].some((dy) =>
          [-1, 0, 1].some((dx) => {
            const x = (i % 320) + dx,
              y = Math.floor(i / 320) + dy;
            return (
              x >= 0 && x < 320 && y >= 0 && y < 240 && to.has(y * 320 + x)
            );
          }),
        ),
        'Layer silhouette differs by more than one pixel',
      );
  let interiorPixels = 0,
    interiorColorError = 0;
  if (input.assertFollowerVisible) {
    // Compare only locally flat interiors: edge rasterization is checked by the
    // silhouette assertion above and must not mask a lighting/color regression.
    for (let y = 1; y < 239; y++)
      for (let x = 1; x < 319; x++) {
        const i = y * 320 + x;
        const flat = (pixels: Buffer) =>
          [-321, -320, -319, -1, 0, 1, 319, 320, 321].every((d) =>
            [0, 1, 2].every(
              (c) => Math.abs(pixels[(i + d) * 4 + c] - pixels[i * 4 + c]) <= 1,
            ),
          );
        if (
          foreground(a.pixels, i) &&
          foreground(b.pixels, i) &&
          flat(a.pixels) &&
          flat(b.pixels)
        ) {
          interiorPixels++;
          for (let c = 0; c < 3; c++)
            interiorColorError = Math.max(
              interiorColorError,
              Math.abs(a.pixels[i * 4 + c] - b.pixels[i * 4 + c]),
            );
        }
      }
    assert(interiorPixels > 100, 'Missing shared flat foreground interiors');
    assert(
      interiorColorError <= 2,
      `Cross-platform interior RGB error ${interiorColorError}`,
    );
  }
  return {
    index: frame.index,
    centroid,
    luminanceCentroid,
    interiorPixels,
    interiorColorError,
  };
});
writeFileSync(
  join(evidence, 'comparison.json'),
  JSON.stringify(comparisons, null, 2),
);
console.log(
  `PASS Electron layer viewport: ${input.frames.length} native comparisons, exact rebuild and wrong-tick rejection: ` +
    evidence,
);
