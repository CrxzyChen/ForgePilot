import assert from 'node:assert/strict';
import {basename} from 'node:path';
import ts from 'typescript';
const targets=new Set(["controller-gpu-candidate.ts", "skin-output-certificate.ts", "webgl-animation-skinner.ts", "studio-main-draw-state.ts", "selected-skin-output-pool.ts", "studio-gl-validation-ledger.ts", "webgl3d-renderer.ts"]);
export function instrumentGlNativeCalls(file,source){
 if(!targets.has(basename(file)))return{code:source,edits:[]};
 const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS),patches=[],edits=[];
 function visit(node){
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)){
   const receiver=node.expression.expression.getText(tree),name=node.expression.name.text;
   const method=name==='getParameter'&&node.arguments[0]?.getText(tree).endsWith('.TRANSFORM_FEEDBACK_ACTIVE')?'activity':name;
   if(['gl','this.gl'].includes(receiver)&&["activity", "getError", "getBufferSubData", "readPixels", "fenceSync", "clientWaitSync", "flush", "getParameter", "getIndexedParameter", "getUniform", "getBufferParameter", "getProgramParameter", "getShaderParameter", "getTexParameter", "isEnabled", "isTexture", "isProgram", "isBuffer", "isContextLost", "getUniformLocation", "getAttribLocation", "checkFramebufferStatus"].includes(method)){
    let parent=node.parent;while(parent&&!ts.isMethodDeclaration(parent)&&!ts.isConstructorDeclaration(parent)&&!ts.isFunctionDeclaration(parent))parent=parent.parent;
    const scope=basename(file)+':'+(parent?.name?.getText(tree)??'constructor')+(name==='getParameter'?':'+node.arguments[0]?.getText(tree):'');
    patches.push({at:node.getStart(tree),text:`(()=>{const __n08Native=(globalThis as any).__n08GlNative?.enter(${JSON.stringify(scope)},${JSON.stringify(method)});try{return `});
    patches.push({at:node.end,text:';}finally{(globalThis as any).__n08GlNative?.leave(__n08Native);}})()'});
    edits.push({path:file,scope,method,call:node.getText(tree)});
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(tree);assert(edits.length>0,file);let code=source;
 for(const patch of patches.sort((a,b)=>b.at-a.at))code=code.slice(0,patch.at)+patch.text+code.slice(patch.at);
 return{code,edits};
}
