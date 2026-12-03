/** Drive the real component unmount while its first future GPU candidate is pending. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-pose-dependency-functional.mjs');let code=readFileSync(source,'utf8');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push([a,b]);};
const changes=[
 ["const ready=async(w=1280,h=720,oldBuffers)=>{for(let i=0;i<1200;i++){await next();", "const ready=async(w=1280,h=720,oldBuffers)=>{for(let i=0;i<1200;i++){await next();if(poseStopped){await next();await next();return{stopped:true,owned:owned.size};}"],
 ['window.drawNext=async()=>{current=JSON.parse',`let poseStopped=false,poseStarted=0,poseCancelled=0;const originalPoseEvent=globalThis.__poseFunctionalEvent;
globalThis.__poseFunctionalEvent=(event,token)=>{originalPoseEvent(event,token);if(event==='cancel')poseCancelled++;if(event==='start'&&!poseStopped){poseStarted++;poseStopped=true;queueMicrotask(()=>root.unmount());}};
window.pendingStopReport=()=>{window.poseReferenceClose();return{started:poseStarted,cancelled:poseCancelled,owned:owned.size,sync:window.poseSyncReport()};};
window.drawNext=async()=>{current=JSON.parse`],
 ["samples.push(await w.webContents.executeJavaScript('window.drawNext()'));", "samples.push(await w.webContents.executeJavaScript('window.drawNext()'));if(samples.at(-1).stopped)break;"],
 ["files.push(report,join(output,'frame-0.png'),join(output,'frame-'+(snapshots.length-1)+'.png'));","files.push(report,join(output,'frame-0.png'));"],
];
const replacement="const pendingStop=await w.webContents.executeJavaScript('window.pendingStopReport()');fs.writeFileSync(${JSON.stringify(join(output,'studio.json'))},JSON.stringify({status:'PASS',samples,pendingStop}));";
const injection=changes.map(([a,b])=>'patch('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+`
{const a=code.indexOf('const before={...calls},stable='),b=code.indexOf('owner.dispose();w.close();app.exit(0)',a);assert(a>0&&b>a);patch(code.slice(a,b),${JSON.stringify(replacement)});}
`;
patch('code=code.replace(/(^import',injection+'\ncode=code.replace(/(^import');
patch('setup(api){const overlay=',"setup(api){api.onLoad({filter:/pose-dependency-functional-probe[.]mjs$/},args=>{let contents=readFileSync(args.path,'utf8');const anchor=' window.poseFunctionalDone=async()=>{';assert.equal(contents.split(anchor).length,2);contents=contents.replace(anchor,' window.poseReferenceClose=()=>{ignore=true;clean(reference);};'+anchor);return{contents,loader:'js',resolveDir:dirname(args.path)};});const overlay=");
patch("'pose-dependency-functional','ACTUAL_NATIVE_POSE_INPUT_GPU_BYTES_AND_CANDIDATE_LIFETIME'","'pose-dependency-pending-unmount','ACTUAL_ENGINE_VIEWPORT_UNMOUNT_WITH_PENDING_FUTURE_GPU'");
const start=code.indexOf('const p=await capture('),end=code.indexOf('\n }}',start);assert(start>0&&end>start);
patch(code.slice(start,end),`const p=await capture(join(out,'viewport'),f.root,snapshots,files,false),r=JSON.parse(readFileSync(p,'utf8'));assert.equal(r.status,'PASS');assert(r.samples.at(-1).stopped);assert.deepEqual(r.pendingStop,{started:1,cancelled:1,owned:0,sync:{allocatedSyncs:r.pendingStop.sync.allocatedSyncs,deletedSyncs:r.pendingStop.sync.allocatedSyncs,live:0}});return{raw:p,...r.pendingStop};`);
patch('[import.meta.filename,source,manifestPath,','[import.meta.filename,'+JSON.stringify(source)+',source,manifestPath,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-dependency-pending-unmount-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
