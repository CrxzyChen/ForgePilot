/** Read only the existing bounded observer in a verified owned live capture. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
const out = resolve(process.argv[2]);
const before = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8')); assert.equal(before.status, 'RUNNING');
const log = readFileSync(join(out, 'stderr.log'), 'utf8'), match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\//u.exec(log); assert(match);
const targets = await (await fetch(`http://127.0.0.1:${match[1]}/json`)).json();
const target = targets.find(t => t.type === 'page' && t.url.startsWith('file:')); assert(target);
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((yes, no) => { ws.addEventListener('open', yes, { once: true }); ws.addEventListener('error', no, { once: true }); });
let serial = 0; const pending = new Map();
ws.addEventListener('message', e => { const r = JSON.parse(e.data), p = pending.get(r.id); if (!p) return; pending.delete(r.id); clearTimeout(p.timer); if(r.error)p.reject(Error(JSON.stringify(r.error)));else p.resolve(r.result); });
function call(method, params) { return new Promise((resolve, reject) => { const id = ++serial, timer = setTimeout(() => reject(Error('LIVE_READ_TIMEOUT')), 10000); pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params })); }); }
try {
  const r = await call('Runtime.evaluate', { expression: `(()=>{const v=document.querySelector('.game-runtime-editor > .engine-viewport'),c=v?.querySelector('.engine-viewport-webgl'),s=v?.querySelector('.engine-model-resource-status');return{at:performance.now(),tick:window.__n08Tick,runtimeStatus:window.__n08RuntimeStatus,draws:window.__n08Draws.report(),canvas:c?{...c.dataset}:null,status:s?.textContent?.slice(0,8192)??null,visibility:document.visibilityState}})()`, returnByValue: true });
  assert(!r.exceptionDetails); const result = { identity: 'n08-live-engine-profile-read/1', status: 'OBSERVED_NOT_QUALIFIED', source: import.meta.filename, sourceSha256: hashFile(import.meta.filename), capturePid: before.pid, page: target.id, observation: r.result.value,
    scope: 'Single read of existing bounded observer and DOM status during current mixed capture. No profiler, retry, mutation or source edit; read overhead is not subtracted. Not performance qualification.' };
  const path = join(out, 'live-inspection.json'); writeFileSync(path, JSON.stringify(result, null, 2), { flag: 'wx' });
  const o = result.observation; console.log(JSON.stringify({ path, tick: o.tick, status: o.status, canvas: o.canvas, draws: { status: o.draws.status, attempts: o.draws.attempts, pending: o.draws.pending, failed: o.draws.failedDraws, completed: o.draws.frames.length } }));
} finally { ws.close(); }
