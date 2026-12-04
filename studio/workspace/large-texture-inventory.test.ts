import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { StudioGameBuildService } from './studio-game-build-service.ts';

void test('only the extended digest inventory can exceed the ordinary build report budget', t => {
  const root = mkdtempSync(join(tmpdir(), 'build-inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, '.aigame/local/builds');
  mkdirSync(folder, { recursive: true });
  const files: Record<string, string> = {};
  for (let i = 0; i < 3200; i++) files['game/assets/neutral-texture-' + i] = 'a'.repeat(64);
  const report = { files, fileCount: Object.keys(files).length + 1 };
  const service = new StudioGameBuildService({projectRoot: root, engineVersion: 'test', runtimeExecutablePath: process.execPath});
  function read(value: object) {
    writeFileSync(join(folder, 'development.json'), JSON.stringify(value));
    return service.readReport('development');
  }
  assert.throws(() => read(report), {code: 'BUILD_REPORT_BUDGET_EXCEEDED'});
  const expanded = { ...report, inventoryVersion: 'build-file-inventory/2' };
  assert.deepEqual(read(expanded).files, files);
  assert.throws(() => read({...expanded, engineVersion: 'v'.repeat(256 * 1024)}), {code: 'BUILD_REPORT_BUDGET_EXCEEDED'});
  assert.throws(() => read({...expanded, fileCount: 0}), {code: 'BUILD_REPORT_INVALID'});
  assert.throws(() => read({...expanded, files: {file: 'invalid'}, fileCount: 2}), {code: 'BUILD_REPORT_INVALID'});
  assert.throws(() => read({...expanded, files: {file: 'a'.repeat(1024 * 1024)}}), {code: 'BUILD_REPORT_BUDGET_EXCEEDED'});
});
