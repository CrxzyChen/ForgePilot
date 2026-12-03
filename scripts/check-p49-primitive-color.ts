import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

const evidence = mkdtempSync(resolve('artifacts/p49-primitive-color-'));
const modulePath = JSON.stringify(
  resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\', '/'),
);
writeFileSync(
  join(evidence, 'index.html'),
  '<canvas></canvas><script type="module" src="renderer.js"></script>',
);
writeFileSync(
  join(evidence, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${modulePath};
const canvas=document.querySelector('canvas');
const transform3d={position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};
const snapshot={tick:0,payload:{drawables:[{id:'mesh:box',objectId:'object:box',primitive:'mesh3d',space:'3d',visible:true,tint:[0.25,0.5,0.75,1],transform3d}],cameras:[{id:'camera',space:'3d',primary:true,transform3d:{...transform3d,position:[0,0,3]},near:0.1,far:100,verticalFovRadians:Math.PI/3,clearColor:[0,0,0,1]}],lights:[{direction:[0,0,-1],color:[0.8,0.6,1,1],intensity:0,ambientIntensity:0.5}],resources:[]}};
window.ready=(async()=>{const tile=document.createElement('canvas');tile.width=tile.height=2;const context=tile.getContext('2d');context.fillStyle='rgb(128,64,192)';context.fillRect(0,0,2,2);const image=new Image();image.src=tile.toDataURL();await image.decode();const frames=[];for(const textured of [false,true]){const frame=structuredClone(snapshot);if(textured)frame.payload.drawables[0].texture={projectPath:'texture.png'};const render=()=>{drawWebGl3D({canvas,snapshot:frame,width:128,height:128,pixelRatio:1,images:new Map([['texture.png',image]])});return canvas.toDataURL();};const png=render();disposeWebGl3D(canvas);if(png!==render())throw Error('Primitive rebuild changed pixels');frames.push({textured,png});}return frames;})();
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
  `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(evidence, 'user-data'))});app.whenReady().then(async()=>{try{const w=new BrowserWindow({show:false});await w.loadFile(${JSON.stringify(join(evidence, 'index.html'))});const frames=await w.webContents.executeJavaScript('window.ready');for(const f of frames)fs.writeFileSync(${JSON.stringify(evidence)}+'/'+(f.textured?'texture':'solid')+'.png',Buffer.from(f.png.split(',')[1],'base64'));app.exit(0);}catch(e){console.error(e);app.exit(1);}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(evidence, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(evidence, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
const decode = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const encode = (value: number) =>
  255 *
  (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const results = [false, true].map((textured) => {
  const { pixels } = readRgbaCapture(
    join(evidence, textured ? 'texture.png' : 'solid.png'),
  );
  const expected = [0.25, 0.5, 0.75].map((tint, c) =>
    encode(
      tint *
        [0.8, 0.6, 1][c] *
        0.5 *
        (textured ? decode([128, 64, 192][c] / 255) : 1),
    ),
  );
  let maxError = 0;
  for (let y = 58; y < 70; y++)
    for (let x = 58; x < 70; x++)
      for (let c = 0; c < 3; c++)
        maxError = Math.max(
          maxError,
          Math.abs(pixels[(y * 128 + x) * 4 + c] - expected[c]),
        );
  assert(
    maxError <= 2,
    `Primitive ${textured ? 'texture' : 'solid'} color error ${maxError}`,
  );
  return { textured, expected, maxError };
});
writeFileSync(join(evidence, 'result.json'), JSON.stringify(results, null, 2));
console.log(
  'PASS primitive analytic linear-light/sRGB color, texture decode and exact rebuild: ' +
    evidence,
);
