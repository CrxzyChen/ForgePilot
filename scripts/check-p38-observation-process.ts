import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { listModelObservations, runOwnedModelObservation, stopGoalModelObservations } from '../studio/model/model-observation-jobs.ts';

if (process.argv[2] === '--child') {
  const [root, runId, stepId, mode] = process.argv.slice(3);
  await runOwnedModelObservation(
    root!,
    () => ({ completionRunId: runId!, planStepId: stepId! }),
    async (signal) => {
      process.stdout.write('ready\n');
      if (mode === 'orphan') process.exit(0);
      await new Promise<void>((resolve) => {
        const keepAlive = setInterval(() => {}, 1000);
        signal.addEventListener(
          'abort',
          () => {
            process.stdout.write('abort-received\n');
            setTimeout(() => {
              clearInterval(keepAlive);
              resolve();
            }, 100);
          },
          { once: true },
        );
      });
      signal.throwIfAborted();
    },
  ).catch((error: Error & { code?: string }) => {
    if (error.code !== 'MODEL_OBSERVATION_CANCELLED') throw error;
  });
} else {
  const root = mkdtempSync(join(tmpdir(), 'p38-observation-process-'));
  copyFileSync(
    resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
    join(root, 'project.aigame.json'),
  );
  const runs = new CompletionRunService({ projectRoot: root });
  const create = (threadId: string) =>
    runs.syncGoal({
      threadId,
      objective: 'Cross-process observation',
      status: 'active',
      createdAt: 1_788_540_000,
      updatedAt: 1_788_540_001,
      authority: {
        providerApprovalMode: 'per-call',
        candidateSelectionMode: 'human-required',
        changeSetApprovalMode: 'human-required',
        budgetCurrency: 'CNY',
        budgetLimit: 0,
      },
      plan: [{ step: 'Observe', status: 'inProgress' }],
    });
  for (const mode of ['cancel', 'orphan']) {
    const run = create(`observation-process-${mode}`);
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(import.meta.url),
        '--child',
        root,
        run.runId,
        run.activePlanStepId!,
        mode,
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '',
      stderr = '';
    let ready!: () => void;
    const readiness = new Promise<void>((resolve) => {
      ready = resolve;
    });
    child.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
      if (stdout.includes('ready\n')) ready();
    });
    child.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });
    const closed = new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    let timeout!: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(
        () => reject(new Error('Observation fixture child timed out')),
        15000,
      );
    });
    try {
      await Promise.race([
        readiness,
        closed.then(() => {
          if (!stdout.includes('ready\n'))
            throw new Error(`Child exited before ready: ${stderr}`);
        }),
        deadline,
      ]);
      if (mode === 'cancel') {
        const job = listModelObservations(root).find(
          (value) => value.completion.completionRunId === run.runId,
        )!;
        assert.equal(job.ownerPid, child.pid);
        runs.beginStopping(run.runId);
        await Promise.race([
          stopGoalModelObservations(root, run.runId),
          deadline,
        ]);
        assert.ok(stdout.includes('abort-received\n'));
      }
      assert.equal(await Promise.race([closed, deadline]), 0, stderr);
      const result = listModelObservations(root).find(
        (value) => value.completion.completionRunId === run.runId,
      )!;
      assert.equal(result.ownerPid, null);
      assert.equal(
        result.status,
        mode === 'cancel' ? 'cancelled' : 'interrupted',
      );
      assert.ok(runs.read(run.runId).links.observations.includes(result.id));
    } finally {
      clearTimeout(timeout);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        await closed;
      }
    }
  }
  console.log(
    JSON.stringify({
      gate: 'P38 real process observation cancellation and owner exit recovery',
      root,
      providerCalls: 0,
      result: 'passed',
    }),
  );
}
