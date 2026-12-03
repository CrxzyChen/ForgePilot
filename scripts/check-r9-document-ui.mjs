import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';

const output = mkdtempSync(resolve('artifacts/r9-document-ui-'));
const appRoot = join(output, 'app');
const { projects } = copySchedulingFixture(output);
writeFileSync(join(projects.runtime, 'r9-document.txt'), 'initial text');
cpSync(projects.runtime, join(output, 'switch-project'), { recursive: true });
writeFileSync(
  join(output, 'switch-project', 'r9-document.txt'),
  'project B text',
);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
mkdirSync(join(appRoot, 'bin'), { recursive: true });
mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
cpSync('package.json', join(appRoot, 'package.json'));
cpSync('templates', join(appRoot, 'templates'), { recursive: true });
for (const name of [
  'kernelctl',
  'ai-game-player',
  'game-runtime',
  'studio-compute-guard',
]) {
  const file = name + '.exe';
  cpSync(join('target/debug', file), join(appRoot, 'target/debug', file));
  if (name === 'kernelctl')
    cpSync(join('target/debug', file), join(appRoot, 'bin', file));
}
const build = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 180000,
  env: {
    ...process.env,
    AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron'),
  },
});
writeFileSync(join(output, 'build.log'), build.stdout + build.stderr);
assert.equal(build.status, 0, build.stdout + build.stderr);
console.log('PASS isolated actual Studio build');
const config = join(output, 'documents-config.json');
writeFileSync(config, JSON.stringify({ mode: 'documents', output }));
const run = spawnSync(electron, [join(appRoot, 'dist/electron/main/main.js')], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 90000,
  env: {
    ...process.env,
    AIGAME_STUDIO_ROOT: appRoot,
    AIGAME_STUDIO_USER_DATA: join(output, 'user-data'),
    AIGAME_STUDIO_R9_GATE_PROJECT: projects.runtime,
    AIGAME_STUDIO_R9_GATE_CONFIG: config,
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'service'),
  },
});
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + String(run.error ?? ''));
const report = JSON.parse(readFileSync(join(output, 'documents-result.json')));
assert(report.passed);
const paths = [
  'studio/electron/renderer/App.tsx',
  'studio/electron/project-switch-verification.ts',
  'studio/electron/settings-assets-verification.ts',
  'studio/electron/renderer/features/settings/generation-tools.ts',
  'studio/electron/renderer/features/settings/index.ts',
  'studio/electron/renderer/features/settings/panel-entry.ts',
  'studio/electron/renderer/features/settings/settings-tool-panels.ts',
  'studio/electron/renderer/features/settings/settings-session.ts',
  'studio/electron/renderer/features/settings/SettingsPanel.tsx',
  'studio/electron/renderer/features/settings/use-settings-session.ts',
  'studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts',
  'studio/electron/renderer/features/asset-jobs/asset-panel-requests.ts',
  'studio/electron/renderer/features/asset-jobs/AssetJobsPanel.tsx',
  'studio/electron/renderer/features/asset-jobs/index.ts',
  'studio/electron/renderer/features/asset-jobs/panel-entry.ts',
  'studio/electron/renderer/features/asset-jobs/use-asset-jobs-session.ts',
  'scripts/check-r9-document-ui.mjs',
  'studio/electron/copilot-actions-verification.ts',
  'studio/electron/main.ts',
  'studio/electron/preload.ts',
  'studio/electron/contracts.ts',
  'studio/electron/renderer/features/copilot/CopilotPanel.tsx',
  'studio/electron/renderer/features/copilot/copilot-session.ts',
  'studio/electron/renderer/features/copilot/panel-entry.ts',
  'studio/electron/renderer/features/copilot/CopilotAttachments.tsx',
  'studio/electron/renderer/features/copilot/CopilotGoalStopButton.tsx',
  'studio/electron/renderer/features/copilot/CopilotGoalResumeButton.tsx',
  'studio/electron/document-session-verification.ts',
  'studio/electron/renderer/Workbench.tsx',
  'studio/electron/renderer/features/documents/index.ts',
  'studio/electron/renderer/features/documents/document-session.ts',
  'studio/electron/renderer/features/documents/use-document-session.ts',
  'studio/electron/renderer/features/documents/document-synchronization.ts',
  'studio/electron/renderer/features/documents/use-document-synchronization.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      report,
      sources: Object.fromEntries(paths.map((p) => [p, hash(readFileSync(p))])),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
