import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { developmentExecutionPolicy, permissionFromCodex } from '../studio/electron/development-execution-policy.ts';
import { resolveBundledCodexSidecar } from '../studio/server/codex-sidecar-resolver.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';

const repository = resolve('.');
const evidence = evidenceRun('native-permissions');
const fixture = temporaryFixture('native-permissions');
const home = join(fixture, 'codex-home');
mkdirSync(home);
const launch = resolveBundledCodexSidecar({ applicationRoot: repository });
const client = new CodexAppServerClient({
  cwd: fixture,
  binary: launch.command,
  prefixArguments: launch.prefixArguments,
  env: { ...launch.env, CODEX_HOME: home },
  requestTimeoutMs: 20000,
});
const responses = createServer(async (request, response) => {
  for await (const _chunk of request) {
    /* consume test request */
  }
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  const item = {
    type: 'message',
    id: 'msg_test',
    role: 'assistant',
    status: 'completed',
    content: [
      {
        type: 'output_text',
        text: 'Permission fixture complete.',
        annotations: [],
      },
    ],
  };
  const result = {
    id: 'resp_test',
    object: 'response',
    status: 'completed',
    output: [item],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
  };
  for (const event of [
    {
      type: 'response.created',
      response: { ...result, status: 'in_progress', output: [] },
    },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: result },
  ])
    response.write(
      'event: ' + event.type + '\n' + 'data: ' + JSON.stringify(event) + '\n\n',
    );
  response.end();
});
await new Promise<void>((resolve) => responses.listen(0, '127.0.0.1', resolve));
const address = responses.address() as { port: number };
const results: unknown[] = [];
try {
  await client.connect();
  for (const mode of ['on-request', 'auto-review', 'full-access'] as const) {
    const native = developmentExecutionPolicy(mode, 'agent', fixture);
    assert.deepEqual(
      developmentExecutionPolicy(mode, 'goal', fixture),
      native,
      'Goal must not change authority',
    );
    assert.deepEqual(
      developmentExecutionPolicy(mode, 'plan', fixture),
      native,
      'Plan must not change authority',
    );
    const response = await client.startThread({
      model: 'gpt-5.4',
      modelProvider: 'fixture',
      approvalPolicy: native.approvalPolicy,
      approvalsReviewer: native.approvalsReviewer,
      sandbox: native.sandbox,
      ephemeral: false,
      config: {
        projects: { [fixture]: { trust_level: 'trusted' } },
        windows: { sandbox: 'unelevated' },
        model_providers: {
          fixture: {
            name: 'Local permission fixture',
            base_url: 'http://127.0.0.1:' + address.port + '/v1',
            wire_api: 'responses',
            requires_openai_auth: false,
            supports_websockets: false,
          },
        },
      },
    });
    assert.equal(
      permissionFromCodex(response),
      mode,
      JSON.stringify({
        sandbox: response.sandbox,
        policy: response.approvalPolicy,
        reviewer: response.approvalsReviewer,
      }),
    );
    assert.equal(response.approvalsReviewer, native.approvalsReviewer);
    assert.equal(response.approvalPolicy, native.approvalPolicy);
    await client.request('thread/inject_items', {
      threadId: response.thread.id,
      items: [
        {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: 'Local permission transport test. No response required.',
            },
          ],
        },
      ],
    });
    const resumed = await client.resumeThread(response.thread.id, {
      excludeTurns: true,
      config: {
        projects: { [fixture]: { trust_level: 'trusted' } },
        windows: { sandbox: 'unelevated' },
      },
    });
    assert.equal(
      permissionFromCodex(resumed),
      mode,
      'resume preserves native thread permissions',
    );
    const nextMode = mode === 'auto-review' ? 'full-access' : 'auto-review';
    const nextPolicy = developmentExecutionPolicy(nextMode, 'agent', fixture);
    const completed = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Native fixture turn timed out')),
        20000,
      );
      const listen = (event: {
        method: string;
        params?: {
          threadId?: string;
          turn?: { status?: string; error?: unknown };
        };
      }) => {
        if (
          event.method === 'turn/completed' &&
          event.params?.threadId === response.thread.id
        ) {
          clearTimeout(timeout);
          client.events.off('notification', listen);
          if (event.params.turn?.status === 'failed')
            reject(new Error(JSON.stringify(event.params.turn)));
          else resolve();
        }
      };
      client.events.on('notification', listen);
    });
    await client.startTurn(
      response.thread.id,
      'Return the fixed fixture acknowledgement.',
      {
        approvalPolicy: nextPolicy.approvalPolicy,
        approvalsReviewer: nextPolicy.approvalsReviewer,
        sandboxPolicy: nextPolicy.sandboxPolicy,
      },
    );
    await completed;
    const switched = await client.resumeThread(response.thread.id, {
      excludeTurns: true,
    });
    assert.equal(
      permissionFromCodex(switched),
      nextMode,
      'native turn/start mode switching',
    );
    results.push({
      mode,
      approvalPolicy: response.approvalPolicy,
      reviewer: response.approvalsReviewer,
      sandbox: response.sandbox,
    });
  }
} finally {
  await client.close();
  responses.closeAllConnections();
  await new Promise<void>((resolve) => responses.close(() => resolve()));
}

mkdirSync(join(fixture, 'projects'));
const manager = new ProjectManager({
  templateRoot: join(repository, 'templates'),
  storageDirectory: join(fixture, 'studio-data'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(fixture, 'projects'),
  directoryName: 'fixture',
  name: 'Native permissions',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: join(repository, 'target/debug/kernelctl.exe'),
});
try {
  const changes = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath: join(repository, 'target/debug/kernelctl.exe'),
    registry,
  });
  const proposed = await changes.propose({
    summary: 'Create ordinary development documentation',
    operations: [
      {
        command: 'project.file.create',
        input: { path: 'docs/NATIVE_REVIEW.md', content: '# Native review\n' },
      },
    ],
  });
  assert.equal(proposed.status, 'awaitingApproval');
  assert.throws(
    () => changes.apply(proposed.id),
    /审批|授权/,
    'ordinary service apply cannot bypass admission',
  );
  assert.throws(
    () => changes.applyFromCodexToolCall(proposed.id, 'wrong'),
    /提案已变化/,
  );
  const applied = changes.applyFromCodexToolCall(
    proposed.id,
    proposed.proposalHash,
  );
  assert.equal(applied.status, 'applied');
  assert.equal(applied.approval?.authority?.kind, 'codex');
  assert.equal(
    readFileSync(join(project.root, 'docs/NATIVE_REVIEW.md'), 'utf8'),
    '# Native review\n',
  );
  assert.throws(() =>
    changes.applyFromCodexToolCall(proposed.id, proposed.proposalHash),
  );
  changes.rollback(proposed.id);
  results.push({
    changeSet:
      'native admission, exact proposal hash, audit, duplicate rejection and rollback passed',
  });
} finally {
  registry.dispose();
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ version: launch.version, results }, null, 2),
);
console.log(JSON.stringify({ result: 'passed', evidence, results }));
