import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-window-capture-build');
mkdirSync(base, {recursive: true});
const out = mkdtempSync(join(base, 'run-'));
const root = 'scripts/engine/windows-capture-observer';
const binary = join(base, 'target/release/r16-owned-window-capture-dpi200.exe');
const raw = join(out, 'cargo.json');
await runEngineGate('R16', 'r16-game-ui-audio/1', 'window-capture-observer-dpi200-build', 'BOUNDED_EXTERNAL_WINDOW_OBSERVER_BUILD_NOT_CAPTURE_QUALIFICATION', [{
  id: 'offline-locked-Windows-Graphics-Capture-observer',
  run() {
    const args = ['build', '--offline', '--locked', '--release', '--bin', 'r16-owned-window-capture-dpi200', '--manifest-path', root+'/Cargo.toml', '--target-dir', join(base, 'target')];
    const result = spawnSync('cargo', args, {windowsHide: true, encoding: 'utf8', timeout: 180000, maxBuffer: 4*1024*1024});
    writeFileSync(raw, JSON.stringify({command: ['cargo', ...args], exit: result.status, error: result.error?.message, stdout: result.stdout, stderr: result.stderr}, null, 2));
    assert(!result.error, result.error?.message); assert.equal(result.status, 0, result.stdout+result.stderr);
    return {binary, sha256: hashFile(binary), raw, scope: 'External owned-window observer;ordinary Player/runtime unchanged'};
  },
}], [process.argv[1]!, root+'/Cargo.toml', root+'/Cargo.lock', root+'/src/main.rs', root+'/src/bin/r16-owned-window-capture-dpi200.rs', 'docs/testing/R16-PLAYER-COMPOSED-PERFORMANCE-DPI200.json', 'docs/testing/R16-PLAYER-COMPOSED-PERFORMANCE.json'], () => [raw, binary]);
