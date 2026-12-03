import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from './evidence.ts';

type Sample = {
  state: { before: number; after: number; size: number; cleared: boolean };
  dom: { documents: number; nodes: number; jsEventListeners: number };
  detached: { detachedNodes: unknown[] };
};
type Probe = {
  status: string;
  results: Array<{ mode: string; samples: Sample[] }>;
};
const baseline = process.argv.includes('--baseline');
const artifacts: string[] = [];
let result: Probe | undefined;
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  baseline ? 'viewport-image-retirement-baseline' : 'viewport-image-retirement',
  baseline ? 'BASELINE' : 'REAL_ELECTRON_NATIVE_IMAGE_OWNERSHIP_NOT_RSS',
  [
    {
      id: 'actual-production-cache-eight-batches-preserve-decode-and-callbacks',
      run() {
        const stdout = execFileSync(
          process.execPath,
          ['scripts/engine/probe-r16-image-retirement.mjs'],
          { encoding: 'utf8', windowsHide: true, timeout: 100000 },
        );
        const out = stdout.trim().split('\n').at(-1)!.trim();
        assert(
          out.startsWith(
            resolve('artifacts/engine-functional/r16-image-retirement-probe') +
              '\\',
          ),
        );
        artifacts.push(
          ...readdirSync(out)
            .filter((n) => /[.](json|mjs|ts)$/.test(n))
            .map((n) => join(out, n)),
        );
        result = JSON.parse(
          readFileSync(join(out, 'result.json'), 'utf8'),
        ) as Probe;
        assert.equal(result.status, 'OBSERVED');
        const arm = result.results.find((r) => r.mode === 'current')!;
        assert.equal(arm.samples.length, 8);
        for (const s of arm.samples) {
          assert.deepEqual(s.state, {
            size: 0,
            before: 5,
            after: 5,
            cleared: true,
          });
          assert.equal(s.dom.documents, 1);
          assert.equal(s.dom.jsEventListeners, 0);
        }
        return { out, cycles: 8, decodedImages: 40, qualification: 'NOT_RUN' };
      },
    },
    {
      id: 'zero-persistent-detached-images-and-stable-DOM-after-retirement',
      run() {
        assert(result, 'Actual Electron experiment required');
        const samples = result.results.find(
          (r) => r.mode === 'current',
        )!.samples;
        assert.deepEqual(
          samples.map((s) => s.detached.detachedNodes.length),
          Array(8).fill(0),
        );
        assert.deepEqual(
          samples.map((s) => s.dom.nodes),
          Array(8).fill(samples[0].dom.nodes),
        );
        return {
          detachedImages: 0,
          domNodes: samples[0].dom.nodes,
          diagnosticGc: true,
          RSSQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'original-P37-image-callback-rebind-retry-replacement-disposal',
      run() {
        return {
          stdout: execFileSync(
            process.execPath,
            ['scripts/check-p37-viewport-images.ts'],
            { encoding: 'utf8', windowsHide: true, timeout: 30000 },
          ),
        };
      },
    },
  ],
  [
    process.argv[1]!,
    'scripts/engine/probe-r16-image-retirement.mjs',
    'scripts/check-p37-viewport-images.ts',
    'studio/electron/renderer/viewport-image-cache.ts',
    'docs/testing/R16-VIEWPORT-IMAGE-RETIREMENT.json',
    createRequire(import.meta.url)('electron') as string,
  ],
  () => artifacts,
);
