import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {hashFile,readJson} from './evidence.ts';

const baseline=resolve('artifacts/engine-functional/r18-actual-viewport/repair-h0yz477x/baseline.json'),before=readJson(baseline),changes=new Map(before.sources.slice(0,2).map(r=>[resolve(r.path),r]));
const original=resolve('artifacts/engine-functional/r18-ik-candidate-windows/prepared-dwtdyeto/delivery.json'),desktop=readJson(original),sources={},bindings={};
function bind(p,h=hashFile(p)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
for(const[p,h]of Object.entries(desktop.sources)){
 const change=changes.get(resolve(p));if(change){bind(change.before,change.sha256);assert.equal(h,change.sha256);}else bind(p,h);
 sources[p]=hashFile(p);
}
for(const[p,h]of Object.entries({...desktop.copied,...desktop.hashes}))bind(p,h);
for(const p of[original,baseline,process.argv[1],'docs/testing/R18-ACTUAL-VIEWPORT-GEOMETRY-v1.json','package-lock.json'])bind(p);
const out=mkdtempSync(join(resolve('artifacts/engine-functional/r18-actual-viewport'),'prepared-')),app=join(out,'app');cpSync(desktop.applicationRoot,app,{recursive:true});
const inputs=new Set();
const reuse=process.argv[2]?readJson(resolve(process.argv[2])):null;
if(reuse){
 for(const[p,h]of Object.entries({...reuse.sources,...reuse.copied,...reuse.hashes}))bind(p,h);
 cpSync(join(reuse.applicationRoot,'dist/electron/renderer'),join(app,'dist/electron/renderer'),{recursive:true});
 for(const[p,h]of Object.entries(reuse.sources)){sources[p]=h;inputs.add(p);}
}else{
await build({configFile:false,root:resolve('studio/electron/renderer'),base:'./',plugins:[{name:'current-renderer-inputs',enforce:'pre',transform(_code,id){if(!id.includes('?')&&!id.includes('\0'))inputs.add(resolve(id));}},mikktspaceBundlePlugin(),react()],worker:{plugins:()=>[mikktspaceBundlePlugin()]},logLevel:'warn',build:{outDir:join(app,'dist/electron/renderer'),emptyOutDir:true,target:'chrome142',sourcemap:true}});
mkdirSync(join(app,'dist/electron/renderer/brand'),{recursive:true});for(const name of ['forgepilot-icon.svg','forgepilot-512.png','forgepilot.ico']){const p=resolve('assets/brand',name);inputs.add(p);copyFileSync(p,join(app,'dist/electron/renderer/brand',name));}
}
for(const p of inputs){bind(p);sources[p]=hashFile(p);}
const main=join(app,'dist/electron/r18-phases-prepared-Wp8pyx/main.js');
const oldEntry=resolve('artifacts/engine-functional/r18-post-port-studio-phases/prepared-Wp8pyx/app/dist/electron/r18-renderer-phases-prepared-Wp8pyx/index.html');
const rendererEntry=join(app,'dist/electron/renderer/index.html'),mainBefore=readFileSync(main,'utf8'),needle=JSON.stringify(oldEntry);
assert.equal(mainBefore.split(needle).length,2,'Exactly one private renderer-entry constant');
const mainAdaptation={path:main,beforeSha256:hashFile(main),oldEntry,rendererEntry,method:'Only replace the prior private renderer-entry constant; trusted sender, navigation and initial/recovery loading use the same current entry.'};
writeFileSync(main,mainBefore.replace(needle,JSON.stringify(rendererEntry)));mainAdaptation.afterSha256=hashFile(main);
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const delivery={...desktop,applicationRoot:app,rendererEntry,mainAdaptation,sources,copied:{},hashes:Object.fromEntries(files.map(p=>[p,hashFile(p)])),scope:'Current ordinary renderer with expanded-preview UI; private main renderer-entry path adapted, unchanged verified workers and current Release native pair. Main phase observers remain; geometry/interaction scope only.'};
const deliveryPath=join(out,'delivery.json');writeFileSync(deliveryPath,JSON.stringify(delivery,null,2));
const originalProfile=readJson('docs/testing/R18-ACTUAL-VIEWPORT-GEOMETRY-v1.json');
const profile={...originalProfile,identity:'r18-actual-viewport-geometry/2',candidate:deliveryPath,bootstrapOriginalRoot:desktop.applicationRoot,ordinaryExpandedPreview:true,preservedBaseline:originalProfile.baseline,
 baseline:'artifacts/engine-functional/r18-ik-candidate-windows/preflight-UWpveU/observations.json',
 adaptation:'Use the ordinary expanded-preview button after starting the current private project. Require the same canvas, diagnostics DOM and runtime identity when expanding/restoring. This visible product control replaces no game workload, simulation or input path. Preserve the failed v1 ordinary-layout attempt separately.',
 failureEvidence:'artifacts/engine-functional/R18/actual-viewport-geometry/run-rbd3D1/result.json'};
writeFileSync(join(out,'profile.json'),JSON.stringify(profile,null,2));
const method={identity:'r18-expanded-preview-build/1',original,baseline,changes:[...changes.values()].map(r=>({...r,afterSha256:hashFile(r.path)})),bindings,delivery:deliveryPath,profile:join(out,'profile.json'),qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'prepared.json'),JSON.stringify(method,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json'),profile:join(out,'profile.json')}));
