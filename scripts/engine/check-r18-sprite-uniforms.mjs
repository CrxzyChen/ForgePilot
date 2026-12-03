import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import electron from 'electron';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const baseline=process.argv.includes('--baseline');
const base=resolve('artifacts/engine-functional/r18-sprite-uniforms');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'candidate-')),source=resolve('studio/electron/renderer/webgl2d-sprites.ts');
const bindings={},bind=(p,h=hashFile(p))=>{assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;};
const files=[],save=(name,value)=>{const p=join(out,name);writeFileSync(p,JSON.stringify(value,null,2)+'\n');files.push(p);return p;};
const bundled=await build({entryPoints:[source],bundle:true,platform:'browser',format:'esm',write:false,metafile:true,logLevel:'silent'});
for(const p of Object.keys(bundled.metafile.inputs))bind(p);
let frozen;
if(baseline){
 const reviewPath=resolve('artifacts/engine-functional/r18-studio-phases/current-2d-_5uffp7j/renderer-review.json');bind(reviewPath,'da128d50df44ad5cb70493f7b2faea2ac8ec28897b2c6ea5597415d1789d6d74');
 const buildPath=resolve('artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json');bind(buildPath,'c65ad48b3c2312d1b27b9511fbbbcf23a9e579e8163b9ebe60cf726527566fc3');
 const release=readJson(buildPath);for(const e of release.executables)bind(e.path,e.sha256);
 const runtime=release.executables.find(e=>e.name==='game-runtime').path,player=release.executables.find(e=>e.name==='ai-game-player').path;
 const journey=resolve('artifacts/engine-functional/r18-workbench-journey/run-N8MdEF/observations.json');bind(journey,'0757b362848bd18b79af76f84e78c85bf84dc22b3962a0a658bca7cf6398e233');
 const seed=readJson(journey).find(r=>r.id==='2d');assert.equal(seed.status,'PASS');
 const root=join(out,'project');for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);bind(from,h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);bind(to,h);}
 const snapshotSource=join(out,'original.ts'),oracle=join(out,'original.mjs');copyFileSync(source,snapshotSource);writeFileSync(oracle,bundled.outputFiles[0].text);bind(snapshotSource);bind(oracle);
 const contract={identity:'r18-sprite-uniform-lifetime/1',status:'FROZEN_BEFORE_BASELINE',originalCases:['P91-01-C3','P91-02-C1','P92-01-C4'],source:{path:source,sha256:hashFile(source),snapshot:snapshotSource},oracle:{path:oracle,sha256:hashFile(oracle)},
  expectedChange:'Resolve11 sprite and1 output uniform locations per linked-program lifetime. Keep12 nullable handles in the existing context/canvas-owned State; dispose/rebuild creates fresh locations. Preserve every uniform write, draw, frame completeness and GL error check.',
  required:'Actual WebGL full-frame pixel hashes and addressed uniform-write traces equal frozen renderer across ordinary current SDK2D source,changed transforms/tint/crop/view/size,disposal,real context loss/rebuild,mixed framebuffer and rejection controls. Original warm frames retain6*N+6queries; candidate warm frames0,cold/rebuild12. No FPS/frame/input/memory qualification.',bindings,qualification:'NOT_RUN',formalAdmission:false};
 save('contract.json',contract);
 const session=await NativeProjectSession.open(root,runtime,{render:true,observe:false,seed:1801,compilerBackend:{imageInspectorExecutable:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}}),snapshots=[];
 try{for(let tick=1;tick<=144;tick++){assert.equal((await session.advance([[]])).failure,null);if([1,2,144].includes(tick))snapshots.push(session.renderSnapshot(1,tick));}}finally{await session.close();}
 const paths=new Set(snapshots.flatMap(s=>s.payload.drawables.filter(d=>d.primitive==='sprite2d').map(d=>d.asset.projectPath)));
 const images={};for(const p of paths){assert(p.endsWith('.png'));bind(join(root,p));images[p]='data:image/png;base64,'+readFileSync(join(root,p)).toString('base64');}
 const fixture=save('fixture.json',{snapshots,images});bind(fixture);
 frozen={...contract,fixture:{path:fixture,sha256:hashFile(fixture)},bindings};
}else{
 frozen=readJson(process.argv[2]);assert.equal(frozen.status,'VERIFIED_BASELINE');bind(process.argv[2]);
 for(const[p,h]of Object.entries(frozen.bindings))if(resolve(p)!==source)bind(p,h);
 assert.equal(hashFile(frozen.source.snapshot),frozen.source.sha256);assert.equal(hashFile(frozen.oracle.path),frozen.oracle.sha256);assert.equal(hashFile(frozen.fixture.path),frozen.fixture.sha256);
}
bind(process.argv[1]);bind(electron);bind(process.execPath);
writeFileSync(join(out,'candidate.mjs'),bundled.outputFiles[0].text);copyFileSync(frozen.oracle.path,join(out,'original.mjs'));copyFileSync(frozen.fixture.path,join(out,'fixture.json'));
const renderer=join(out,'renderer.mjs');
writeFileSync(renderer,`import * as original from './original.mjs';import * as candidate from './candidate.mjs';
const check=(c,m)=>{if(!c)throw Error(m);},fixture=await(await fetch('./fixture.json')).json(),images=new Map();
for(const[path,url]of Object.entries(fixture.images)){const image=new Image();image.src=url;await image.decode();images.set(path,image);}
const hash=async data=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(n=>n.toString(16).padStart(2,'0')).join('');
async function run(api){
 const canvas=document.createElement('canvas');document.body.replaceChildren(canvas);canvas.width=1280;canvas.height=720;
 const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});check(gl&&!gl.isContextLost(),'Actual WebGL2 required');
 let queries=0,writes=[],draws=0,locations=new WeakMap(),programs=new WeakMap(),nextProgram=0,nullTint=false;
 const createProgram=gl.createProgram.bind(gl);gl.createProgram=()=>{const p=createProgram();if(p)programs.set(p,nextProgram++);return p;};
 const lookup=gl.getUniformLocation.bind(gl);gl.getUniformLocation=(p,n)=>{queries++;check(programs.has(p),'Untracked program');const location=nullTint&&n==='tint'?null:lookup(p,n);if(location)locations.set(location,programs.get(p)+':'+n);return location;};
 for(const name of ['uniform1i','uniform2f','uniform4f']){const call=gl[name].bind(gl);gl[name]=(location,...args)=>{writes.push([name,location===null?null:locations.get(location),...args]);return call(location,...args);};}
 const draw=gl.drawArrays.bind(gl);gl.drawArrays=(...args)=>{draws++;return draw(...args);};
 const rendererExtension=gl.getExtension('WEBGL_debug_renderer_info'),device=rendererExtension?gl.getParameter(rendererExtension.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
 const snapshot=structuredClone(fixture.snapshots[0]),changed=structuredClone(fixture.snapshots[1]);
 const sprite=changed.payload.drawables.find(d=>d.primitive==='sprite2d');check(sprite,'Missing ordinary sprite');sprite.tint=[.25,.75,.5,.65];sprite.pivot=[.2,.8];sprite.transform2d={position:[2,-3],rotation:31,scale:[1.4,.6]};sprite.size=[1.8,.9];if(sprite.atlasRegion){sprite.atlasRegion=[...sprite.atlasRegion];sprite.atlasRegion[2]=Math.max(1,Math.floor(sprite.atlasRegion[2]/2));}
 function input(s,width=1280,height=720){const camera=s.payload.cameras.find(c=>c.space==='2d'&&c.primary),h=camera.orthographicHeight;return{canvas,snapshot:s,width,height,pixelRatio:1,view:{center:camera.transform2d.position,width:h*width/height,height:h,viewBasis:camera.viewBasis2d},images};}
 const rows=[];
 async function frame(label,args){const before=queries;writes=[];draws=0;api.drawWebGl2d(args);const pixels=new Uint8Array(args.width*args.height*4);gl.readPixels(0,0,args.width,args.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,label+' GL error');const row={label,queries:queries-before,uniformWrites:writes.length,uniformHash:await hash(new TextEncoder().encode(JSON.stringify(writes))),draws,pixelHash:await hash(pixels),work:api.spriteWebGlWork(canvas),drawableCount:args.snapshot.payload.drawables.filter(d=>d.visible&&d.space==='2d').length};rows.push(row);return row;}
 await frame('cold',input(snapshot));await frame('warm',input(snapshot));await frame('tick2',input(fixture.snapshots[1]));await frame('changed-drawable',input(changed));
 const view=input(changed);view.view={...view.view,center:[1,-2],width:view.view.width*.8,viewBasis:[0,1,-1,0]};await frame('changed-view',view);
 await frame('resize',input(changed,640,360));await frame('resize-back',input(fixture.snapshots[2]));
 api.disposeWebGl2d(canvas);check(api.spriteWebGlWork(canvas)===undefined,'dispose retained state');await frame('rebuild',input(snapshot));await frame('rebuild-warm',input(snapshot));
 const lost=gl.getExtension('WEBGL_lose_context');check(lost,'Real context loss unavailable');
 const event=name=>new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error(name+' timeout')),8000);canvas.addEventListener(name,e=>{e.preventDefault();clearTimeout(timer);yes();},{once:true});});
 const didLose=event('webglcontextlost');lost.loseContext();await didLose;api.disposeWebGl2d(canvas);check(api.spriteWebGlWork(canvas)===undefined,'lost state retained');const didRestore=event('webglcontextrestored');await new Promise(r=>setTimeout(r,100));lost.restoreContext();await didRestore;
 await frame('context-restored',input(snapshot));await frame('context-warm',input(snapshot));
 const frameBuffer=gl.createFramebuffer(),texture=gl.createTexture(),vao=gl.createVertexArray();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1280,720,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.bindFramebuffer(gl.FRAMEBUFFER,frameBuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);check(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'mixed owner framebuffer');
 async function mixed(label,s){gl.bindFramebuffer(gl.FRAMEBUFFER,frameBuffer);gl.bindVertexArray(vao);gl.clearColor(.125,.25,.375,1);gl.clear(gl.COLOR_BUFFER_BIT);await frame(label,{...input(s),overlayIntoCurrentFrame:true});check(gl.getParameter(gl.VERTEX_ARRAY_BINDING)===vao,'mixed VAO not restored');check(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)===frameBuffer,'mixed framebuffer replaced');}
 await mixed('mixed-overlay',snapshot);await mixed('mixed-changed',changed);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(frameBuffer);gl.deleteTexture(texture);gl.deleteVertexArray(vao);
 api.disposeWebGl2d(canvas);nullTint=true;await frame('null-location',input(snapshot));await frame('null-warm',input(snapshot));nullTint=false;api.disposeWebGl2d(canvas);
 const errors=[];for(const mode of ['bad-primitive','bad-transform','bad-atlas','missing-image','mixed-unbound','mixed-size']){const s=structuredClone(snapshot),args=input(s),sprite=s.payload.drawables.find(d=>d.primitive==='sprite2d');if(mode==='bad-primitive')sprite.primitive='unsupported';if(mode==='bad-transform')sprite.transform2d.matrix=[1,0,0,1,NaN,0];if(mode==='bad-atlas')sprite.atlasRegion=[-1,0,1,1];if(mode==='missing-image')args.images=new Map();if(mode==='mixed-unbound')args.overlayIntoCurrentFrame=true;if(mode==='mixed-size'){args.overlayIntoCurrentFrame=true;args.width=640;const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);try{api.drawWebGl2d(args);throw Error('accepted invalid input');}catch(e){errors.push({mode,error:String(e.message)});}finally{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(f);api.disposeWebGl2d(canvas);}continue;}try{api.drawWebGl2d(args);throw Error('accepted invalid input');}catch(e){errors.push({mode,error:String(e.message)});}finally{api.disposeWebGl2d(canvas);}}
 check(errors.every(e=>e.error!=='accepted invalid input'),'negative accepted');await frame('final',input(snapshot));
 api.disposeWebGl2d(canvas);check(api.spriteWebGlWork(canvas)===undefined,'final release retained state');return{rows,errors,device,normalRelease:true};
}
window.run=async()=>({original:await run(original),candidate:await run(candidate)});window.ready=true;
`);
const html=join(out,'index.html'),main=join(out,'main.cjs');
writeFileSync(html,'<style>body{margin:0;background:#101820}canvas{display:block;width:1280px;height:720px}</style><script type="module" src="renderer.mjs"></script>');
writeFileSync(main,`const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.commandLine.appendSwitch('disable-gpu-process-for-dx12-info-collection');app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const until=Date.now()+15000;while(!await w.webContents.executeJavaScript('window.ready===true')){if(Date.now()>until)throw Error('renderer not ready');await new Promise(r=>setTimeout(r,50));}const result=await w.webContents.executeJavaScript('window.run()');fs.writeFileSync(${JSON.stringify(join(out,'gpu.json'))},JSON.stringify(result));fs.writeFileSync(${JSON.stringify(join(out,'end.png'))},(await w.webContents.capturePage()).toPNG());w.close();app.exit(0);}catch(error){fs.writeFileSync(${JSON.stringify(join(out,'failure.json'))},JSON.stringify({error:String(error.stack??error)}));if(w)w.close();app.exit(1);}});`);
for(const p of[renderer,main,html,join(out,'candidate.mjs'),join(out,'original.mjs'),join(out,'fixture.json')]){files.push(p);bind(p);}
save('execution-contract.json',{...frozen,status:'FROZEN_BEFORE_GPU_EXECUTION',baseline,bindings});
const log=join(out,'process.txt');const child=spawn(electron,[main],{windowsHide:true,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined},stdio:['ignore','pipe','pipe']});let output='';
for(const stream of[child.stdout,child.stderr])stream.on('data',b=>{output+=b;if(output.length>4*1024*1024)child.kill();});
const timer=setTimeout(()=>child.kill(),90000);const code=await new Promise((yes,no)=>{child.once('error',no);child.once('exit',yes);});clearTimeout(timer);writeFileSync(log,output);files.push(log);save('exit.json',{code});assert.equal(code,0,out+' '+output);
const raw=readJson(join(out,'gpu.json'));files.push(join(out,'gpu.json'),join(out,'end.png'));
await runEngineGate('R18','r18-engine-qualification/1',baseline?'sprite-uniform-baseline':'sprite-uniform-lifetime','ACTUAL_WEBGL_PIXELS_AND_BOUNDED_PROGRAM_LOCATIONS_NOT_PERFORMANCE_QUALIFICATION',[
 {id:'ordinary-source-pixels-uniform-writes-resize-rebuild-context-loss-mixed-and-null',run(){assert.equal(raw.original.rows.length,16);assert.equal(raw.candidate.rows.length,16);assert.equal(raw.original.device,raw.candidate.device);assert(raw.original.normalRelease&&raw.candidate.normalRelease);
  for(let i=0;i<raw.original.rows.length;i++){const a=raw.original.rows[i],b=raw.candidate.rows[i];assert.equal(a.label,b.label);for(const k of['pixelHash','uniformHash','uniformWrites','draws','work','drawableCount'])assert.deepEqual(b[k],a[k],a.label+' '+k);}
  return{framesPerVariant:16,completePixelHashesEqual:true,uniformWritesEqual:true,normalReleases:2,device:raw.original.device};}},
 {id:'original-failure-controls-preserved',run(){assert.equal(raw.original.errors.length,6);assert.deepEqual(raw.candidate.errors,raw.original.errors);return raw.original.errors;}},
 {id:'program-location-work-and-lifetime',run(){const cold=new Set(['cold','rebuild','context-restored','null-location','final']);for(const[a,b]of raw.original.rows.map((a,i)=>[a,raw.candidate.rows[i]])){const expected=6*a.drawableCount+(a.label.startsWith('mixed-')?5:6);assert.equal(a.queries,expected,a.label);assert.equal(b.queries,baseline?expected:cold.has(b.label)?12:0,b.label);}return{baseline,coldLocations:baseline?'REPEATED_PER_DRAW':12,warmLocations:baseline?'REPEATED_PER_DRAW':0,rows:raw.candidate.rows.map(({label,queries,drawableCount})=>({label,queries,drawableCount}))};}},
],Object.keys(bindings),()=>files);
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const result={...frozen,status:baseline?'VERIFIED_BASELINE':'VERIFIED_PIXEL_PARITY_AND_PROGRAM_LOCATION_WORK',bindings,sourceCurrent:{path:source,sha256:hashFile(source)},raw:{path:join(out,'gpu.json'),sha256:hashFile(join(out,'gpu.json'))},out,qualification:'NOT_RUN',formalAdmission:false};
const resultPath=save(baseline?'frozen.json':'result.json',result);console.log(JSON.stringify({path:resultPath,sha256:hashFile(resultPath),rows:raw.candidate.rows.map(({label,queries,drawableCount})=>({label,queries,drawableCount}))}));
