import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startStudioHostAttribution } from './studio-host-attribution.mjs';
import { runEngineGate } from '../engine/evidence.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-host-attribution-preflight-'));
await runEngineGate('N08', 'engine-product-development/1', 'studio-host-attribution', 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY', [
  { id: 'actual-inspector-and-controlled-event-loop-gap-with-sealed-profile', async run() {
    const observer = await startStudioHostAttribution(out);
    await new Promise(r => setTimeout(r, 20));
    const start = performance.now(); let value = 0;
    while (performance.now() - start < 55) value = Math.sin(value + 0.5);
    await new Promise(r => setTimeout(r, 20));
    const result = await observer.stop();
    assert.equal(result.status, 'COLLECTED_DIAGNOSTIC'); assert.equal(result.overflow, 0); assert(result.samples > 0);
    assert(result.records.some(r => r.kind === 'event-loop-gap' && r.durationMs >= 50));
    const profile = JSON.parse(readFileSync(join(out, 'cpu-profile.json'), 'utf8'));
    assert(profile.samples.length === result.samples && profile.nodes.length > 0 && profile.endTime > profile.startTime);
    assert(result.clock.stopAfter >= result.clock.stopBefore && result.clock.startAfter >= result.clock.startBefore);
    await assert.rejects(observer.stop(), /HOST_ATTRIBUTION_ALREADY_STOPPED/u);
    return { output: out, samples: result.samples, controlledGap: true, value, qualification: 'NOT_RUN' };
  } },
], [process.argv[1], process.execPath, 'scripts/engine-product/studio-host-attribution.mjs', 'docs/development/contracts/N08-STUDIO-OVERLOAD-ATTRIBUTION.md'],
() => ['cpu-profile.json', 'host-attribution.json'].map(n => join(out, n)));
