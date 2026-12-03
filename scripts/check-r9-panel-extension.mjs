import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extensionWorkspace, inventory, sha256 } from './r9/extension-workspace.mjs';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';

const { output, copy, original, run, typecheck, runStudio } =
  extensionWorkspace('r9-panel-extension');
const slice = 'studio/electron/renderer/features/settings/';
const path = slice + 'settings-tool-panels.ts';
const before = readFileSync(join(copy, path), 'utf8');
let after = before.replace(
  "import { SettingsPanel } from './panel-entry.ts';",
  "import { SettingsPanel } from './panel-entry.ts';\nimport { lazy, Suspense } from 'react';\nconst InspectorPanel = lazy(() => import('./SettingsInspectorPanel.tsx').then(module => ({default: module.SettingsInspectorPanel})));",
);
assert(after !== before);
assert(after.endsWith('  }));\n}\n') || after.endsWith('  }));\r\n}\r\n'));
after = after.replace(
  '  return scopes.map(',
  '  const panels: SettingsToolPanel[] = scopes.map(',
);
after = after.replace(
  /  \}\)\);\r?\n\}\r?\n$/,
  `  }));
  panels.push({
    id: 'settings-inspector', label: '设置概览演练', documentPath: 'studio://settings-inspector', documentTitle: '设置概览演练',
    isSelected: (activeDocument) => activeDocument === 'studio://settings-inspector',
    activate: () => {},
    render: () => createElement(Suspense, {fallback: null}, createElement(InspectorPanel, {session: props.session, projectRoot: props.projectRoot})),
  });
  return panels;
}
`,
);
writeFileSync(join(copy, path), after);
const component = readFileSync(
  'scripts/r9/panel-extension-component.tsx',
  'utf8',
).replace(
  "'../../studio/electron/renderer/features/settings/index.ts'",
  "'./index.ts'",
);
writeFileSync(join(copy, slice + 'SettingsInspectorPanel.tsx'), component);
const verifierPath = 'studio/electron/document-session-verification.ts';
const verifier = readFileSync(
  'scripts/r9/panel-extension-verification.ts',
  'utf8',
);
writeFileSync(join(copy, verifierPath), verifier);
const files = inventory(join(copy, 'studio'));
const actualDiff = Object.keys(files)
  .filter((p) => files[p] !== original[p])
  .map((p) => `studio/${p}`)
  .sort((a, b) => a.localeCompare(b));
assert.deepEqual(
  actualDiff,
  [path, slice + 'SettingsInspectorPanel.tsx', verifierPath].sort((a, b) =>
    a.localeCompare(b),
  ),
);
const changes = [
  { path, before, after, ownership: 'settings slice panel registry' },
  {
    path: slice + 'SettingsInspectorPanel.tsx',
    before: null,
    after: component,
    ownership: 'settings slice private panel',
  },
];
writeFileSync(join(output, 'diff.json'), JSON.stringify(changes, null, 2));
typecheck();
run('public-entry', process.execPath, [
  '--input-type=module',
  '-e',
  "await import('./studio/electron/renderer/features/settings/index.ts');",
]);
const { projects } = copySchedulingFixture(output);
const authoredBefore = inventory(
  projects.runtime,
  new Set(['.aigame', '.git']),
);
runStudio(projects.runtime);
const ui = JSON.parse(readFileSync(join(output, 'ui-result.json'), 'utf8'));
assert(ui.passed);
assert.deepEqual(
  inventory(projects.runtime, new Set(['.aigame', '.git'])),
  authoredBefore,
);
assert.deepEqual(
  inventory('studio'),
  original,
  'Drill must not modify production Studio',
);
const testFiles = [
  'scripts/check-r9-panel-extension.mjs',
  'scripts/r9/extension-workspace.mjs',
  'scripts/r9/panel-extension-component.tsx',
  'scripts/r9/panel-extension-verification.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptance: 'P58-02',
      isolatedWorkspace: copy,
      budget: {
        uiSlices: 1,
        registrationPoints: 1,
        productionFiles: 2,
        shellEdits: 0,
        persistenceEdits: 0,
        transactionEdits: 0,
        computeEdits: 0,
      },
      actualDiff,
      diff: 'diff.json',
      harness: {
        path: verifierPath,
        sha256: sha256(verifier),
        purpose: 'Actual Studio development-gate verifier only',
      },
      typecheck: true,
      ui,
      authoredFilesUnchanged: true,
      originalStudioUnchanged: true,
      sources: {
        ...Object.fromEntries(
          Object.entries(original).map(([p, h]) => [`studio/${p}`, h]),
        ),
        ...Object.fromEntries(
          testFiles.map((p) => [p, sha256(readFileSync(p))]),
        ),
      },
      environment: { node: process.version, platform: process.platform },
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
