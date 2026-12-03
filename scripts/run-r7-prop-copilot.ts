import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { CodexProcessManager, type CodexStudioState } from '../studio/electron/codex-process-manager.ts';

if (!process.argv.includes('--live'))
  throw new Error('Explicit --live required.');
const repository = resolve('.');
const parent = join(repository, 'work/r7-toolchain');
const root = join(parent, 'signal-lantern');
const evidence = join(root, '.aigame/local/r7-authoring');
mkdirSync(parent, { recursive: true });
if (!existsSync(join(root, 'project.aigame.json'))) {
  const projects = new ProjectManager({
    templateRoot: join(repository, 'templates'),
    storageDirectory: join(parent, 'project-settings'),
    engineVersion: '0.4.0-preview.1',
  });
  projects.createProject({
    parentDirectory: parent,
    directoryName: 'signal-lantern',
    name: 'R7 Signal Lantern',
    preset: 'empty-3d',
    initializeGit: false,
  });
  projects.closeProject();
}
mkdirSync(evidence, { recursive: true });
const manager = new CodexProcessManager({
  applicationRoot: repository,
  runtimeExecutable: process.execPath,
});
manager.setIntegrationPreferences({
  mcpEnabled: true,
  projectSkillsEnabled: true,
});
manager.setPermission('read-only');
let last = '';
const record = (state: CodexStudioState) => {
  const summary = {
    projectRoot: root,
    status: state.status,
    authenticated: !!state.account,
    threadId: state.threadId,
    model: state.model,
    turnId: state.activeTurn?.id,
    turnStatus: state.activeTurn?.status,
    activityCount: state.activeTurn?.activities.length,
    approvalCount: state.pendingApprovals.length,
    error: state.error,
  };
  const text = JSON.stringify(summary);
  if (text !== last) {
    console.log(text);
    last = text;
  }
  writeFileSync(
    join(evidence, 'state.json'),
    JSON.stringify(
      { ...summary, updatedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
};
manager.events.on('state', record);
try {
  let ready = await manager.start(root);
  // Recover only the observed empty preflight thread, never an authored one.
  if (
    ready.status === 'error' &&
    ready.error?.includes(
      'no rollout found for thread id 01a08f0d-4385-7a83-801a-7d0a709e1d33',
    ) &&
    !existsSync(join(evidence, 'submitted.json')) &&
    !existsSync(join(evidence, 'terminal.json'))
  ) {
    writeFileSync(
      join(evidence, 'empty-thread-recovery.json'),
      JSON.stringify(
        {
          reason: ready.error,
          authoredTurnExists: false,
          at: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    ready = await manager.createConversation();
  }
  assert.equal(ready.status, 'ready', ready.error ?? undefined);
  assert(ready.account, 'Studio login required; do not copy credentials.');
  assert(
    ready.models
      .find((model) => model.model === 'gpt-6-astra')
      ?.supportedReasoningEfforts.some(
        (effort) => effort.reasoningEffort === 'medium',
      ),
    'Astra/medium unavailable; no silent fallback.',
  );
  manager.setModel('gpt-6-astra');
  manager.setReasoningEffort('medium');
  record(manager.getState());
  if (process.argv.includes('--propose') || process.argv.includes('--revise')) {
    const revise = process.argv.includes('--revise');
    if (revise)
      assert.equal(ready.threadId, '01a08f0e-6968-7511-b507-6014b6a3e7ac');
    const submittedPath = join(
      evidence,
      revise ? 'revision-1-submitted.json' : 'submitted.json',
    );
    if (existsSync(submittedPath))
      throw new Error(
        `Already submitted: ${readFileSync(submittedPath, 'utf8')}. Inspect the existing turn; do not duplicate it.`,
      );
    const prompt = `R7 now validates the game-development toolchain, not characters. This is a new real project: create an original stylized portable signal lantern as a usable game prop, not a developer test fixture. Read AGENTS.md and the project Skills, discover live engine capabilities first. Design a continuous rounded housing, inset luminous lens, a curved carrying handle and coherent attachment points. You choose dimensions, topology, stable semantic IDs, UV layout and separate shared materials. Avoid copied IP and third-party assets; record design assumptions and provenance in your response. First inspect the blank project and propose the initial editable model/material sources using engine preview and ChangeSet tools. Prefer a small coherent asset over disconnected primitive decoration. Do not use shell/direct file writes, approve/apply changes, external paid services, or claim visual acceptance. Stop after the reviewed proposal and report its exact ChangeSet ID, expected paths and next multi-view inspection steps. Later stages must refine UV/materials, publish, bind to a runnable scene and package; do not pretend they are complete now.`;
    let finish!: (state: CodexStudioState) => void;
    const terminal = new Promise<CodexStudioState>((resolveState) => {
      finish = resolveState;
    });
    const expected = { turnId: undefined as string | undefined };
    const onState = (state: CodexStudioState) => {
      if (
        state.status === 'error' ||
        (expected.turnId &&
          state.activeTurn?.id === expected.turnId &&
          state.activeTurn.status !== 'inProgress')
      )
        finish(state);
    };
    manager.events.on('state', onState);
    const revisionPrompt = `Continue the same original signal-lantern project. Your initial ChangeSet changeset:cf814d30-155c-42a2-8895-9e08908564ba was applied by the host using explicit user-authorized project-auto policy with validation/audit/rollback. Inspect saved sources, use model.observe yourself and inspect multi-view images. Supervisor observations: coherent rounded housing and inset luminous panel; handle sockets look like abrupt blocky attachments, and the front lens shows uneven bright patches that need checking against intended lighting/normals/material. Existing five views are in .aigame/local/r7-prop-observation, but obtain your own observations through tools. Diagnose actual source/geometry before editing; retain the design and improve attachment transitions and front panel shading if justified. Check UV suitability for later generated surface detail. Use only engine tools, no shell/direct file writes. Propose a focused model/material revision with exact hashes through preview/ChangeSet, and stop before applying it. Report what each change fixes and next observation steps. Do not claim paid generation, visual acceptance, scene binding or packaging yet. No external services in this geometry revision.`;
    const effectivePrompt = revise ? revisionPrompt : prompt;
    const started = await manager.startTurn('plan', effectivePrompt, []);
    expected.turnId = started.activeTurn?.id;
    writeFileSync(
      submittedPath,
      JSON.stringify(
        {
          threadId: started.threadId,
          turnId: expected.turnId,
          prompt: effectivePrompt,
          model: 'gpt-6-astra',
          effort: 'medium',
          launch: 'Studio CodexProcessManager; not Electron UI/asset bridge',
        },
        null,
        2,
      ),
    );
    onState(manager.getState());
    const finished = await terminal;
    manager.events.off('state', onState);
    writeFileSync(
      join(evidence, revise ? 'revision-1-terminal.json' : 'terminal.json'),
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
    record(finished);
    assert.equal(
      finished.activeTurn?.status,
      'completed',
      finished.activeTurn?.error ?? finished.error ?? 'Turn failed',
    );
    console.log(finished.activeTurn?.text);
  }
} finally {
  await manager.stop();
}
