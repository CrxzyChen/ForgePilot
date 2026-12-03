import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { build, buildSync } from 'esbuild';
import { runEngineGate } from './evidence.ts';
import { parseNativePointProjectionCatalog } from '../../studio/resource-validation/native-render-policy.ts';

mkdirSync('artifacts/engine-functional/r15-studio-point-lights', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-studio-point-lights/run-'),
);
const files: string[] = [];
const dependencies = buildSync({
  entryPoints: ['studio/electron/renderer/webgl3d-renderer.ts'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'error',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'studio-point-lights',
  'INTERNAL_PIPELINE_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'detached-finite-point-projection-budgets-and-legacy-values',
      run() {
        const point = {
          id: 'light:point',
          kind: 'point',
          position: [0, 0, 3],
          radius: 6,
          color: [1, 0, 0, 1],
          intensity: 8,
          ambientIntensity: 0,
        };
        const parsed = parseNativePointProjectionCatalog([point]);
        point.position[0] = 12;
        assert.equal(parsed[0]!.position[0], 0);
        for (const bad of [
          { ...point, radius: 1e-40 },
          { ...point, radius: 101 },
          { ...point, position: [1e300, 0, 0] },
          { ...point, color: [1, 1, 1, 0] },
          { ...point, intensity: 17 },
          { ...point, shadow: null },
          { ...point, objectId: 17 },
        ])
          assert.throws(() => parseNativePointProjectionCatalog([bad]));
        assert.throws(() =>
          parseNativePointProjectionCatalog(Array(5).fill(point)),
        );
        assert.throws(() => parseNativePointProjectionCatalog([point, point]));
        assert.throws(() =>
          parseNativePointProjectionCatalog([
            point,
            { id: 'light:a', kind: 'directional' },
            { id: 'light:b', kind: 'directional' },
          ]),
        );
        assert.deepEqual(
          parseNativePointProjectionCatalog([
            { id: 'light:old', kind: 'directional', intensity: 1 },
          ]),
          [],
        );
        return {
          scope: 'Pure internal projection preparation; no source admission',
          negativeCases: 10,
        };
      },
    },
    {
      id: 'actual-electron-ordinary-webgl-pixels-changed-only-light-uploads-and-context-resources',
      async run() {
        const renderer = join(output, 'renderer.ts');
        const rendererPath = resolve(
          'studio/electron/renderer/webgl3d-renderer.ts',
        ).replaceAll('\\', '/');
        writeFileSync(
          renderer,
          `
import {drawWebGl3D,disposeWebGl3D} from ${JSON.stringify(rendererPath)};
const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2',{antialias:true,alpha:false});
if(!gl)throw Error('Actual WebGL2 required');
const pointLocations=new Set();let uploads=0,geometryUploads=0;
const lookup=gl.getUniformLocation.bind(gl),upload=gl.uniform4fv.bind(gl),buffer=gl.bufferData.bind(gl);
gl.getUniformLocation=(program,name)=>{const location=lookup(program,name);if(name.startsWith('uPoint'))pointLocations.add(location);return location;};
gl.uniform4fv=(location,...args)=>{if(pointLocations.has(location))uploads++;return upload(location,...args);};
gl.bufferData=(...args)=>{geometryUploads++;return buffer(...args);};
const snapshot={payload:{cameras:[{id:'render:camera',objectId:'object:camera',space:'3d',primary:true,transform3d:{position:[0,0,5],rotation:[0,0,0,1],scale:[1,1,1]},near:.1,far:100,verticalFovRadians:1,clearColor:[0,0,0,1]}],
 drawables:[{id:'render:cube',objectId:'object:cube',space:'3d',primitive:'mesh3d',visible:true,tint:[1,1,1,1],roughness:.7,transform3d:{position:[0,0,0],rotation:[0,0,0,1],scale:[2,2,2]}}],
 lights:[{id:'light:key',kind:'directional',direction:[0,0,-1],intensity:0,ambientIntensity:0,color:[1,1,1,1]},
 {id:'light:point',kind:'point',position:[0,0,3],radius:6,intensity:8,ambientIntensity:0,color:[1,0,0,1]}],resources:[]}};
const draw=()=>drawWebGl3D({canvas,snapshot,width:128,height:128,pixelRatio:1});
const pixel=()=>{const rgba=new Uint8Array(4);gl.readPixels(64,63,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);return [...rgba];};
window.probe=async name=>{
 if(name==='green')snapshot.payload.lights[1].color=[0,1,0,1];
 if(name==='fourth'){const p={...snapshot.payload.lights[1],color:[0,0,1,1]};snapshot.payload.lights=[snapshot.payload.lights[0],...Array.from({length:4},(_,i)=>({...p,id:'light:slot-'+i,intensity:i===3?8:0}))];}
 if(name==='outside')snapshot.payload.lights[4].position=[0,0,20];
 if(name==='removed')snapshot.payload.lights=[snapshot.payload.lights[0]];
 if(name==='recreated'){disposeWebGl3D(canvas);snapshot.payload.lights=[snapshot.payload.lights[0],{id:'light:point',kind:'point',position:[0,0,3],radius:6,intensity:8,ambientIntensity:0,color:[1,0,0,1]}];}
 const before={uploads,geometryUploads};draw();const center=pixel(),after={uploads,geometryUploads};draw();const repeated={uploads,geometryUploads};
 if(repeated.uploads!==after.uploads||repeated.geometryUploads!==after.geometryUploads)throw Error('Unchanged draw uploaded light/static geometry');
 const expected=name==='green'?1:name==='fourth'?2:0;
 if(name==='outside'||name==='removed'){if(center.slice(0,3).some(c=>c>7))throw Error('Expected darkness '+center);}
 else {if(center[expected]<80||center.slice(0,3).some((c,i)=>i!==expected&&c>7))throw Error('Missing point colour '+center);}
 if(name!=='recreated'&&name!=='red'&&after.geometryUploads!==before.geometryUploads)throw Error('Light changed static geometry');
 await new Promise(requestAnimationFrame);draw();
 const ext=gl.getExtension('WEBGL_debug_renderer_info');return {name,center,before,after,repeated,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
};
window.release=()=>{disposeWebGl3D(canvas);return gl.getError();};
`,
        );
        const bundled = await build({
          entryPoints: [renderer],
          outfile: join(output, 'renderer.js'),
          bundle: true,
          platform: 'browser',
          format: 'esm',
          metafile: true,
          logLevel: 'error',
        });
        writeFileSync(
          join(output, 'index.html'),
          '<style>html,body{margin:0;background:black}canvas{width:128px;height:128px}</style><canvas></canvas><script type="module" src="renderer.js"></script>',
        );
        const main = join(output, 'main.cjs');
        writeFileSync(
          main,
          `
const {app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:128,height:128,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(join(output, 'index.html'))});w.showInactive();const samples=[];
for(const name of ['red','green','fourth','outside','removed','recreated']){const sample=await w.webContents.executeJavaScript('window.probe('+JSON.stringify(name)+')');const image=await w.webContents.capturePage();fs.writeFileSync(${JSON.stringify(output)}+'/'+name+'.png',image.toPNG());samples.push(sample);}
const error=await w.webContents.executeJavaScript('window.release()');if(error!==0)throw Error('WebGL error '+error);
fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify({status:'PASS',samples,scope:'ACTUAL_ELECTRON_PRIVATE_ORDINARY_WEBGL_PIPELINE_ONLY',sourceAdmission:'NOT_EXERCISED_BY_PRIVATE_PROJECTION_GATE',physicalInput:'NOT_RUN',complete600FrameQualification:'NOT_RUN'}));w.close();app.exit(0);
}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'failure.json'))},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1);}});
`,
        );
        files.push(
          renderer,
          main,
          join(output, 'renderer.js'),
          join(output, 'index.html'),
        );
        const run = spawnSync(electron as unknown as string, [main], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 60000,
          maxBuffer: 4 * 1024 ** 2,
        });
        writeFileSync(
          join(output, 'command.json'),
          JSON.stringify({
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          }),
        );
        files.push(join(output, 'command.json'));
        assert.equal(run.status, 0, run.stdout + run.stderr);
        const report = JSON.parse(
          readFileSync(join(output, 'result.json'), 'utf8'),
        );
        assert.equal(report.status, 'PASS');
        assert.equal(report.samples.length, 6);
        files.push(
          join(output, 'result.json'),
          ...report.samples.map((s: { name: string }) =>
            join(output, s.name + '.png'),
          ),
        );
        return {
          report: join(output, 'result.json'),
          samples: report.samples,
          sourceInputs: Object.keys(bundled.metafile!.inputs),
          scope: report.scope,
        };
      },
    },
  ],
  [
    ...Object.keys(dependencies.metafile!.inputs),
    'scripts/engine/check-r15-studio-point-lights.ts',
    'studio/resource-validation/native-render-policy.ts',
    'studio/electron/renderer/webgl3d-renderer.ts',
    'studio/model/material-pbr.ts',
    'studio/model/material-toon.ts',
    'studio/model/material-shadow.ts',
    'studio/electron/renderer/linear-composite-target.ts',
    'docs/design/R15-LIGHTING-PIPELINE-CONTRACT.json',
    'package-lock.json',
  ],
  () => files,
);
