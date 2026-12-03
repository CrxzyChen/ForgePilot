import { NativeUiPresentationResourcesV2 } from '../../studio/electron/renderer/native-ui-resources-v2.ts';
import { NativeUiGlyphCacheV2 } from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import { NativeUiViewV2 } from '../../studio/electron/renderer/native-ui-view-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';

const check = (ok, message) => { if (!ok) throw Error(message); };
const equal = (a, b, message) => check(JSON.stringify(a) === JSON.stringify(b), message);
const failure = async (promise, message) => {
  let caught;
  try { await promise; } catch (error) { caught = error; }
  check(caught?.message === message, 'Wrong failure: ' + caught?.message);
};
const cap = (owner, version) => {
  const value = owner.capacity;
  check(value?.version === version, 'MISSING_UI_LIFETIME_CAPACITY:' + version);
  return value;
};
const latch = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return { promise, release }; };
window.runCleanup = async (kind, fixture) => {
  const summary = { version: 'native-ui-view/2', token: fixture.publication.token,
    source: { source: 'ui/main.json', sha256: fixture.publication.documentSha256, bytes: 1 },
    nodes: fixture.publication.updates.map(({id,kind,text_style,image}) => ({id,kind,text_style,image})),
    font: NATIVE_UI_FONT_V2, images: [fixture.image], observeWork: false };
  const read = async id => {
    const font = id === summary.font.id;
    const bytes = new Uint8Array(await (await fetch(font ? './font.ttf' : './image.png')).arrayBuffer());
    return {token:summary.token,kind:font?'font':'image',mime:font?'font/ttf':'image/png',
      metadata:font?summary.font:{...fixture.image,id},bytes};
  };
  const checks = [];
  if (kind.startsWith('image-')) {
    if (kind === 'image-shared-allocation-and-retained-peaks') summary.images.push({...fixture.image,id:'image:alias'});
    const resources = new NativeUiPresentationResourcesV2(summary, read);
    const original = window.createImageBitmap, gate = latch(), entered = latch();
    let load, calls = 0, bitmapCloses = 0;
    window.createImageBitmap = async (...args) => {
      calls++; entered.release();
      if (kind !== 'image-shared-allocation-and-retained-peaks') await gate.promise;
      if (kind === 'image-decode-failure') throw Error('CONTROLLED_DECODE_FAILURE');
      const bitmap = await original(...args);
      const close = bitmap.close.bind(bitmap);
      bitmap.close = () => { bitmapCloses++; close(); };
      if (kind === 'image-wrong-dimensions') Object.defineProperty(bitmap, 'width', {value:17});
      return bitmap;
    };
    try {
      const initial = cap(resources, 'native-ui-image-capacity/1');
      equal(initial.peaks,{residentBytes:0,reservedBytes:0,chargedBytes:0,entries:0,decodeLanes:0},'Initial image maxima');
      load = resources.load();
      // Attach a rejection handler before controlled failures are released.
      void load.catch(() => {});
      if (kind !== 'image-shared-allocation-and-retained-peaks') {
        await entered.promise;
        const held = cap(resources, 'native-ui-image-capacity/1');
        equal(held.current,{residentBytes:0,reservedBytes:1024,entries:0,decodeLanes:1},'Pending decode ownership');
        equal(held.peaks,{residentBytes:0,reservedBytes:1024,chargedBytes:1024,entries:0,decodeLanes:1},'Admitted decode peak');
        if (kind === 'image-pending-decode-cancel') {
          resources.dispose();
          equal(resources.capacity.current, held.current, 'Logical close hides pending decode');
        }
        gate.release();
        await failure(load, kind === 'image-pending-decode-cancel' ? 'NATIVE_UI_VIEW_CLOSED' :
          kind === 'image-decode-failure' ? 'CONTROLLED_DECODE_FAILURE' : 'NATIVE_UI_IMAGE_DIMENSIONS');
        equal(resources.capacity.peaks, held.peaks, 'Failure erased admitted peak');
        equal(resources.capacity.current,{residentBytes:0,reservedBytes:0,entries:0,decodeLanes:0},'Failed decode did not settle');
        check(bitmapCloses === (kind === 'image-decode-failure' ? 0 : 1), 'Returned bitmap not closed');
        checks.push('pending reservation','failure/cancel peak retained','returned bitmap retirement');
      } else {
        await load;
        check(calls === 1 && resources.image('image:neutral') === resources.image('image:alias'), 'Image alias decoded twice');
        const ready = resources.capacity;
        equal(ready.peaks,{residentBytes:1024,reservedBytes:1024,chargedBytes:1024,entries:1,decodeLanes:1},'Shared image byte accounting');
        const changed = resources.capacity; changed.peaks.residentBytes=999; changed.limits.bytes=0;
        equal(resources.capacity,ready,'Image getter is not detached');
        resources.dispose();
        equal(resources.capacity.peaks,ready.peaks,'Image close erases maxima');
        check(bitmapCloses===1 && resources.work.images===0,'Alias retirement');
        checks.push('single allocation for aliases','exact bitmap charge','detached report','closed maxima retained');
      }
      return {kind,status:'PASS',checks,capacity:resources.capacity,calls,bitmapCloses};
    } finally { gate.release(); if(load) await load.catch(()=>{}); resources.dispose(); window.createImageBitmap=original; }
  }
  if (kind.startsWith('glyph-')) {
    const bytes = new Uint8Array(await (await fetch('./font.ttf')).arrayBuffer());
    const coverage = parseNativeUiFontCoverageV2(bytes);
    const face = await new FontFace('CapacityPinned',bytes).load();document.fonts.add(face);
    const cache = new NativeUiGlyphCacheV2('CapacityPinned',coverage);
    const fill = OffscreenCanvasRenderingContext2D.prototype.fillText;
    try {
      const initial = cap(cache,'native-ui-glyph-capacity/1');
      check(Object.values(initial.peaks).every(n=>n===0),'Initial glyph peaks');
      if(kind==='glyph-failed-raster-reservation') {
        OffscreenCanvasRenderingContext2D.prototype.fillText=function(){throw Error('CONTROLLED_RASTER_FAILURE');};
        await failure(Promise.resolve().then(()=>cache.prepare('国',{size:16,align:'left'},2)), 'CONTROLLED_RASTER_FAILURE');
        const c=cache.capacity;
        check(c.peaks.reservedBytes>0 && c.peaks.chargedBytes===c.peaks.reservedBytes && c.peaks.residentBytes===0 && c.peaks.entries===0,'Failed raster charge');
        check(c.current.reservedBytes===0 && cache.work.entries===0,'Failed raster cleanup');
        cache.dispose();equal(cache.capacity.peaks,c.peaks,'Raster failure close maxima');checks.push('failed raster admission','scratch retirement','close maxima');
      } else {
        const observed={bytes:0,entries:0,metricPairs:0};
        const prepare=text=>{const run=cache.prepare(text,{size:16,align:'left'},1);run.release();const w=cache.work;
          observed.bytes=Math.max(observed.bytes,w.bytes);observed.entries=Math.max(observed.entries,w.entries);observed.metricPairs=Math.max(observed.metricPairs,w.metricPairs);};
        const chars=[];for(let cp=0x4e00;cp<0xa000&&chars.length<2200;cp++)if(coverage.supports(cp)&&coverage.glyphId(cp))chars.push(String.fromCodePoint(cp));
        check(chars.length===2200,'Insufficient pinned glyph coverage');
        for(const ch of chars)prepare('中'+ch);
        check(cache.work.evictions>0 && observed.entries===2048 && observed.metricPairs===512,'Pressure bounds not exercised');
        const before=cache.capacity;
        check(before.peaks.residentBytes===observed.bytes && before.peaks.entries===observed.entries && before.peaks.metricPairs===observed.metricPairs,'Independent cache maxima');
        check(before.peaks.chargedBytes===before.peaks.residentBytes && before.peaks.reservedBytes>0,'Glyph transfer double counted');
        const hot=cache.work;for(let i=0;i<100;i++)prepare('中'+chars.at(-1));
        check(cache.work.rasterizations===hot.rasterizations,'Warm cache rerasterized');equal(cache.capacity,before,'Warm cache altered maxima');
        const borrowed=cache.capacity;borrowed.peaks.entries=0;equal(cache.capacity,before,'Glyph getter is not detached');
        cache.dispose();equal(cache.capacity.peaks,before.peaks,'Glyph close erases maxima');
        checks.push('2048-entry pressure','512-pair bound','independent byte maxima','warm reuse','detached report','closed maxima retained');
      }
      return {kind,status:'PASS',checks,capacity:cache.capacity};
    } finally {OffscreenCanvasRenderingContext2D.prototype.fillText=fill;cache.dispose();document.fonts.delete(face);}
  }
  let callback;
  const api={async nativeUiResource(_root,_token,id){return {ok:true,value:await read(id)};},
    async nativeUiFontVerification(){throw Error('Unexpected warm font');},
    async subscribeNativeUi(_root,_token,listener){callback=listener;return ()=>{};},
    async nativeUi(_root,name){if(name==='runtime.ui.snapshot')callback(fixture.publication);return {ok:true,value:{}};}};
  const view=new NativeUiViewV2(document.querySelector('#view'),'capacity-fixture',summary,{deliver(){},resetGameInput(){},failed(error){throw error;}},api);
  try {
    check(view.capacity?.resources?.version==='native-ui-image-capacity/1','MISSING_UI_VIEW_CAPACITY');
    await view.start();const ready=view.capacity;
    check(ready.glyphs.version==='native-ui-glyph-capacity/1' && ready.glyphs.peaks.entries>0 && ready.resources.peaks.residentBytes===1024,'Missing live view peaks');
    await view.dispose();equal(view.capacity.glyphs.peaks,ready.glyphs.peaks,'View lost glyph maxima');
    equal(view.capacity.resources.peaks,ready.resources.peaks,'View lost resource maxima');
    checks.push('ordinary view forwarding','live glyph/image maxima','closed forwarding');
    return {kind,status:'PASS',checks,capacity:view.capacity};
  } finally {await view.dispose();}
};
