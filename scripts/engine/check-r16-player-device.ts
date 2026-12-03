import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import type { NativeAudioPayloadV2 } from '../../studio/contracts/native-audio-v2.ts';

const useHost = process.argv.includes('--host');
const usePort = process.argv.includes('--port') || useHost;
const gateName = useHost
  ? 'player-audio-host'
  : usePort
    ? 'player-audio-port'
    : 'player-device';
const base = resolve('artifacts/engine-functional/r16-' + gateName);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  root = join(out, 'project'),
  capture = join(out, 'capture'),
  files: string[] = [];
mkdirSync(join(root, 'assets'), { recursive: true });
const fixture = JSON.parse(
  readFileSync('fixtures/engine/runtime/audio2-player-reference.json', 'utf8'),
) as {
  waves: Record<string, string>;
  steps: Array<{ expected: NativeAudioPayloadV2 }>;
};
for (const [path, data] of Object.entries(fixture.waves)) {
  assert(path.startsWith('assets/') && !path.includes('..'));
  const dest = join(root, path);
  writeFileSync(dest, Buffer.from(data, 'base64'));
  files.push(dest);
}
const { version: _version, resources, ...payload } = fixture.steps[0]!.expected;
const request = {
  packet: {
    ...payload,
    version: 'native-audio-presentation/2',
    session: 'session:device-probe',
    execution: 'device-probe',
    revision: 0,
    tick: 1,
    reset: true,
  },
  resources,
};
const requestPath = join(out, 'request.json');
writeFileSync(requestPath, JSON.stringify(request));
files.push(requestPath);
type Stage = {
  name: string;
  firstSample: number;
  lastSample: number;
  device: { generation: number; status: string };
};
type Report = {
  requestPort: boolean;
  hostAdapter: boolean;
  inventory: { devices: Array<{ id: string; label: string }> };
  activated: { generation: number };
  recovered: { generation: number };
  closed: { status: string };
  stages: Stage[];
  loopbackChannels: number;
  loopbackSampleRate: number;
  beforeClose: { voices: number; decodes: number; residentBytes: number };
  afterCloseResidentBytes: number;
};
let report: Report | undefined;
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  gateName,
  'ACTUAL_INTERNAL_WASAPI_OWNER_LOOPBACK_NOT_NORMAL_HOST_QUALIFICATION',
  [
    {
      id: 'actual-selected-endpoint-and-same-endpoint-recovery',
      run() {
        const args = [
          '--inspect-audio-device-v2-stdin',
          root,
          '--audio-device-output',
          capture,
        ];
        if (usePort) args.push('--audio-device-port');
        if (useHost) args.push('--audio-app-host');
        const run = spawnSync('target/debug/ai-game-player.exe', args, {
          input: JSON.stringify(request),
          encoding: 'utf8',
          windowsHide: true,
          timeout: 30000,
          maxBuffer: 8 * 1024 * 1024,
        });
        const log = join(out, 'process.json');
        writeFileSync(
          log,
          JSON.stringify(
            {
              args,
              status: run.status,
              error: run.error?.message,
              stdout: run.stdout,
              stderr: run.stderr,
            },
            null,
            2,
          ),
        );
        files.push(log);
        for (const file of ['loopback.f32le', 'callbacks.json'])
          if (existsSync(join(capture, file))) files.push(join(capture, file));
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert(!run.error);
        report = JSON.parse(run.stdout) as Report;
        assert.equal(report.requestPort, usePort);
        assert.equal(report.hostAdapter, useHost);
        assert.equal(report.activated.generation, 1);
        assert.equal(report.recovered.generation, 2);
        assert.equal(report.closed.status, 'closed');
        assert.deepEqual(report.beforeClose, {
          voices: 32,
          decodes: 4,
          residentBytes: 1536000,
        });
        assert.equal(report.afterCloseResidentBytes, 0);
        assert(report.inventory.devices.length > 0);
        assert(
          report.inventory.devices.every((d) =>
            /^audio-device:[0-9a-f]{32}$/u.test(d.id),
          ),
        );
        return {
          report,
          physicalEndpointCount: report.inventory.devices.length,
          distinctSwitch: 'NOT_RUN',
          deadlineAndQueuePort: usePort
            ? 'INTERNAL_PORT_SEPARATE_DEADLINE_TESTS'
            : 'NOT_IMPLEMENTED',
        };
      },
    },
    {
      id: 'endpoint-loopback-tone-pause-recovery-and-close',
      run() {
        assert(report, 'Actual endpoint process must succeed');
        const callback = JSON.parse(
          readFileSync(join(capture, 'callbacks.json'), 'utf8'),
        ) as {
          errors: unknown[];
          overrun: boolean;
          samples: number;
          callbacks: unknown[];
        };
        assert.deepEqual(callback.errors, []);
        assert.equal(callback.overrun, false);
        assert(callback.callbacks.length > 0);
        const bytes = readFileSync(join(capture, 'loopback.f32le'));
        assert.equal(bytes.length, callback.samples * 4);
        const floats = new Float32Array(
          bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ),
        );
        assert([...floats].every(Number.isFinite));
        const frequencies = [440, 660, 880, 1100];
        const bands = report.stages.map((stage) => {
          const channels = report!.loopbackChannels,
            rate = report!.loopbackSampleRate;
          assert.equal(stage.firstSample % channels, 0);
          assert.equal(stage.lastSample % channels, 0);
          const frames = (stage.lastSample - stage.firstSample) / channels;
          const amplitudes = frequencies.map((hz) => {
            if (!frames) return null;
            let re = 0,
              im = 0;
            for (let n = 0; n < frames; n++) {
              const value = floats[stage.firstSample + n * channels]!;
              const phase = (2 * Math.PI * hz * n) / rate;
              re += value * Math.cos(phase);
              im += value * Math.sin(phase);
            }
            return (2 * Math.hypot(re, im)) / frames;
          });
          return { name: stage.name, frames, amplitudes };
        });
        const result = {
          bands,
          frequencies,
          scope:
            'OS_ENDPOINT_SIGNAL_NOT_ACOUSTIC_SOUND_OR_FULL_FROZEN_QUALIFICATION',
          discontinuityFlags: 'NOT_EXPOSED_BY_CPAL',
        };
        const path = join(out, 'signal-analysis.json');
        writeFileSync(path, JSON.stringify(result, null, 2));
        files.push(path);
        for (const stage of bands)
          assert(
            stage.frames >= report.loopbackSampleRate * 0.15,
            stage.name + ' capture too short',
          );
        const first = bands.find((s) => s.name === 'playing-generation-1')!,
          second = bands.find((s) => s.name === 'playing-generation-2')!;
        for (let i = 0; i < 4; i++) {
          assert(
            first.amplitudes[i]! > 0.0001,
            `tone ${frequencies[i]} absent`,
          );
          assert(
            Math.abs(second.amplitudes[i]! / first.amplitudes[i]! - 1) < 0.15,
            'recovered tone gain',
          );
          for (const name of ['paused-initial', 'paused', 'closed']) {
            const quiet = bands.find((s) => s.name === name)!;
            assert(
              quiet.amplitudes[i]! < first.amplitudes[i]! * 0.05,
              'tone remains ' + name,
            );
          }
        }
        return result;
      },
    },
  ],
  [
    process.argv[1]!,
    'scripts/engine/evidence.ts',
    'docs/design/R16-DELIVERY-CONTRACT.json',
    ...nativeRuntimeEvidenceSources(),
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
