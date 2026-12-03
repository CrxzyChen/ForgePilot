import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const receiptPath = process.argv[2]!;
const prior = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(prior.status, 'PASS'); assert.deepEqual(prior.changedInputs, []);
for (const [p, h] of Object.entries({ ...prior.hashes, ...prior.artifactHashes })) assert.equal(hashFile(p), h, p);
const previous = prior.cases[0].details.destination;
const config = JSON.parse(readFileSync(join(previous, 'config.json'), 'utf8'));
const out = mkdtempSync(resolve('artifacts/engine-product/N06/audio-render-stall-'));
config.out = out; config.root = join(out, 'project');
cpSync(join(previous, 'project'), config.root, { recursive: true, filter: p => !p.split(/[\\/]/u).includes('.aigame') });
const configPath = join(out, 'config.json'); writeFileSync(configPath, JSON.stringify(config));
const original = 'scripts/engine/r16-studio-audio-journey-probe.mjs';
const probe = join(out, 'probe.mjs');
const source = readFileSync(original, 'utf8');
const insert = '    writeFileSync(\n      out + \'/workbench-ready.png\',';
assert.equal(source.split(insert).length, 2);
assert.equal(source.split('window.__journey={').length, 2);
writeFileSync(probe, source.replace('window.__journey={', `window.__journey={stall:()=>{
  const state=()=>({starts,stops,decodes,lastTick,contextTime:contexts.at(-1).currentTime,clock:now()});
  const before=state(),begin=performance.now();while(performance.now()-begin<400){}
  return{before,after:state(),elapsedMs:performance.now()-begin};},`).replace(insert, `    report.renderStall=await js('window.__journey.stall()');
    assert(report.renderStall.before.lastTick>0&&report.renderStall.before.lastTick<100);
    for(const s of [report.renderStall.before,report.renderStall.after]){assert.equal(s.starts,32);assert.equal(s.stops,0);assert.equal(s.decodes,4);}
    assert(report.renderStall.after.contextTime-report.renderStall.before.contextTime>=.35);
${insert}`));
const electron = createRequire(import.meta.url)('electron') as string;
const all = (p: string) => readdirSync(p, {recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
await runEngineGate('N06','engine-audio-render-stall/2','audio-render-stall','ORDINARY_STUDIO_RENDERER_STALL_ACTUAL_ENDPOINT_RAW_CAPTURE', [{
  id:'ordinary-renderer-400ms-stall-device-clock-and-no-source-restart', async run() {
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const child=spawn(electron,[probe,configPath],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
    const timer=setTimeout(()=>child.kill(),90000);
    const exit=await new Promise<number|null>((yes,no)=>{child.once('close',yes);child.once('error',no)}).finally(()=>clearTimeout(timer));
    writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));
    const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));
    assert.equal(exit,0,JSON.stringify({error:result.error,failureState:result.failureState}));
    assert.equal(result.status,'CAPTURED_NOT_QUALIFIED');assert(result.lastTick>=700);
    assert.equal(result.final.starts,96);assert.equal(result.final.stops,96);assert.equal(result.final.decodes,4);
    assert(result.renderStall.elapsedMs>=400);assert.deepEqual(result.errors,[]);
    return {destination:out,renderStall:result.renderStall,lastTick:result.lastTick,starts:96,stops:96};
  },
}], [...new Set([import.meta.filename,original,probe,configPath,electron,receiptPath,
  'docs/development/contracts/N06-AUDIO-RENDER-STALL.md',...Object.keys(prior.hashes),...Object.keys(prior.artifactHashes)])],()=>all(out).filter(p=>!p.startsWith(config.root)));
