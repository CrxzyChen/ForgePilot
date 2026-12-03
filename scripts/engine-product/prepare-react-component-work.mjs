/** Count and time real component bodies; no React development/profiling build. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-REACT-COMPONENT-WORK.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/react-component-build-adapter-'));
const targets={
 'Workbench.tsx':['Workbench'],
 'WorkbenchRuntimeView.tsx':['WorkbenchRuntimeView','WorkbenchRuntimePanelView'],
 'WorkbenchRuntimeDetails.tsx':['WorkbenchObservationDetails','WorkbenchRuntimeDebug'],
 'PlayerDiagnosticPanel.tsx':['PlayerDiagnosticPanel','PlayerDiagnosticPanelBody'],
 'EngineViewport.tsx':['EngineViewport','EngineViewportContent'],
};
const transforms=[];
for(const[name,names]of Object.entries(targets)){
 const path=resolve('studio/electron/renderer',name),original=readFileSync(path,'utf8'),tree=ts.createSourceFile(path,original,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),patches=[],found=[];
 function visit(node){
  if((ts.isFunctionDeclaration(node)||ts.isFunctionExpression(node))&&node.name&&names.includes(node.name.text)){
   assert(node.body);const id=node.name.text;found.push(id);
   patches.push({at:node.body.getStart(tree)+1,text:`\nconst __n08ComponentStarted=(globalThis as any).__n08ReactWork?.enter(${JSON.stringify(id)});try{\n`});
   patches.push({at:node.body.end-1,text:`\n}finally{(globalThis as any).__n08ReactWork?.leave(${JSON.stringify(id)},__n08ComponentStarted);}\n`});
  }
  ts.forEachChild(node,visit);
 }
 visit(tree);assert.equal(found.length,names.length);assert.deepEqual(new Set(found),new Set(names));let changed=original;
 for(const p of patches.sort((a,b)=>b.at-a.at))changed=changed.slice(0,p.at)+p.text+changed.slice(p.at);
 const target=join(out,name);writeFileSync(target,changed);transforms.push({path,sourceSha256:hashFile(path),target,targetSha256:hashFile(target),functions:found});
}
const observer=`
{let enabled=false,rows:Record<string,{calls:number,totalMs:number,maxMs:number}>=Object.create(null),groups:Record<string,{count:number,kind:string,location:string}>=Object.create(null),overflow=0,mutationMs=0,observer:MutationObserver|undefined;
const consume=(records:MutationRecord[])=>{const at=performance.now();for(const record of records){let node=record.target instanceof Element?record.target:record.target.parentElement;const parts:string[]=[];for(let i=0;node&&i<4;i++,node=node.parentElement)parts.push(node.tagName.toLowerCase()+(typeof node.className==='string'&&node.className?'.'+node.className.trim().split(/\\s+/).join('.'):''));const location=parts.join(' < '),kind=record.type+':'+(record.attributeName??''),key=kind+'|'+location;if(!groups[key]){if(Object.keys(groups).length>=128){overflow++;continue;}groups[key]={kind,location,count:0};}groups[key].count++;}mutationMs+=performance.now()-at;};
Object.assign(globalThis,{__n08ReactWork:{enter(id:string){return enabled?performance.now():undefined;},leave(id:string,start:number|undefined){if(start===undefined)return;const duration=performance.now()-start;const r=rows[id]??=( {calls:0,totalMs:0,maxMs:0});r.calls++;r.totalMs+=duration;r.maxMs=Math.max(r.maxMs,duration);},begin(){if(enabled)throw Error('REACT_WORK_ALREADY_STARTED');rows=Object.create(null);groups=Object.create(null);overflow=0;mutationMs=0;enabled=true;observer=new MutationObserver(consume);const root=document.querySelector('main');if(!root)throw Error('REACT_WORK_ROOT');observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','hidden','disabled','data-status']});},end(){if(!enabled||!observer)throw Error('REACT_WORK_NOT_STARTED');consume(observer.takeRecords());observer.disconnect();observer=undefined;enabled=false;return{version:'n08-react-component-work/1',rows,groups,overflow,mutationMs,retired:true};}}});}
`;
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=transforms.map(r=>`if(resolve(file)===${JSON.stringify(r.path)}){const target=${JSON.stringify(r.target)};assert.equal(hashFile(target),${JSON.stringify(r.targetSha256)});bindings[target]=hashFile(target);edits.push({path:resolve(file),instrumented:target,functions:${JSON.stringify(r.functions)}});return readFileSync(target,'utf8');}`).join('\n')+'\n';
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(observer)+';')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),transforms,observer,generated,generatedSha256:hashFile(generated)},null,2));
assert.equal(basename(generated),'prepare.mjs');await import(pathToFileURL(generated).href);
