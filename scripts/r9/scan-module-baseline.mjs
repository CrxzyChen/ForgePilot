import { scanModules, runtimeCycles } from './module-graph.mjs';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

import { createHash } from 'node:crypto';

const paths = execFileSync('rg', ['--files', 'studio'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter((p) => /\.(ts|tsx|js|mjs)$/.test(p))
  .map((p) => p.replaceAll('\\', '/'));
const files = new Map(
  paths.map((path) => [
    path,
    ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    ),
  ]),
);
const { edges, dynamicSites, unresolved } = scanModules(
  new Map(paths.map((path) => [path, readFileSync(path, 'utf8')])),
);
const cycles = runtimeCycles(paths, edges);
function literalCommands(path, predicate) {
  const result = new Set();
  function visit(node) {
    if (ts.isStringLiteral(node) && predicate(node.text)) result.add(node.text);
    ts.forEachChild(node, visit);
  }
  visit(files.get(path));
  return [...result].sort((a, b) => a.localeCompare(b));
}
const groups = {
  history: ['history.undo', 'history.redo'],
  changesets: literalCommands('studio/server/engine-mcp-server.ts', (text) =>
    /^change\.[a-z_]+$/.test(text),
  ),
  modelJobs: literalCommands(
    'studio/contracts/commands/model-job-schemas.ts',
    (text) => /^model\.build\.[a-z_]+$/.test(text),
  ),
  animationQueries: [],
  assetJobs: literalCommands('studio/commands/domains/asset-jobs.ts', (text) =>
    /^asset\.[a-z_]+$/.test(text),
  ),
};
const animation = files.get('studio/animation/animation-query-schemas.ts');
function findQueries(node) {
  if (
    ts.isVariableDeclaration(node) &&
    node.name.getText(animation) === 'ANIMATION_COMMAND_SCHEMAS' &&
    node.initializer &&
    ts.isObjectLiteralExpression(node.initializer)
  ) {
    groups.animationQueries = node.initializer.properties
      .map((p) => (p.name && ts.isStringLiteral(p.name) ? p.name.text : null))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  }
  ts.forEachChild(node, findQueries);
}
findQueries(animation);
groups.animationQueries.push(
  'animation.import.inspect',
  'animation.import.query',
  'animation.import.preview_reimport',
);
const report = {
  schemaVersion: '1.0.0',
  acceptanceId: 'P53-02',
  scope:
    'Studio TS-resolved imports/exports, aliases, literal dynamic import/require; runtime SCC excludes type-only edges. Computed and unresolved sites listed. No dead-code or process/IPC-path claim.',
  sources: Object.fromEntries(
    paths.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  ),
  commands: groups,
  cycles,
  edges,
  unresolved,
  dynamicSites,
};
const output = process.argv[2];
if (!output) throw new Error('Pass output JSON path');
writeFileSync(output, JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      output,
      files: paths.length,
      cycles: cycles.map((c) => c.members),
      commands: groups,
      dynamicSites: dynamicSites.length,
    },
    null,
    2,
  ),
);
