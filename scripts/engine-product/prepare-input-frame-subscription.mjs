import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const parentPath = resolve(process.argv[2]), parent = JSON.parse(readFileSync(parentPath, 'utf8'));
for (const [p, h] of Object.entries({ ...parent.sourceHashes, ...parent.artifactHashes, ...parent.projectHashes })) assert.equal(hashFile(p), h, p);
const contract = resolve('docs/development/contracts/N08-INPUT-FRAME-SUBSCRIPTION.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/input-frame-subscription-prepared-')), entry = join(out, 'main.mjs');
writeFileSync(entry, `import {BrowserWindow} from 'electron';
let owner, pending, serial=0, callbacks=0;
const close=()=>{if(owner&&!owner.isDestroyed())owner.webContents.endFrameSubscription();owner=undefined;if(pending){clearTimeout(pending.timer);pending.reject(Error('N08_FRAME_RETIRED'));pending=undefined;}};
globalThis.__n08FrameObserverReport=()=>({callbacks,serial,pending:!!pending,active:!!owner});
globalThis.__n08CapturePagePixel=async rect=>{
 if(!rect||Object.keys(rect).sort().join(',')!=='height,width,x,y'||rect.width!==1||rect.height!==1||!Number.isSafeInteger(rect.x)||!Number.isSafeInteger(rect.y))throw Error('N08_PIXEL_RECTANGLE');
 const windows=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed());if(windows.length!==1)throw Error('N08_PIXEL_WINDOW');const w=windows[0],[width,height]=w.getContentSize();if(rect.x<0||rect.y<0||rect.x>=width||rect.y>=height)throw Error('N08_PIXEL_BOUNDS');
 if(pending)throw Error('N08_FRAME_REQUEST_OVERLAP');if(owner&&owner!==w)throw Error('N08_FRAME_OWNER_CHANGED');
 const request=new Promise((resolve,reject)=>{const own=++serial;pending={rect,resolve,reject,own,timer:setTimeout(()=>{if(pending?.own===own){pending=undefined;reject(Error('N08_FRAME_TIMEOUT'));close();}},5000)};});
 if(!owner){owner=w;w.once('closed',close);w.webContents.beginFrameSubscription(false,image=>{callbacks++;const row=pending;if(!row)return;pending=undefined;clearTimeout(row.timer);try{const size=image.getSize();if(image.isEmpty()||size.width!==width||size.height!==height||image.getScaleFactors().some(s=>s!==1))throw Error('N08_FRAME_GEOMETRY');const pixel=image.crop(row.rect),png=pixel.toPNG();if(pixel.getSize().width!==1||pixel.getSize().height!==1||png.byteLength>65536)throw Error('N08_FRAME_PIXEL');row.resolve({data:png.toString('base64')});}catch(error){row.reject(error);close();}});}
 return request;
};
await import(${JSON.stringify(pathToFileURL(parent.entry).href)});
`);
const p = { ...parent, entry, sourceHashes: { ...parent.sourceHashes, [parentPath]: hashFile(parentPath), [import.meta.filename]: hashFile(import.meta.filename), [contract]: hashFile(contract) }, artifactHashes: { ...parent.artifactHashes, [entry]: hashFile(entry) } };
writeFileSync(join(out, 'prepared.json'), JSON.stringify(p, null, 2));
console.log(JSON.stringify({ prepared: join(out, 'prepared.json') }));
