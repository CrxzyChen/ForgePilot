import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { startAnimationImportInspection, importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
import { verifyModelQueryReceipt } from '../studio/model/model-query-receipt.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const output = mkdtempSync(resolve('artifacts/p52-reimport-background-'));
const root = join(output, 'project');
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
cpSync(fixture.root, root, {recursive: true, filter: p => !p.split(/[\\/]/).some(s => s === '.aigame' || s === '.git')});
const hash = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const read = (path: string) => readFileSync(join(root, path));
const descriptorPath = readdirSync(join(root, 'models/imports'), {recursive: true})
  .map(String).find(p => p.endsWith('animation.import.json'))!;
assert(descriptorPath);
const path = 'models/imports/' + descriptorPath.replaceAll('\\', '/');
const descriptor = JSON.parse(read(path).toString());
const modelPath = `models/animation-${hash(descriptor.meshResourceId)}.model.json`;
const model = JSON.parse(read(modelPath).toString());
const input = {
  sourcePath: descriptor.source.path, expectedSourceHash: descriptor.source.sha256,
  descriptorPath: path, expectedDescriptorHash: hash(read(path)),
  importId: descriptor.importId, animationId: descriptor.animationId,
  modelId: model.modelId, resourceId: descriptor.meshResourceId,
  name: model.name ?? 'Reimport test', ticksPerSecond: descriptor.ticksPerSecond,
  missingNormals: descriptor.missingNormals,
};
const registry = new StudioCommandRegistry({projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe')});
const command = 'animation.import.preview_reimport';
const snapshot = () => readdirSync(root, {recursive: true, withFileTypes: true})
  .filter(entry => entry.isFile() && !entry.parentPath.split(/[\\/]/).includes('.aigame'))
  .map(entry => {const p = join(entry.parentPath, entry.name); return [p, hash(readFileSync(p))];})
  .sort((a, b) => a[0].localeCompare(b[0]));
const before = snapshot();
const stages: string[] = [];
let pulses = 0;
const timer = setInterval(() => pulses++, 5);
try {
  const sync = registry.execute(command, input).data;
  const result = await registry.executeAsync(command, input, {onObservationProgress: s => stages.push(s)});
  assert.deepEqual(result.data, sync);
  assert.equal(result.changed, false);
  assert(pulses > 2 && stages.length >= 2);
  assert.deepEqual(callImportMcp(root, command, input), sync);
  await assert.rejects(registry.executeAsync(command, input, {signal: AbortSignal.abort()}), /cancelled/i);
  const abort = new AbortController();
  await assert.rejects(registry.executeAsync(command, input, {
    signal: abort.signal, onObservationProgress: () => abort.abort(),
  }), /cancelled/i);
  assert.equal(importedPreviewProcessCount(), 0);
  const receipt = await startAnimationImportInspection({kind: 'animation-inspect', mode: 'reimport',
    requestId: 'reimport-receipt', projectRoot: root,
    inspectorExecutable: resolve('target/debug/player.exe'), source: input}).result;
  await verifyModelQueryReceipt(root, receipt.guards);
  for (const required of [path, input.sourcePath, modelPath, 'assets/asset-manifest.json'])
    assert(receipt.guards.some(g => g.path === required), `Missing dependency: ${required}`);
  // Each read dependency must invalidate the result, including snapshot and live authoring files.
  for (const guard of receipt.guards.filter(g => g.sha256 !== null)) {
    const bytes = read(guard.path);
    writeFileSync(join(root, guard.path), Buffer.concat([bytes, Buffer.from(' ')]));
    try {await assert.rejects(verifyModelQueryReceipt(root, receipt.guards), /changed/i);}
    finally {writeFileSync(join(root, guard.path), bytes);}
  }
  assert.deepEqual(snapshot(), before);
  writeFileSync(join(output, 'result.json'), JSON.stringify({passed: true, root,
    parity: true, mcpParity: true, cancelled: true, noWrites: true, pulses, stages,
    guards: receipt.guards, everyReadDependencyInvalidatesReceipt: true}, null, 2));
  console.log(`PASS reimport background/MCP parity, cancellation, every dependency stale rejection and no writes: ${output}`);
} finally {clearInterval(timer); registry.dispose();}
