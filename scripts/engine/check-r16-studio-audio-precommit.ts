import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const paths = process.argv.slice(2);
assert.equal(
  paths.length,
  3,
  'Pass public journey source, packet observer and current mixed lifecycle build receipts',
);
const receipts = paths.map((path, index) => {
  const receipt = JSON.parse(readFileSync(path, 'utf8'));
  if (index === 2) assert.equal(receipt.cases[0].status, 'PASS');
  else assert.equal(receipt.status, 'PASS');
  assert.deepEqual(receipt.changedInputs, []);
  for (const [p, hash] of Object.entries({
    ...receipt.hashes,
    ...receipt.artifactHashes,
  }))
    assert.equal(hashFile(p), hash, p);
  return receipt;
});
mkdirSync('artifacts/engine-functional/r16-studio-audio-precommit', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-studio-audio-precommit/run-'),
);
const root = join(out, 'project'),
  appRoot = join(out, 'app');
const buildRoot = join(
  dirname(receipts[2].cases[0].details.receipt),
  'app/dist/electron',
);
cpSync(receipts[0].cases[0].details.root, root, { recursive: true });
mkdirSync(join(appRoot, 'dist'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(buildRoot, join(appRoot, 'dist/electron'), 'junction');
const observer = join(
  receipts[1].cases[0].details.root,
  'target/debug/r16-wasapi-packet-observer.exe',
);
const probe = resolve('scripts/engine/r16-studio-audio-precommit-probe.mjs');
const bridgeScript = resolve('scripts/engine/r16-qpc-utc-bridge.py');
const config = join(out, 'config.json');
writeFileSync(
  config,
  JSON.stringify({ out, root, appRoot, observer, bridgeScript }, null, 2),
);
const electron = createRequire(import.meta.url)('electron') as string;
const files = [config];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'studio-audio-precommit-capture',
  'ORDINARY_STUDIO_PREWRITE_BOUND_CAPTURE_NOT_FULL_QUALIFICATION',
  [
    {
      id: 'actual-complete-Workbench-SDK-700ticks-96starts-96stops-and-raw-endpoint',
      async run() {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const child = spawn(electron, [probe, config], {
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (x) => {
          stdout += x;
        });
        child.stderr.on('data', (x) => {
          stderr += x;
        });
        const timeout = setTimeout(() => child.kill(), 90000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.once('close', yes);
          child.once('error', no);
        }).finally(() => clearTimeout(timeout));
        writeFileSync(
          join(out, 'process.json'),
          JSON.stringify(
            { command: [electron, probe, config], exit, stdout, stderr },
            null,
            2,
          ),
        );
        files.push(
          ...readdirSync(out, { withFileTypes: true })
            .filter((e) => e.isFile())
            .map((e) => join(out, e.name)),
        );
        if (existsSync(join(out, 'loopback')))
          files.push(
            ...readdirSync(join(out, 'loopback')).map((n) =>
              join(out, 'loopback', n),
            ),
          );
        assert(existsSync(join(out, 'result.json')), stdout + stderr);
        const result = JSON.parse(
          readFileSync(join(out, 'result.json'), 'utf8'),
        );
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'CAPTURED_NOT_QUALIFIED');
        assert(result.lastTick >= 700);
        assert.equal(result.final.starts, 96);
        assert.equal(result.final.stops, 96);
        const observed = JSON.parse(readFileSync(join(out, 'native-precommit.json'), 'utf8'));
        assert.equal(observed.length, 1);
        assert(observed[0].closed && !observed[0].overflow);
        assert.deepEqual(observed[0].errors, []);
        assert.equal(observed[0].requests.length, observed[0].replies.length);
        assert(observed[0].requests.length >= 700);
        const raw = JSON.parse(
          readFileSync(join(out, 'loopback/capture.json'), 'utf8'),
        );
        assert.deepEqual(raw.errors, []);
        assert.equal(raw.overrun, false);
        return {
          destination: out,
          lastTick: result.lastTick,
          starts: result.final.starts,
          stops: result.final.stops,
          packets: raw.packets.length,
          samples: raw.samples,
          scope:
            'Actual publication clocks/source lifecycle and raw endpoint capture; numerical analysis separate. No performance qualification.',
        };
      },
    },
  ],
  [
    ...new Set([
      process.argv[1]!,
      ...paths,
      probe,
      'scripts/engine/r16-native-precommit-observer.mjs',
      'scripts/engine/r16-studio-audio-journey-probe.mjs',
      'scripts/engine/check-r16-studio-audio-journey.ts',
      'docs/testing/R16-STUDIO-AUDIO-PRECOMMIT-BOUND.json',
      bridgeScript,
      electron,
      config,
      'docs/testing/R16-STUDIO-AUDIO-JOURNEY.json',
      ...receipts.flatMap((r) => [
        ...Object.keys(r.hashes),
        ...Object.keys(r.artifactHashes),
      ]),
    ]),
  ],
  () => [...new Set(files)],
);
