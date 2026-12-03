/** Passive phase marks inside the current ordinary deformation submission. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-DEFORMATION-SUBMIT-DETAILS.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const file=resolve('studio/electron/renderer/webgl-animation-skinner.ts');
const original=readFileSync(file,'utf8'),tree=ts.createSourceFile(file,original,ts.ScriptTarget.Latest,true);
const patches=[];
const o='(globalThis as any).__n08Cadence';
function method(name,edit){
  const found=[];
  function visit(node){
    if(ts.isMethodDeclaration(node)&&node.name.getText(tree)===name)found.push(node);
    ts.forEachChild(node,visit);
  }
  visit(tree);assert.equal(found.length,1,name);
  const node=found[0],before=node.getText(tree);let after=before;
  const replace=(a,b)=>{assert.equal(after.split(a).length,2,name+':'+a);after=after.replace(a,()=>b);};
  edit(replace);patches.push([before,after]);
}
const mark=(name,id='n08Dispatch')=>`${o}?.event(${JSON.stringify(name)},${id});`;
method('#dispatchOwnedBatch',replace=>{
  replace("    if(jobs.length>256)",`    const n08Dispatch=${o}?.next()??0;${o}?.event('dispatch-start',n08Dispatch,jobs.length);if(jobs.length>256)`);
  replace("    if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))",
          mark('dispatch-admitted')+"    if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))");
  replace("    const program=gl.getParameter(gl.CURRENT_PROGRAM)",
          mark('dispatch-activity-checked')+"    const program=gl.getParameter(gl.CURRENT_PROGRAM)");
  replace("    let feedbackStarted=false;",mark('dispatch-state-saved')+"    let feedbackStarted=false;");
  replace("      let previousPalette:",mark('dispatch-state-prepared')+"      let previousPalette:");
  replace("          const state=k.instanced!,u=state.uniforms;",
          `          const n08Group=${o}?.next()??0;${o}?.event('instance-start',n08Group,n08Dispatch);const state=k.instanced!,u=state.uniforms;`);
  replace("          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,state.texture);",
          mark('instance-packed','n08Group')+"          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,state.texture);");
  replace("          gl.bindBuffer(gl.ARRAY_BUFFER,state.weights);",
          mark('instance-texture-uploaded','n08Group')+"          gl.bindBuffer(gl.ARRAY_BUFFER,state.weights);");
  replace("          gl.useProgram(state.program);",
          mark('instance-weights-uploaded','n08Group')+"          gl.useProgram(state.program);");
  replace("          gl.bindVertexArray(state.vao);",
          mark('instance-uniforms-set','n08Group')+"          gl.bindVertexArray(state.vao);");
  replace("          gl.beginTransformFeedback(gl.POINTS);",
          mark('instance-output-bound','n08Group')+"          gl.beginTransformFeedback(gl.POINTS);");
  replace("          for(let i=0;i<count;i++)onSubmitted?.();",
          mark('instance-drawn','n08Group')+"          for(let i=0;i<count;i++)onSubmitted?.();");
  replace("index+=count-1;continue;",`index+=count-1;${o}?.event('instance-end',n08Group,count);continue;`);
  replace("    }finally{",mark('dispatch-groups-done')+"    }finally{");
  replace("      for(const[p,v]of unpackShape)gl.pixelStorei(p,v);",
          "      for(const[p,v]of unpackShape)gl.pixelStorei(p,v);"+mark('dispatch-restored'));
});
method('#submitContiguous',replace=>{
  replace("    if(!jobs.length||jobs.length>256)",`    const n08Arena=${o}?.next()??0;${o}?.event('arena-start',n08Arena,jobs.length,recycled?1:0);if(!jobs.length||jobs.length>256)`);
  replace("    const previous=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);",
          mark('arena-admitted','n08Arena')+"    const previous=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);");
  replace("      const output=buffer;",mark('arena-storage-ready','n08Arena')+"      const output=buffer;");
  replace("      const arena=Object.freeze",mark('arena-dispatched','n08Arena')+"      const arena=Object.freeze");
  replace("finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);}",
          "finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);"+mark('arena-restored','n08Arena')+"}");
});
const source=resolve('scripts/engine-product/preparation-work-details.mjs');
let code=readFileSync(source,'utf8');
const anchor='for(const[file,patches]of Object.entries(additions)){';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`additions['webgl-animation-skinner.ts']=${JSON.stringify(patches)};\n`+anchor);
code=code.replaceAll("'preparation-work-details','PASSIVE256RAF_OUTPUT_AND_DEMAND_DETAILS_NOT_QUALIFICATION'",
                    "'deformation-submit-details','PASSIVE256RAF_DEFORMATION_SUBPHASES_NOT_QUALIFICATION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/deformation-details-adapter-')),generated=join(out,'run.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),
  patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
