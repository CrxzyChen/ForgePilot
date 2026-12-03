import assert from 'node:assert/strict';
import {cpSync, mkdtempSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRenderEncoder} from '../../studio/presentation/native-render-bridge.ts';
const out = mkdtempSync(resolve('artifacts/engine-product/N08/worker-render-fields-inspection-'));
const root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-OumiAu/fixture/mixed'), root, {recursive:true});
const session = await NativeProjectSession.open(root, resolve('target/debug/game-runtime.exe'), {render:true, seed:1801, componentObservation:'presentation-audio2-components/1'});
const rows = [], encoder = new NativeRenderEncoder();
try {
  let previous = session.renderSnapshot(0, 0).payload;
  encoder.encode(previous);
  for (let tick = 1; tick <= 136; tick++) {
    const reply = await session.advanceForHost([[]]);
    assert.equal(reply.summary.failure, null);
    const next = session.renderSnapshot(0, 0).payload, patch = encoder.encode(next);
    const row = {tick, changed:0, fields:0, identicalFields:0, equalButNewFields:0, identicalObjectBytes:0, equalButNewObjectBytes:0, keys:{}};
    for (const kind of ['cameras','drawables','lights','resources']) {
      const old = new Map(previous[kind].map(v=>[v.id,v]));
      for (const entry of patch[kind].changed) {
        row.changed++;
        const before = old.get(entry.id);
        if (!before) continue;
        for (const [key,value] of Object.entries(entry)) {
          row.fields++;
          const same = Object.is(value,before[key]);
          const equal = !same && JSON.stringify(value) === JSON.stringify(before[key]);
          if (same) row.identicalFields++;
          if (equal) row.equalButNewFields++;
          if (value && typeof value === 'object' && (same || equal)) {
            row[same ? 'identicalObjectBytes' : 'equalButNewObjectBytes'] += Buffer.byteLength(JSON.stringify(value));
            const label = `${kind}.${key}.${same?'identical':'equalNew'}`;
            row.keys[label] = (row.keys[label]??0)+1;
          }
        }
      }
    }
    assert.equal(session.tick,tick);
    rows.push(row); previous = next;
  }
} finally {await session.close();}
const path = join(out,'result.json');
writeFileSync(path,JSON.stringify({identity:'n08-worker-render-fields-inspection/1',qualification:'DIAGNOSTIC_ONLY',rows},null,2));
console.log(JSON.stringify({path,first:rows[0],firstChanged:rows.find(r=>r.changed>0),last:rows.at(-1)}));
