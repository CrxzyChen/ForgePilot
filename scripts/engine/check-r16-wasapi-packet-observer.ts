import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const root = baseline ? undefined : resolve(process.argv[2]!);
if (root)
  assert(
    !existsSync(join(root, 'build.json')),
    'Use a fresh prepared root; preserve previous build/capture evidence.',
  );
const old =
  'artifacts/engine-functional/r16-ordinary-audio2-loopback/run-JHkMhg/ordinary-audio-control-eof/loopback/observer-stdout.jsonl';
const provenance = root
  ? JSON.parse(readFileSync(join(root, 'source-provenance.json'), 'utf8'))
  : undefined;
const files: string[] = [];
const inputs = [
  process.argv[1]!,
  'docs/testing/R16-WASAPI-PACKET-OBSERVATION.json',
  'scripts/engine/prepare-r16-wasapi-packet-observer.py',
  'scripts/engine/wasapi-packet-observer.rs',
  'scripts/engine/check-r16-wasapi-packet-observer.py',
];
if (root)
  inputs.push(
    join(root, 'source-provenance.json'),
    ...Object.keys(provenance.installed),
    join(root, 'src/main.rs'),
    join(root, 'Cargo.toml'),
    ...Object.keys(provenance.modifiedCopy).map((p) => join(root, 'cpal', p)),
  );
else inputs.push(old);
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  baseline ? 'wasapi-packet-observer-baseline' : 'wasapi-packet-observer',
  baseline
    ? 'BASELINE'
    : 'MEASUREMENT_PACKET_METADATA_ONLY_NOT_GAME_QUALIFICATION',
  [
    {
      id: 'raw-WASAPI-packet-flags-positions-and-bounded-continuous-capture',
      run() {
        if (baseline) {
          const ready = JSON.parse(readFileSync(old, 'utf8').split('\n')[0]);
          assert.equal(
            ready.discontinuityFlags,
            'RAW_WASAPI_GETBUFFER',
            'Old real endpoint observer cannot measure discontinuities',
          );
          return ready;
        }
        assert(root && provenance);
        for (const [p, h] of Object.entries(provenance.installed))
          assert.equal(hashFile(p), h, p);
        for (const [p, h] of Object.entries(provenance.modifiedCopy))
          assert.equal(hashFile(join(root, 'cpal', p)), h, p);
        assert.equal(
          hashFile('scripts/engine/wasapi-packet-observer.rs'),
          provenance.observerSource,
        );
        const built = spawnSync(
          'cargo',
          ['build', '--offline', '--manifest-path', join(root, 'Cargo.toml')],
          { encoding: 'utf8', windowsHide: true, timeout: 180000 },
        );
        const buildPath = join(root, 'build.json');
        writeFileSync(
          buildPath,
          JSON.stringify(
            {
              status: built.status,
              error: built.error?.message,
              stdout: built.stdout,
              stderr: built.stderr,
            },
            null,
            2,
          ),
        );
        files.push(buildPath, join(root, 'Cargo.lock'));
        assert.equal(built.status, 0, built.stderr);
        const binary = join(
          root,
          'target/debug/r16-wasapi-packet-observer.exe',
        );
        files.push(binary);
        const destination = join(root, 'quiet-capture');
        const measured = spawnSync(
          'python',
          [
            'scripts/engine/check-r16-wasapi-packet-observer.py',
            binary,
            destination,
          ],
          { encoding: 'utf8', windowsHide: true, timeout: 45000 },
        );
        const processPath = join(root, 'measurement-process.json');
        writeFileSync(
          processPath,
          JSON.stringify(
            {
              status: measured.status,
              error: measured.error?.message,
              stdout: measured.stdout,
              stderr: measured.stderr,
            },
            null,
            2,
          ),
        );
        files.push(processPath);
        if (existsSync(destination))
          files.push(
            ...readdirSync(destination).map((p) => join(destination, p)),
          );
        assert.equal(measured.status, 0, measured.stdout + measured.stderr);
        const result = JSON.parse(
          readFileSync(join(destination, 'result.json'), 'utf8'),
        );
        assert.equal(result.status, 'PASS');
        for (const [p, h] of Object.entries(provenance.installed))
          assert.equal(hashFile(p), h, p);
        return {
          root,
          ready: result.ready,
          packets: result.packets,
          rms: result.rms,
          scope:
            'Observer quiet capture only; complete ordinary-host SDK journey and qualification remain NOT_RUN',
        };
      },
    },
  ],
  inputs,
  () => files,
);
