import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rustInputs } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-player-lifecycle-observation');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const artifacts: string[] = [];
await runEngineGate('R16', 'r16-game-ui-audio/1',
  baseline ? 'player-lifecycle-observation-baseline' : 'player-lifecycle-observation',
  baseline ? 'BASELINE' : 'BOUNDED_AUDIO_CURSOR_CAPACITY_NOT_LIFECYCLE_ACCEPTANCE', [{
    id: 'bounded-audio-recorder-thirty-lifetimes',
    run() {
      const args = ['test', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player', 'r16_audio_cursor_trace_capacity_', '--', '--test-threads=1', '--nocapture'];
      const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 8 * 1024 * 1024 });
      const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (ok|FAILED)$/gm)].map(m => ({ name: m[1], status: m[2] }));
      const path = join(out, 'cargo.json');
      writeFileSync(path, JSON.stringify({ command: ['cargo', ...args], exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr, cases }, null, 2));
      artifacts.push(path);
      assert(!child.error, child.error?.message);
      assert.equal(cases.length, 1, child.stdout + child.stderr);
      assert.equal(child.status, 0, child.stdout + child.stderr);
      assert(cases.every(c => c.status === 'ok'));
      return { receipt: path, cases, count: 1, skips: 0 };
    },
  }], [process.argv[1]!, 'docs/testing/R16-PLAYER-LIFECYCLE-OBSERVATION.json', ...rustInputs()], () => artifacts);
