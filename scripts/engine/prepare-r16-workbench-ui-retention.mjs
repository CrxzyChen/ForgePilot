import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import react from '@vitejs/plugin-react';
import {build} from 'vite';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {hashFile,readJson} from './evidence.ts';
const priorPath='artifacts/engine-functional/r17-product-version/prepared-KFyjc5/prepared.json',prior=readJson(priorPath);
for(const[p,h]of Object.entries({...prior.sources,...prior.copied,...prior.hashes}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r16-workbench-ui-retention');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');cpSync(prior.applicationRoot,app,{recursive:true});
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const observer=resolve('scripts/engine/r16-workbench-ui-retention-observer.mjs'),contract='docs/testing/R16-WORKBENCH-UI-RETENTION-v1.json';
const sources={...prior.sources,[priorPath]:hashFile(priorPath),[process.argv[1]]:hashFile(process.argv[1]),[observer]:hashFile(observer),[contract]:hashFile(contract)};
const targets=new Map([
 ['native-ui-view-v2.ts',['view','NativeUiViewV2']],['native-ui-surface-v2.ts',['surface','NativeUiSurfaceV2']],
 ['native-ui-resources-v2.ts',['resources','NativeUiPresentationResourcesV2']],['native-ui-glyph-cache-v2.ts',['glyph-cache','NativeUiGlyphCacheV2']],
].map(([p,v])=>[resolve('studio/electron/renderer',p).replaceAll('\\','/'),v]));
const transforms=[];
await build({configFile:false,root:resolve('studio/electron/renderer'),base:'./',plugins:[mikktspaceBundlePlugin(),{
 name:'r16-diagnostic-weak-ui-observer',enforce:'pre',transform(code,id){
  const chosen=targets.get(id.replaceAll('\\','/'));if(!chosen)return null;
  const[kind,name]=chosen;const appended='\nimport {observeUiClass as __r16ObserveUiClass} from '+JSON.stringify(observer.replaceAll('\\','/'))+';\n__r16ObserveUiClass('+JSON.stringify(kind)+','+name+');\n';
  const p=join(out,'transformed-'+kind+'.ts');writeFileSync(p,code+appended);
  transforms.push({source:relative(process.cwd(),id),sourceHash:hashFile(id),output:p,outputHash:hashFile(p),appended});
  return{code:code+appended,map:null};
 }},react()],worker:{plugins:()=>[mikktspaceBundlePlugin()]},build:{outDir:join(app,'dist/electron/renderer'),emptyOutDir:true,target:'chrome142',sourcemap:true}});
assert.equal(transforms.length,4);
cpSync(join(prior.applicationRoot,'dist/electron/renderer/brand'),join(app,'dist/electron/renderer/brand'),{recursive:true});
for(const[p,h]of Object.entries(sources))assert.equal(hashFile(p),h,p);
const result={status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:prior.runtimeExecutable,sources,copied:prior.copied,hashes:Object.fromEntries(files(app).map(p=>[p,hashFile(p)])),transforms,instrumented:true,productSourceChanged:false,qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,transforms:4}));
