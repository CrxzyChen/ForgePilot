import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
assert(process.argv[2], 'Pass completed normal-authoring evidence directory');
const project = resolve(process.argv[2], 'projects/normal'),
  evidence = mkdtempSync(resolve('artifacts/p43-normal-preview-worker-'));
const source = readFileSync(join(project, 'models/normal.model.json'), 'utf8'),
  material = readFileSync(
    join(project, 'assets/materials/normal.material.json'),
    'utf8',
  ),
  materialSources = new Map([
    [JSON.parse(material).materialId as string, material],
  ]);
const workers = readdirSync('dist/electron/renderer/assets').filter((name) =>
  /^model-preview\.worker-.*\.js$/.test(name),
);
assert.equal(workers.length, 1);
writeFileSync(
  join(evidence, 'input.json'),
  JSON.stringify({
    source,
    materialSources: [...materialSources],
    workerPath: resolve('dist/electron/renderer/assets', workers[0]),
  }),
);
const result = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/normal-worker-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(result.status, 0, result.stderr || String(result.error));
const reply = JSON.parse(readFileSync(join(evidence, 'reply.json'), 'utf8'));
assert.equal(reply.error, undefined);
assert.equal(reply.revision, 1);
assert.deepEqual(
  reply.geometry,
  buildModelArtifact(source, { materialSources }).geometry,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ result: 'passed', builtPreviewWorkerExact: true }, null, 2),
);
console.log(JSON.stringify({ result: 'passed', evidence }));
