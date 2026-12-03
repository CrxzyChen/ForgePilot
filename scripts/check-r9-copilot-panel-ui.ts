import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';

const output = mkdtempSync(resolve('artifacts/r9-copilot-panel-ui-'));
const fixture = resolve('scripts/r9/copilot-panel-fixture.tsx').replaceAll(
  '\\',
  '/',
);
writeFileSync(
  join(output, 'index.html'),
  '<meta charset="UTF-8"><div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(output, 'fixture.tsx'),
  `import ${JSON.stringify(fixture)};`,
);
await build({
  configFile: false,
  root: output,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(output, 'dist') },
});
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/r9/copilot-panel-ui-runner.mjs'), output],
  { encoding: 'utf8', timeout: 60000, windowsHide: true },
);
writeFileSync(join(output, 'runner.log'), run.stdout + run.stderr);
assert.equal(
  run.status,
  0,
  `${output}\n${run.stdout}${run.stderr}${run.error ?? ''}`,
);
const report = JSON.parse(readFileSync(join(output, 'ui-result.json'), 'utf8'));
assert(report.passed);
const paths = [
  'scripts/check-r9-copilot-panel-ui.ts',
  'scripts/r9/copilot-panel-fixture.tsx',
  'scripts/r9/copilot-panel-ui-runner.mjs',
  'studio/electron/renderer/features/copilot/CopilotPanel.tsx',
  'studio/electron/renderer/features/copilot/copilot-session.ts',
  'studio/electron/renderer/features/copilot/use-copilot-session.ts',
  'studio/electron/renderer/features/copilot/CopilotGoalStopButton.tsx',
  'studio/electron/renderer/features/copilot/CopilotGoalResumeButton.tsx',
  'studio/electron/renderer/CopilotModelControls.tsx',
  'studio/electron/renderer/DevelopmentPermissionControls.tsx',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      report,
      sources: Object.fromEntries(
        paths.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
