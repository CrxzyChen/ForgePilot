import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const parentPath=resolve(process.argv[2]),parent=JSON.parse(readFileSync(parentPath,'utf8'));
for(const[p,h]of Object.entries({...parent.sourceHashes,...parent.artifactHashes,...parent.projectHashes}))assert.equal(hashFile(p),h,p);
const contract=resolve('docs/development/contracts/N08-INPUT-CAPTURE-PAGE.json'),out=mkdtempSync(resolve('artifacts/engine-product/N08/input-capture-page-prepared-')),entry=join(out,'main.mjs');
writeFileSync(entry,`import {BrowserWindow} from 'electron';
globalThis.__n08CapturePagePixel=async rect=>{
 if(!rect||Object.keys(rect).sort().join(',')!=='height,width,x,y'||rect.width!==1||rect.height!==1||!Number.isSafeInteger(rect.x)||!Number.isSafeInteger(rect.y))throw Error('N08_PIXEL_RECTANGLE');
 const windows=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed());if(windows.length!==1)throw Error('N08_PIXEL_WINDOW');const w=windows[0],[width,height]=w.getContentSize();if(rect.x<0||rect.y<0||rect.x>=width||rect.y>=height)throw Error('N08_PIXEL_BOUNDS');
 const image=await w.webContents.capturePage(rect);const size=image.getSize();if(image.isEmpty()||size.width!==1||size.height!==1)throw Error('N08_PIXEL_IMAGE');const png=image.toPNG();if(png.byteLength>65536)throw Error('N08_PIXEL_BYTES');return{data:png.toString('base64')};
};
await import(${JSON.stringify(pathToFileURL(parent.entry).href)});
`);
const p={...parent,entry,sourceHashes:{...parent.sourceHashes,[parentPath]:hashFile(parentPath),[import.meta.filename]:hashFile(import.meta.filename),[contract]:hashFile(contract)},artifactHashes:{...parent.artifactHashes,[entry]:hashFile(entry)}};writeFileSync(join(out,'prepared.json'),JSON.stringify(p,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
