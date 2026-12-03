import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { createHash } from 'node:crypto';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { out, root, appRoot } = config;
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = out + '/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = out + '/compute';
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win, started = false;
const cases = [], errors = [];
const interactionCases = [];
const js = code => win.webContents.executeJavaScript(code);
async function wait(code) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await js(`Boolean(${code})`)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw Error('Timed out: ' + code);
}
async function check(id, run) {
  try { interactionCases.push({id,status:'PASS',details:await run()}); }
  catch(error) { interactionCases.push({id,status:'FAIL',error:String(error.stack??error)}); }
}
async function capture(side, name) {
  await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const rectangle = await js(`(()=>{const r=document.querySelector('.changeset-resource-side[data-side=${side}] canvas').getBoundingClientRect();return {x:Math.ceil(r.x+2),y:Math.ceil(r.y+2),width:Math.floor(r.width-4),height:Math.floor(r.height-4)};})()`);
  const zoom=win.webContents.getZoomFactor();
  const image=await win.webContents.capturePage(Object.fromEntries(Object.entries(rectangle).map(([key,value])=>[key,Math.floor(value*zoom)]))),pixels=image.toBitmap();
  const colors=new Set();let different=0,redPixels=0,greenPixels=0;
  for(let i=4;i<pixels.length;i+=4){colors.add(`${pixels[i]},${pixels[i+1]},${pixels[i+2]}`);if(Math.abs(pixels[i]-pixels[0])+Math.abs(pixels[i+1]-pixels[1])+Math.abs(pixels[i+2]-pixels[2])>30)different++;const [b,g,r]=pixels.subarray(i,i+3);if(r>g*1.3&&r>b*1.15)redPixels++;if(g>r*1.3&&g>b*1.15)greenPixels++;}
  writeFileSync(out+'/'+name+'.png',image.toPNG());
  return {...image.getSize(),nonBackgroundPixels:different,distinctColors:colors.size,redPixels,greenPixels,sha256:createHash('sha256').update(pixels).digest('hex')};
}
async function observeResources() {
  await js(`(()=>{
      const buffers=new Set(),textures=new Set(),contexts=new Set(),bitmaps=new Set();window.__glbResources={buffers,textures,contexts,bitmaps};
      for(const [create,remove,set] of [['createBuffer','deleteBuffer',buffers],['createTexture','deleteTexture',textures]]){
        const original=WebGL2RenderingContext.prototype[create],dispose=WebGL2RenderingContext.prototype[remove];
        WebGL2RenderingContext.prototype[create]=function(...args){const value=original.apply(this,args);if(this.canvas.closest('.changeset-model-review')){contexts.add(this);if(value)set.add(value);}return value;};
        WebGL2RenderingContext.prototype[remove]=function(value){set.delete(value);return dispose.call(this,value);};
      }
      const create=createImageBitmap,close=ImageBitmap.prototype.close;
      window.createImageBitmap=async(...args)=>{const bitmap=await create(...args);bitmaps.add(bitmap);if(window.__holdGlbBitmap){await new Promise(resolve=>(window.__releaseGlbBitmaps??=[]).push(resolve));}return bitmap;};
      ImageBitmap.prototype.close=function(){bitmaps.delete(this);return close.call(this);};
    })()`);
}
async function probe() {
  if (started) return;
  started = true;
  try {
    await wait("document.querySelector('.ide-shell-v2') && window.aiGameStudio");
    await observeResources();
    await js("document.querySelector('button[title=源代码管理]').click()");
    const spec = config.prepared.find(spec => spec.kind === 'model');
    assert(spec, 'Exact static GLB proposal fixture is required');
    const selector = `.changeset-card[data-change-id="${spec.id}"] button[title="打开 ${spec.path} 的 ChangeSet Diff"]`;
    await wait(`document.querySelector(${JSON.stringify(selector)})`);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await wait("document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready'");
    try {
      assert.equal(await js("document.querySelector('.changeset-resource-side[data-side=after]').dataset.hash"), spec.hash);
      assert.equal(await js("Boolean(document.querySelector('.changeset-resource-side[data-side=after] button[data-action=load-model]'))"), true, 'Exact GLB metadata is present, but no shape-review action exists');
      await js("document.querySelector('.changeset-resource-side[data-side=after] button[data-action=load-model]').click()");
      await wait("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=ready] canvas')");
      // The renderer intentionally does not preserve its WebGL drawing buffer.
      // Capture the actual compositor frame, not a cleared post-paint buffer.
      const frame = await capture('after','model-frame');
      assert(frame.width > 100 && frame.height > 100 && frame.nonBackgroundPixels > 500, JSON.stringify(frame));
      assert(frame.distinctColors > 16, JSON.stringify(frame));
      cases.push({ id: 'exact-proposal-glb-shape-entry-and-frame', status: 'PASS', details: { hash: spec.hash, frame } });
      if(spec.beforeHash) await check('exact-textured-before-and-after-display',async()=>{
        await wait("document.querySelector('.changeset-resource-side[data-side=before] [data-model-state=ready] canvas')");
        assert.equal(await js("document.querySelector('.changeset-resource-side[data-side=before]').dataset.hash"),spec.beforeHash);
        const before=await capture('before','model-before');
        assert(before.nonBackgroundPixels>500&&before.distinctColors>100);
        assert.notEqual(before.sha256,frame.sha256);
        assert(before.redPixels>500&&frame.greenPixels>500,JSON.stringify({before,after:frame}));
        assert.equal(await js('window.__glbResources.bitmaps.size'),0);
        return {before,after:frame,decodedBitmapsClosedAfterUpload:true};
      });
      await check('actual-orbit-zoom-and-camera-reset',async()=>{
        await js("document.querySelector('button[aria-label=右转变更后模型]').click()");
        const rotated=await capture('after','model-rotated');assert.notEqual(rotated.sha256,frame.sha256);
        await js("document.querySelector('button[aria-label=放大变更后模型]').click()");
        const zoomed=await capture('after','model-zoomed');assert.notEqual(zoomed.sha256,rotated.sha256);
        await js("document.querySelector('.changeset-resource-side[data-side=after] button[data-action=reset-model-camera]').click()");
        const reset=await capture('after','model-reset');assert.equal(reset.sha256,frame.sha256);
        writeFileSync(out+'/model-pair.png',(await win.webContents.capturePage()).toPNG());
        return {rotated,zoomed,resetMatchesInitial:true};
      });
      await check('model-narrow-and-150-percent-layout',async()=>{
        const observations=[];
        for(const zoom of [1,1.5]){
          win.setSize(zoom===1?960:1440,zoom===1?720:1080);await win.webContents.setZoomFactor(zoom);
          await new Promise(resolve=>setTimeout(resolve,150));
          await js("document.querySelector('.changeset-resource-side[data-side=after] canvas').scrollIntoView({block:'center'})");
          const geometry=await js("(()=>{const e=document.querySelector('.changeset-resource-sides'),c=document.querySelector('.changeset-resource-side[data-side=after] canvas'),r=c.getBoundingClientRect();return {scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,width:r.width,height:r.height,x:r.x,y:r.y,viewport:[innerWidth,innerHeight]};})()");
          assert(geometry.scrollWidth<=geometry.clientWidth+1);assert(geometry.width>200&&geometry.height>=290);
          const rendered=await capture('after','model-layout-'+zoom);assert(rendered.nonBackgroundPixels>500);
          observations.push({zoom,geometry,rendered});
        }
        await win.webContents.setZoomFactor(1);win.setSize(1440,920);return observations;
      });
      await check('restored-model-tab-keeps-exact-proposal-evidence',async()=>{
        await new Promise(resolve=>setTimeout(resolve,700));
        const loaded=new Promise(resolve=>win.webContents.once('did-finish-load',resolve));win.webContents.reload();await loaded;
        await observeResources();
        await wait("document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready'");
        assert.equal(await js("document.querySelector('.changeset-resource-side[data-side=after]').dataset.hash"),spec.hash);
        assert.equal(await js("Boolean(document.querySelector('.changeset-model-review canvas'))"),false,'Reload must not silently label an unloaded shape ready');
        await js("document.querySelector('.changeset-resource-side[data-side=after] button[data-action=load-model]').click()");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=ready] canvas')");
        const restored=await capture('after','model-restored');assert(restored.nonBackgroundPixels>500);
        return {hash:spec.hash,explicitReload:true,restored};
      });
      await check('gpu-context-loss-visible-and-explicit-retry',async()=>{
        await js("document.querySelector('.changeset-resource-side[data-side=after] canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=error] [role=alert]')");
        assert.match(await js("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=error]').textContent"),/上下文已丢失/);
        await js("document.querySelector('.changeset-resource-side[data-side=after] button[data-action=load-model]').click()");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=ready] canvas')");
        const recovered=await capture('after','model-context-recovered');assert(recovered.nonBackgroundPixels>500);
        return {visibleFailure:true,explicitRetry:true,recovered};
      });
      await check('close-releases-model-gpu-and-image-resources',async()=>{
        const before=await js('({buffers:window.__glbResources.buffers.size,textures:window.__glbResources.textures.size,contexts:window.__glbResources.contexts.size})');
        assert(before.buffers>0&&before.textures>0);
        await js("document.querySelector('.document-tab.active .document-tab-close').click()");
        await wait('window.__glbResources.buffers.size===0&&window.__glbResources.textures.size===0&&window.__glbResources.bitmaps.size===0&&Array.from(window.__glbResources.contexts).every(context=>context.isContextLost())');
        return {before,liveBuffers:0,liveTextures:0,liveBitmaps:0,contextsLost:true};
      });
      if(spec.beforeHash) await check('close-during-real-texture-decode-releases-late-bitmap',async()=>{
        await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
        await wait("document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready'");
        await js("window.__holdGlbBitmap=true;document.querySelector('.changeset-resource-side[data-side=after] button[data-action=load-model]').click()");
        await wait('window.__releaseGlbBitmaps?.length');
        await js("document.querySelector('.document-tab.active .document-tab-close').click();window.__holdGlbBitmap=false;window.__releaseGlbBitmaps.splice(0).forEach(release=>release())");
        await wait('window.__glbResources.buffers.size===0&&window.__glbResources.textures.size===0&&window.__glbResources.bitmaps.size===0');
        return {realBitmapDecoded:true,completionReleasedAfterUnmount:true};
      });
      if(spec.beforeHash) await check('context-loss-during-texture-decode-preserves-failure-and-releases-bitmap',async()=>{
        await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
        await wait("document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready'");
        await js("window.__holdGlbBitmap=true;document.querySelector('.changeset-resource-side[data-side=after] button[data-action=load-model]').click()");
        await wait('window.__releaseGlbBitmaps?.length');
        await js("document.querySelector('.changeset-resource-side[data-side=after] canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=error]')");
        await js("window.__holdGlbBitmap=false;window.__releaseGlbBitmaps.splice(0).forEach(release=>release())");
        await wait('window.__glbResources.bitmaps.size===0');
        assert.match(await js("document.querySelector('.changeset-resource-side[data-side=after] [data-model-state=error]').textContent"),/上下文已丢失/);
        await js("document.querySelector('.document-tab.active .document-tab-close').click()");
        await wait('window.__glbResources.buffers.size===0&&window.__glbResources.textures.size===0&&window.__glbResources.bitmaps.size===0');
        return {failurePreserved:true,lateBitmapsClosed:true,closedWithoutGpuResources:true};
      });
    } catch (error) {
      cases.push({ id: 'exact-proposal-glb-shape-entry-and-frame', status: 'FAIL', error: String(error.stack ?? error) });
    }
  } catch (error) {
    errors.push(String(error.stack ?? error));
  } finally {
    writeFileSync(out + '/shape.png', (await win.webContents.capturePage()).toPNG());
    writeFileSync(out + '/dom.txt', await js('document.body.innerText'));
    const status = errors.length || [...cases,...interactionCases].some(item => item.status !== 'PASS') ? 'FAIL' : 'PASS';
    writeFileSync(out + '/ui-result.json', JSON.stringify({ status, cases, interactionCases, errors, versions: process.versions, qualification: 'NOT_RUN', fullShapeAcceptance: false }, null, 2));
    win.destroy();
    app.exit(status === 'PASS' ? 0 : 1);
  }
}
app.on('browser-window-created', (_event, window) => {
  win = window;
  win.webContents.once('did-finish-load', () => { win.showInactive(); void probe(); });
});
await import(pathToFileURL(appRoot + '/dist/electron/main/main.js').href);
