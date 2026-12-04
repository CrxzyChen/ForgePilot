import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const parent = resolve('artifacts/engine-authoring');
mkdirSync(parent, { recursive: true });
const run = mkdtempSync(join(parent, 'run-'));
console.log('Authoring regression output:', run);

function node(...args) {
  const child = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}

node('scripts/engine-product/vertical/generate.mjs', join(run, 'projects'));
node('scripts/check-n14-source-handoff.ts');
node('scripts/check-n17-engineering-quality.ts', '--current', join(run, 'handoff-audio.json'));
node('--experimental-test-module-mocks', '--test',
  'studio/workspace/scene-resource-save.test.ts',
  'studio/compiler/native-game-pause.test.ts',
  'studio/compiler/native-game-pause-composition.test.ts',
  'studio/capabilities/dynamic-behavior-discovery.test.ts',
  'studio/compiler/structured-game-progress.test.ts',
  'studio/compiler/native-save-evolution.test.ts',
  'studio/compiler/script-debug-compiler.test.ts',
  'studio/runtime-host/adapters/script-debug-transport.test.ts',
  'studio/runtime-host/debug-progress-writer.test.ts',
  'studio/runtime-host/debug-world-writer.test.ts',
  'studio/runtime-host/native-physics-save-regions.test.ts',
);
node('scripts/check-independent-asset-manager.ts', join(run, 'asset-library'));
