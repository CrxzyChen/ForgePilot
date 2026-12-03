import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { CodexProcessManager, type CodexStudioState } from '../studio/electron/codex-process-manager.ts';

assert(process.argv.includes('--live'), 'Explicit --live required');
const root = resolve('work/r7-studies/r7-white-dress-study');
const refine = process.argv.includes('--refine');
const evidence = join(
  root,
  `.aigame/local/r7-authoring/head-design-study${refine ? '-r2' : ''}`,
);
mkdirSync(evidence, { recursive: true });
assert(
  !existsSync(join(evidence, 'submitted.json')),
  'Study already submitted; inspect recorded turn, do not duplicate',
);
const original = readFileSync(
  join(root, 'models/character.model.json'),
  'utf8',
);
const referenceDir = join(root, 'references/head-design-study');
mkdirSync(referenceDir, { recursive: true });
for (const [name, source] of Object.entries({
  head: 'output/imagegen/white-dress-workflow-v3/head.png',
  bangs: 'output/imagegen/white-dress-workflow-v4/bangs.png',
  'side-lock': 'output/imagegen/white-dress-workflow-v4/side-lock.png',
})) {
  const target = join(referenceDir, `${name}.png`);
  if (existsSync(target))
    assert.deepEqual(readFileSync(target), readFileSync(source));
  else copyFileSync(source, target);
}
const prompt = `Continue the white-dress study using the attached isolated 3D design sheets. Create a NEW editable model at models/head-design-study.model.json, leaving models/character.model.json and all other existing model files unchanged. This is a small actual modeling trial: continuous stylized head with readable chin/jaw/cheek/nose/eye-socket form and neck, fitted fringe/bangs, and one side hair lock. Neutral gray material, no textures or flattering lighting to hide geometry. No whole body or elaborate accessories. Use controlMesh for the continuous head and discover current loft tools for hair. Maintain stable semantic part/control IDs and a common coordinate scale. Do not substitute stacked spheres/cylinders for facial anatomy. Design images are suggestions, not exact geometry: the bangs back view incorrectly resembles an entire bob haircut; include ONLY the frontal fringe. The side-lock views are insufficiently distinct; choose and explicitly state a plausible depth. Head sheet is the head shape reference. Prioritize an editable fitted result, not high polygon count. Read project author-static-model Skill and live model.describe contract. Use model.preview, then change.propose for the new source. Do not use shell, direct file writes, approve/apply tools, external generators, or modify the old character. Stop after a valid proposal and report exact ChangeSet ID, limitations, and semantic vertices/sections suitable for a local cheek/hair-tip edit. Do not claim visual acceptance before real rendered observations. This work is authored by Studio Copilot; external supervisor will validate/apply and observe the proposal.`;
const refinementPrompt = `Refine your applied models/head-design-study.model.json using the attached design references (first three images) and ACTUAL engine renderings (last three: front, side, oblique). This is not a new primitive assembly. Only this model may change; preserve the old whole character. Current visible failures: sockets are blurred dents without eyelid edges, nose and mouth read as melted bumps, frontal fringe repeats identical leaf-like pieces, side lock is nearly paper-thin in side view and has an abrupt root. Create clear stylized upper/lower eyelid form integrated into the head surface, readable small lip separation and nose bridge/tip with controlled profile. Use purposeful local topology or crease boundaries rather than more subdivision alone. Improve fringe unequal widths/tip rhythm and slight overlap without hiding the eyes. Give side lock meaningful side depth and a fitted root while preserving taper. Keep neutral gray material and same head scale/orientation; no texture tricks. Query source and discover commands, use shared model.preview and change.propose with current hash. Preserve part IDs and existing control IDs wherever possible; explain required topology changes. Do not use shell, direct writes, approve/apply tools, external generators. Stop with one valid model.edit proposal, exact ChangeSet ID, and remaining limitations. If current engine operations cannot represent a necessary edit, report the specific missing operation with a reproducible example rather than substituting crude primitives. Visual acceptance belongs to subsequent fixed-view observation, not successful preview.`;
const manager = new CodexProcessManager({
  applicationRoot: resolve('.'),
  runtimeExecutable: process.execPath,
});
manager.setIntegrationPreferences({
  mcpEnabled: true,
  projectSkillsEnabled: true,
});
manager.setPermission('read-only');
let last = '';
manager.events.on('state', (state: CodexStudioState) => {
  const summary = {
    status: state.status,
    threadId: state.threadId,
    turn: state.activeTurn?.id,
    turnStatus: state.activeTurn?.status,
    activity: state.activeTurn?.activities.slice(-1),
    error: state.error,
  };
  writeFileSync(join(evidence, 'state.json'), JSON.stringify(summary, null, 2));
  const line = JSON.stringify(summary);
  if (line !== last) {
    last = line;
    console.log(line);
  }
});
try {
  const ready = await manager.start(root);
  assert.equal(ready.status, 'ready', ready.error ?? undefined);
  assert(ready.account, 'Studio login required');
  assert(
    ready.models
      .find((m) => m.model === 'gpt-6-astra')
      ?.supportedReasoningEfforts.some((e) => e.reasoningEffort === 'medium'),
  );
  manager.setModel('gpt-6-astra');
  manager.setReasoningEffort('medium');
  let finish!: (state: CodexStudioState) => void;
  const terminal = new Promise<CodexStudioState>((r) => {
    finish = r;
  });
  manager.events.on('state', (state: CodexStudioState) => {
    if (
      (state.activeTurn && state.activeTurn.status !== 'inProgress') ||
      state.status === 'error'
    )
      finish(state);
  });
  const started = await manager.startTurn(
    'plan',
    refine ? refinementPrompt : prompt,
    [
      ...['head', 'bangs', 'side-lock'].map((name) => ({
        path: `references/head-design-study/${name}.png`,
        kind: 'image' as const,
      })),
      ...(refine
        ? ['front', 'side', 'perspective'].map((name) => ({
            path: `.aigame/local/r7-authoring/head-design-study/${name}.png`,
            kind: 'image' as const,
          }))
        : []),
    ],
  );
  writeFileSync(
    join(evidence, 'submitted.json'),
    JSON.stringify(
      {
        threadId: started.threadId,
        turnId: started.activeTurn?.id,
        model: 'gpt-6-astra',
        effort: 'medium',
        prompt: refine ? refinementPrompt : prompt,
      },
      null,
      2,
    ),
  );
  const finished = await terminal;
  writeFileSync(
    join(evidence, 'terminal.json'),
    JSON.stringify(
      {
        threadId: finished.threadId,
        turn: finished.activeTurn,
        error: finished.error,
      },
      null,
      2,
    ),
  );
  assert.equal(
    readFileSync(join(root, 'models/character.model.json'), 'utf8'),
    original,
  );
  assert.equal(
    finished.activeTurn?.status,
    'completed',
    finished.error ?? finished.activeTurn?.error ?? undefined,
  );
  console.log(finished.activeTurn?.text);
} finally {
  await manager.stop();
}
