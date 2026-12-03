import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';
import {validateViewportGeometry} from './r18-viewport-geometry.mjs';

const [gatePath,rawPath,preparedPath]=process.argv.slice(2).map(p=>resolve(p));
assert(gatePath&&rawPath&&preparedPath,'Require gate, observations and prepared build');
const gate=readJson(gatePath),raw=readJson(rawPath),prepared=readJson(preparedPath),delivery=readJson(prepared.delivery);
const bindings={};
function bind(p,h=hashFile(p)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
for(const p of[process.argv[1],'scripts/engine/r18-viewport-geometry.mjs',gatePath,rawPath,preparedPath,prepared.delivery])bind(p);
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,3);
assert.deepEqual(gate.cases.map(c=>c.id),['actual-720p/2d','actual-720p/3d','actual-720p/mixed']);
assert(gate.cases.every(c=>c.status==='PASS'));assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
for(const[p,h]of Object.entries(gate.hashes))bind(p,h);
for(const[p,h]of Object.entries(gate.artifactHashes))bind(p,h);
for(const[p,h]of Object.entries({...delivery.sources,...delivery.copied,...delivery.hashes}))bind(p,h);
const original=readJson(prepared.original),adaptation=delivery.mainAdaptation;
bind(prepared.original);const originalMain=join(original.applicationRoot,'dist/electron/r18-phases-prepared-Wp8pyx/main.js');
bind(originalMain,adaptation.beforeSha256);bind(adaptation.path,adaptation.afterSha256);
const originalCode=readFileSync(originalMain,'utf8'),needle=JSON.stringify(adaptation.oldEntry);
assert.equal(originalCode.split(needle).length,2);
assert.equal(readFileSync(adaptation.path,'utf8'),originalCode.replace(needle,JSON.stringify(delivery.rendererEntry)));
assert.deepEqual(raw.rows.map(r=>r.preset),['2d','3d','mixed']);
for(const row of raw.rows){
 assert.equal(row.status,'PASS');validateViewportGeometry(row.geometry);validateViewportGeometry(row.finalGeometry);
 assert.equal(row.rendererUrl,pathToFileURL(delivery.rendererEntry).href);
 assert.equal(row.geometry.tick,1);assert.equal(row.finalGeometry.tick,9);
 assert.equal(row.after.sessionId,row.initial.sessionId);assert.equal(row.after.generation,row.initial.generation);
 assert(row.layoutRestoredWithoutRemount&&row.sourcePreserved&&!row.forcedCleanup&&!row.logOverflow);
 assert.equal(row.stopped.status,'stopped');assert.deepEqual(row.exit,{code:0,signal:null});assert.deepEqual(row.retirement.alive,[]);
 assert.equal(row.nativeImage.sha256,delivery.nativeRuntime.sha256);bind(row.nativeImage.path,row.nativeImage.sha256);
 const b=row.window.bounds,a=row.window.display.workArea;
 assert.equal(row.window.display.scaleFactor,1);assert.equal(row.window.zoomFactor,1);
 assert(b.x>=a.x&&b.y>=a.y&&b.x+b.width<=a.x+a.width&&b.y+b.height<=a.y+a.height);
 bind(row.screenshot.path,row.screenshot.sha256);const png=readFileSync(row.screenshot.path);
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1280,720]);
}
const ui=raw.rows[0].uiLayoutChecks;assert.equal(ui.length,2);
for(const[row,zoom]of ui.map((r,i)=>[r,i===0?1:1.5])){
 assert.equal(row.review.zoom,zoom);assert.equal(row.native.zoomFactor,zoom);
 assert.equal(row.layout.width,960);assert.equal(row.layout.height,720);assert(row.layout.scrollWidth<=960);
 assert(row.layout.focused&&row.layout.canvasPreserved&&row.layout.detailsPreserved);
 assert.equal(row.layout.fontSize,'10px');assert.notEqual(row.layout.outlineStyle,'none');
 const r=row.layout.rect;assert(r.x>=0&&r.y>=0&&r.right<=960&&r.bottom<=720);bind(row.screenshot.path,row.screenshot.sha256);
}
const controls=[];
function reject(name,mutate){const row=structuredClone(raw.rows[0].finalGeometry);mutate(row);assert.throws(()=>validateViewportGeometry(row),undefined,name);controls.push({name,status:'REJECTED'});}
for(const[name,mutate]of[
 ['historical623x260',r=>{r.width=623;r.height=260;}],
 ['wrong-backing-width',r=>r.width=1279],['wrong-backing-height',r=>r.height=721],
 ['undersized-drawing-buffer',r=>r.drawingBuffer.width=1279],['oversized-drawing-buffer',r=>r.drawingBuffer.height=721],
 ['lost-context',r=>r.drawingBuffer.lost=true],['wrong-dpr',r=>r.dpr=1.5],
 ['wrong-css-size',r=>r.rect.width=1279],['clipped-client',r=>r.client.width=r.rect.right-1],
 ['hidden',r=>r.visible=false],['covered',r=>r.pointsVisible=false],['missing-tick',r=>r.tick=0],
 ['resource-error',r=>r.resourceError='not ready'],
])reject(name,mutate);

// Previous functional execution remains immutable. Explicitly account for the
// only two changed bindings; this is a UI applicability review, not a rerun.
const previousPath=resolve('artifacts/engine-functional/r17-current-authoring-closeout/round-verified-28z8kwqd/record.json'),previous=readJson(previousPath);
bind(previousPath);assert.equal(previous.status,'PASS');assert.equal(previous.summary.passed,20);
const changes=new Map(prepared.changes.map(r=>[resolve(r.path),r])),changed=[];
for(const[p,h]of Object.entries(previous.bindings)){
 if(hashFile(p)===h){bind(p,h);continue;}
 const change=changes.get(resolve(p));assert(change,'Unreviewed functional input drift: '+p);
 assert.equal(change.sha256,h);bind(change.before,h);bind(p,change.afterSha256);changed.push(resolve(p));
}
assert.deepEqual(changed.sort(),[resolve('studio/electron/renderer/Workbench.tsx'),resolve('studio/electron/renderer/styles.css')].sort());
const base=resolve('artifacts/engine-functional/r18-actual-viewport');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'verified-'));
const record={identity:'r18-actual-viewport-review/1',status:'PASS_GEOMETRY_AND_UI_SCOPE',
 originalCases:['P90-02-C4','P91-02-C1','P92-01-C4'],gate:{path:gatePath,sha256:hashFile(gatePath)},raw:{path:rawPath,sha256:hashFile(rawPath)},
 prepared:{path:preparedPath,sha256:hashFile(preparedPath)},summary:{actual720pPresets:3,orderedTicksPerPreset:9,uiLayoutChecks:2,negativeControls:controls.length},controls,
 sourceApplicability:{previousWholeFunctional:{path:previousPath,sha256:hashFile(previousPath)},changed,unchangedBindings:Object.keys(previous.bindings).length-changed.length,
  review:'Only local preview expansion state, button/icons, a hidden diagnostics container and runtime header/layout styles changed. Canvas/component and diagnostic identities remain mounted; normal layout restores the same runtime session/generation/tick on all3presets. All other prior bindings are unchanged. No compiler, command, approval, authorization, rollback, runtime or Player source change; retain their original execution epoch. This targeted UI evidence supplements the prior functional execution, not a fresh139-case run.'},
 visualReview:'Both captured960CSS-pixel layouts at1x/1.5x and the mixed1280x720 viewport were visually inspected: compact readable header, visible focused restore control, no header collapse or horizontal overflow.',
 failures:[],skips:[],bindings,qualification:'NOT_RUN',formalAdmission:false,
 limits:['Geometry and UI operation only; no complete-frame, physical-input, memory, observer-neutrality or native192DPI qualification.','Private main retains phase observers. UI150% zoom is a layout review, not nativeDPI evidence.','No original criterion or formal task is promoted by this record.']};
writeFileSync(join(out,'record.json'),JSON.stringify(record,null,2));console.log(JSON.stringify({record:join(out,'record.json'),summary:record.summary}));
