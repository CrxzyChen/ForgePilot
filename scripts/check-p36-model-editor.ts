import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Native windows must not compete for focus; run the complete editor suite sequentially.
const checks = [
  'check-studio-ui-contract.ts',
  'check-p36-model-draft.ts',
  'check-p36-model-picking.ts',
  'check-p36-model-axis-drag.ts',
  'check-p36-model-references.ts',
  'check-p36-model-context.ts',
  'check-p36-box-selection.ts',
  'check-p36-box-selection-performance.ts',
  'check-p36-viewport-metadata.ts',
  'check-p36-selection-range.ts',
  'check-p36-model-history-recovery.ts',
  'check-p36-editor-save-state.ts',
  'check-p36-model-rotation.ts',
  'check-p36-model-transform-preview.ts',
  'check-p36-frame-trace.ts',
  'check-p37-viewport-images.ts',
];
// Match check:p36:model-document-ui: each complete journey has its own
// disposable project and bounded timeout. Do not combine all four into 300s.
const journeys = [
  '--authoring-only',
  '--import-only',
  '--resource-viewport-only',
  '--reimport-only',
];
const cases = [
  ...checks.map((file) => ({ file, args: [] as string[] })),
  ...journeys.map((mode) => ({
    file: 'check-p36-model-document-ui.ts',
    args: [mode],
  })),
];
for (const { file, args } of cases) {
  console.log(`[P36] ${file} ${args.join(' ')}`);
  const result = spawnSync(process.execPath, [`scripts/${file}`, ...args], {
    stdio: 'inherit',
    windowsHide: true,
  });
  assert.equal(
    result.status,
    0,
    `${file} ${args.join(' ')} failed: ${result.error ?? result.signal ?? result.status}`,
  );
}
console.log(
  JSON.stringify({
    gate: 'P36 model editor',
    checks: cases,
    result: 'passed',
    excludes: [
      'P37 resource lifecycle',
      'P38 complete Copilot tools',
      'independent A–F observations',
    ],
  }),
);
