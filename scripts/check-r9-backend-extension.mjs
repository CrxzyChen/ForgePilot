import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extensionWorkspace, inventory, sha256 } from './r9/extension-workspace.mjs';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';

const { output, copy, original, typecheck, runStudio } = extensionWorkspace(
  'r9-backend-extension',
);
const { projects, model } = copySchedulingFixture(output);
const alternate = JSON.parse(model);
alternate.name = 'R9 backend cancellation';
const fixtures = [model, JSON.stringify(alternate)].map((source) => ({
  source,
}));
writeFileSync(join(output, 'inputs.json'), JSON.stringify(fixtures));
writeFileSync(join(output, 'backend.jsonl'), '');
mkdirSync(join(projects.model, 'models'), { recursive: true });
fixtures.forEach((fixture, index) =>
  writeFileSync(
    join(projects.model, `models/backend-${index}.model.json`),
    fixture.source,
  ),
);
const unsupported = JSON.parse(model);
unsupported.name = 'R9 unsupported mock fixture';
const unsupportedSource = JSON.stringify(unsupported);
writeFileSync(
  join(projects.model, 'models/backend-unsupported.model.json'),
  unsupportedSource,
);
writeFileSync(
  join(output, 'unsupported.json'),
  JSON.stringify({ sourceHash: sha256(unsupportedSource) }),
);
const path = 'studio/model/model-task-adapter.ts';
const before = readFileSync(join(copy, path), 'utf8');
const marker = '/** Fixed registered adapter:';
assert.equal(before.split(marker).length, 2);
const after =
  before.slice(0, before.indexOf(marker)).replace(
    "import { startModelBuild } from './model-build-executor.ts';",
    `import { appendFileSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { modelSourceHash } from './model-build.ts';`,
  ) +
  `
// Isolated replay backend: exact captured inputs only, no fallback to real geometry.
export function executeModelTask(payload:ModelTaskPayload): TaskExecution<ModelBuildArtifact> {
  const fixtures = JSON.parse(readFileSync(${JSON.stringify(join(output, 'baseline.json'))}, 'utf8')) as Array<{source:string;artifact:ModelBuildArtifact}>;
  const executionId = randomUUID();
  const sourceHash = modelSourceHash(payload.source);
  const log = (kind:string) => appendFileSync(${JSON.stringify(join(output, 'backend.jsonl'))},JSON.stringify({kind,executionId,sourceHash,pid:process.pid})+'\\n');
  log('start');
  let resolveClosed!:()=>void;
  const closed=new Promise<void>(resolve=>{resolveClosed=resolve;});
  let rejectResult!:(error:unknown)=>void;
  let timer:ReturnType<typeof setTimeout>;
  let settled=false;
  const finish=()=>{settled=true;log('closed');resolveClosed();};
  const result=new Promise<ModelBuildArtifact>((resolve,reject)=>{
    rejectResult=reject;
    timer=setTimeout(()=>{
      const fixture=fixtures.find(item=>item.source===payload.source);
      if(!fixture||payload.materialSources?.length){log('failed');reject(new ModelDocumentError('MODEL_MOCK_UNSUPPORTED','','Input has no recorded mock result.'));}
      else {log('succeeded');resolve(structuredClone(fixture.artifact));}
      finish();
    },750);
  });
  return {result,closed,cancel(){if(settled)return;clearTimeout(timer);log('cancelled');rejectResult(new ModelDocumentError('MODEL_BUILD_CANCELLED','','Mock backend cancelled.'));finish();}};
}
`;
writeFileSync(join(copy, path), after);
const verifierPath = 'studio/electron/document-session-verification.ts';
const verifier = readFileSync(
  'scripts/r9/backend-extension-verification.ts',
  'utf8',
).replaceAll("'../../studio/model/", "'../model/");
writeFileSync(join(copy, verifierPath), verifier);
const files = inventory(join(copy, 'studio'));
const actualDiff = Object.keys(files)
  .filter((p) => files[p] !== original[p])
  .map((p) => `studio/${p}`)
  .sort((a, b) => a.localeCompare(b));
assert.deepEqual(
  actualDiff,
  [path, verifierPath].sort((a, b) => a.localeCompare(b)),
);
writeFileSync(
  join(output, 'diff.json'),
  JSON.stringify(
    {
      path,
      before,
      after,
      ownership: 'registered model compute adapter; mock implementation inline',
    },
    null,
    2,
  ),
);
typecheck();
const authoredBefore = inventory(projects.model, new Set(['.aigame', '.git']));
runStudio(projects.model);
const ui = JSON.parse(readFileSync(join(output, 'ui-result.json'), 'utf8'));
assert(ui.passed);
assert.deepEqual(
  inventory(projects.model, new Set(['.aigame', '.git'])),
  authoredBefore,
);
assert.deepEqual(inventory('studio'), original);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptance: 'P58-03',
      isolatedWorkspace: copy,
      budget: {
        computeAdapters: 1,
        registrationPoints: 0,
        productionFiles: 1,
        domainEdits: 0,
        uiEdits: 0,
        schedulerEdits: 0,
        persistenceEdits: 0,
      },
      actualDiff,
      diff: 'diff.json',
      harness: { path: verifierPath, sha256: sha256(verifier) },
      fixture: {
        path: 'baseline.json',
        sha256: sha256(readFileSync(join(output, 'baseline.json'))),
        partCount: 200,
        source:
          'original worker build, two exact input revisions; generated numeric data only',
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
          [
            'scripts/check-r9-backend-extension.mjs',
            'scripts/r9/backend-extension-verification.ts',
            'scripts/r9/extension-workspace.mjs',
          ].map((p) => [p, sha256(readFileSync(p))]),
        ),
      },
      limitations: [
        'Replay mock establishes boundary and semantic transport, not a new solver or performance proof.',
        'Existing adapter tuple is preserved only because captured results are exact; a real incompatible backend needs a new identity and cache/replay policy.',
      ],
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
