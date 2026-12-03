import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const roots = [
  'studio/workspace/source-control-reads.ts',
  'studio/workspace/changesets/review-revision.ts',
  'studio/workspace/changesets/index.ts',
  'studio/electron/workbench-change-review.ts',
  'studio/electron/workbench-review-flow.ts',
  'studio/electron/renderer/CompleteChangeReview.tsx',
  'scripts/check-studio-ui-contract.ts',
  'scripts/check-copilot-activity.ts',
  'studio/electron/global.d.ts',
  'studio/electron/renderer/vite-env.d.ts',
  'studio/contracts/commands/changesets.ts',
  'studio/workspace/changesets/preview-worker.ts',
  'studio/workspace/changesets/preview-executor.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/electron/contracts.ts',
  'studio/electron/preload.ts',
  'studio/electron/main.ts',
  'studio/electron/renderer/Workbench.tsx',
  'studio/electron/renderer/changeset-file-review.ts',
  'studio/contracts/changeset-resource-review.ts',
  'studio/workspace/binary-review-inspection.ts',
  'studio/electron/renderer/changeset-resource-review.ts',
  'studio/electron/renderer/ChangeSetResourceReview.tsx',
  'studio/electron/renderer/ChangeSetModelReview.tsx',
  'studio/workspace/changesets/resource-model-review.ts',
  'studio/model/model-gltf-image.ts',
  'studio/model/model-gltf-document.ts',
  'studio/model/model-gltf-import-plan.ts',
  'studio/server/mcp-change-review.ts',
];
const lintRoots = [
  'scripts/engine/check-r17-async-git-read.mjs',
  'scripts/engine/check-r17-async-git-controls.mjs',
  'scripts/engine/check-r17-workbench-review-revision.mjs',
  'scripts/engine/check-r17-workbench-review-host.mjs',
  'studio/electron/renderer/use-animation-query.ts',
  'studio/electron/renderer/SceneSocketEditor.tsx',
  'studio/electron/renderer/ModelImportDialog.tsx',
  'studio/electron/renderer/AnimationWeightEditor.tsx',
  'studio/electron/renderer/AnimationSkeletonEditor.tsx',
  'studio/electron/renderer/AnimationRetargetEditor.tsx',
  'studio/electron/renderer/AnimationMorphRetargetEditor.tsx',
  'studio/electron/renderer/AnimationMorphEditor.tsx',
  'studio/electron/renderer/AnimationMachineEditor.tsx',
  'studio/electron/renderer/AnimationLayerEditor.tsx',
  'studio/electron/renderer/AnimationKeyEditor.tsx',
  'studio/electron/renderer/AnimationImportDialog.tsx',
  'studio/electron/renderer/AnimationConstraintEditor.tsx',
  'scripts/engine/check-r17-workbench-complete-review.mjs',
  'scripts/engine/r17-workbench-complete-review-probe.mjs',
  'studio/electron/renderer/SourceEditor.tsx',
  ...roots,
  'studio/workspace/changesets/file-review-input.ts',
  'studio/workspace/changesets/preview-protocol.ts',
  'scripts/engine/check-r17-workbench-file-review.mjs',
  'scripts/engine/r17-workbench-review-probe.mjs',
  'scripts/engine/check-r17-workbench-review-controls.mjs',
  'scripts/engine/check-r17-workbench-resource-review.mjs',
  'scripts/engine/r17-workbench-resource-probe.mjs',
  'scripts/engine/r17-workbench-resource-fixtures.mjs',
  'scripts/engine/check-r17-workbench-resource-controls.mjs',
  'scripts/engine/check-r17-workbench-resource-lifetime.mjs',
  'scripts/engine/r17-workbench-media-format-probe.mjs',
  'scripts/engine/check-r17-workbench-glb-review.mjs',
  'scripts/engine/r17-workbench-glb-review-probe.mjs',
  'scripts/engine/check-r17-workbench-glb-controls.mjs',
  'scripts/engine/r17-glb-review-fixtures.mjs',
  'scripts/engine/prepare-r17-glb-review-fixture.mjs',
  process.argv[1],
];
const parent = resolve(
  'artifacts/engine-functional/r17-workbench-resource-verification',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
// These standalone scripts are outside the repository tsconfig include list.
// Keep the real Node/renderer ambient context while explicitly admitting them.
const lintConfig = join(out, 'tsconfig.json');
writeFileSync(lintConfig, JSON.stringify({ extends: resolve('tsconfig.json'), files: lintRoots.map(p => resolve(p)), include: [], exclude: [] }, null, 2));
const config = ts.readConfigFile('tsconfig.json', (p) => ts.sys.readFile(p));
const parsed = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  process.cwd(),
);
const program = ts.createProgram(roots, {
  ...parsed.options,
  incremental: false,
  composite: false,
  noEmit: true,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
const types = join(out, 'types.txt'),
  lintPath = join(out, 'lint.txt');
writeFileSync(
  types,
  ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (p) => p,
    getCurrentDirectory: () => process.cwd(),
    getNewLine: () => '\n',
  }),
);
const lint = spawnSync(
  process.execPath,
  [resolve('node_modules/oxlint/bin/oxlint'), `--tsconfig=${lintConfig}`, ...lintRoots],
  { windowsHide: true, encoding: 'utf8' },
);
writeFileSync(
  lintPath,
  `${lint.stdout ?? ''}${lint.stderr ?? ''}${lint.error ?? ''}`,
);
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const sharedChecks = ['scripts/check-studio-ui-contract.ts', 'scripts/check-copilot-activity.ts'].map(script => {
  const child = spawnSync(process.execPath, [resolve(script)], { windowsHide: true, encoding: 'utf8' });
  const output = join(out, script.split('/').at(-1) + '.txt');
  writeFileSync(output, `${child.stdout ?? ''}${child.stderr ?? ''}${child.error ?? ''}`);
  return { script, exitCode: child.status, output };
});
const staticInputs = [...readFileSync('scripts/check-studio-ui-contract.ts', 'utf8').matchAll(/\bread\(\s*'([^']+)'/gu)].map(match => match[1]);
const inputs = [
  ...new Set([
    ...lintRoots,
    ...staticInputs,
    'docs/design/R17-WORKBENCH-FILE-REVIEW-CONTRACT-v2.json',
    'docs/design/R17-WORKBENCH-INLINE-CLIPPING-CONTRACT-v1.json',
    'studio/electron/renderer/styles.css',
    'studio/electron/renderer/changeset-resource-review.css',
    'studio/electron/renderer/complete-change-review.css',
    'studio/electron/renderer/index.html',
    'docs/design/R17-WORKBENCH-RESOURCE-REVIEW-CONTRACT-v2.json',
    'docs/design/R17-WORKBENCH-GLB-REVIEW-CONTRACT-v1.json',
    'tsconfig.json',
    'package-lock.json',
    process.execPath,
    ...program.getSourceFiles().map((f) => f.fileName),
  ]),
];
const result = {
  identity: 'r17-workbench-resource-review-method-check/2',
  status: diagnostics.length === 0 && lint.status === 0 && sharedChecks.every(check => check.exitCode === 0) ? 'PASS' : 'FAIL',
  roots,
  diagnostics: diagnostics.length,
  lintExitCode: lint.status,
  sharedChecks,
  hashes: Object.fromEntries(inputs.map((p) => [p, sha(p)])),
  artifactHashes: Object.fromEntries([types, lintPath, lintConfig, ...sharedChecks.map(check => check.output)].map((p) => [p, sha(p)])),
  qualification: 'NOT_RUN',
  formalAdmission: false,
};
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    result: join(out, 'result.json'),
    status: result.status,
    diagnostics: diagnostics.length,
    lintExitCode: lint.status,
  }),
);
if (result.status !== 'PASS') process.exitCode = 1;
