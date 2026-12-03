/** Sample the owned desktop surface without requesting per-frame page screenshots. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const source = resolve('scripts/engine-product/check-studio-shell-continuity.mjs');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/desktop-continuity-method-'));
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
replace('const body = `', 'prefix += '+JSON.stringify("import {openDesktopPixelProbe} from "+JSON.stringify(pathToFileURL(resolve('scripts/engine-product/desktop-pixel-probe.mjs')).href)+";\n")+';\nconst body = `');
replace("const wrapper=join(out,'observe-main.mjs');", "let desktopProbe;\nconst wrapper=join(out,'observe-main.mjs');");
replace("state.initial=await evaluate('window.__shellObserve()');state.phases=[];", `state.initial=await evaluate('window.__shellObserve()');state.phases=[];
 desktopProbe=await openDesktopPixelProbe(read(join(out,'startup.json')).pid,p.electron,join(out,'desktop-probe-stderr.log'));state.desktopProbe=desktopProbe.identity;
 const points=[{x:20,y:15},{x:1000,y:15},{x:20,y:400},{x:1800,y:300}];state.desktopPoints=[];
 for(const point of points){const image=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:{...point,width:1,height:1,scale:1}});const raw=await png.default(Buffer.from(image.data,'base64')).removeAlpha().raw().toBuffer();const expected=Array.from(raw);const attempts=[];let matched=false;for(let attempt=0;attempt<20;attempt++){const actual=await desktopProbe.capture({...point,width:1,height:1});attempts.push(actual.desktop);if(JSON.stringify(actual.desktop.rgb)===JSON.stringify(expected)){matched=true;break;}await delay(100);}state.desktopPoints.push({...point,expected,attempts});assert(matched,'DESKTOP_COLD_CALIBRATION');}
 state.context=await evaluate('document.querySelector(".engine-viewport-webgl")?.getContext("webgl2")?.getContextAttributes()??null');`);
const first = code.indexOf('   const hashes=[],pictures=[];'), last = code.indexOf('   rows.push({time:performance.now()', first);
assert(first > 0 && last > first);
replace(code.slice(first, last), `   const pixels=[];for(const point of state.desktopPoints){const sample=await desktopProbe.capture({x:point.x,y:point.y,width:1,height:1});pixels.push(sample.desktop);}
   const hashes=pixels.map(p=>p.rgb.join(','));const differs=pixels.some((p,i)=>JSON.stringify(p.rgb)!==JSON.stringify(state.desktopPoints[i].expected));
   const pixelFile=join(out,'desktop-samples.jsonl');appendFileSync(pixelFile,JSON.stringify({phase,index:i,dom,pixels,differs})+String.fromCharCode(10));
`);
replace("rows.push({time:performance.now(),hashes,differs,tick:await evaluate('window.__n08Tick??0')});await delay(100);", "rows.push({time:performance.now(),hashes,differs,tick:await evaluate('window.__n08Tick??0')});await delay(8);");
replace("await sample('running',80)", "await sample('running',400)");
replace("state.processesRunning=snapshot();", "state.processesRunning=snapshot();state.context=await evaluate('document.querySelector(\".game-runtime-editor .engine-viewport-webgl\").getContext(\"webgl2\").getContextAttributes()');");
replace("assert(state.phases.every(p=>p.differences===0),'STATIC_SHELL_PIXELS_CHANGED');", "state.desktopDifferences=state.phases.reduce((n,p)=>n+p.differences,0);artifacts.push(join(out,'desktop-samples.jsonl'));state.desktopRetirement=await desktopProbe.close();desktopProbe=undefined;assert.deepEqual(state.desktopRetirement.exit,{code:0,signal:null});");
replace('finally{if(!normal&&cdp', 'finally{if(desktopProbe){state.desktopRetirement=await desktopProbe.close();desktopProbe=undefined;}if(!normal&&cdp');
replace("state.scope='Sampled composed shell continuity; not physical scanout or every presented frame, and not input performance qualification';", "state.scope='Ownership- and occlusion-checked desktop GDI shell pixels with cold composed-pixel calibration; not physical scanout or every presented frame, not input performance qualification';");
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, pre, _q, path) => pre + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const generated = join(out, 'check.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'method.json'), JSON.stringify({ source, sourceSha256: hashFile(source), generated, generatedSha256: hashFile(generated), edits, helper: resolve('scripts/engine-product/owned-desktop-pixel.py'), helperSha256: hashFile('scripts/engine-product/owned-desktop-pixel.py'), scope: 'Desktop continuity diagnostic only' }, null, 2));
await import(pathToFileURL(generated).href);
