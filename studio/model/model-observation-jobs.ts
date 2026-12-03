import type { ModelJobCompletionContext } from '../contracts/commands/model-jobs.ts';
import { randomUUID } from 'node:crypto';
import { modelPreviewSettingsHash } from './model-preview-settings.ts';
import { modelObservationDiagnostic } from './model-observation-diagnostic.ts';
import { modelObservationFocus, type ModelObservationFocus } from './model-observation-focus.ts';
import { modelObservationSelection, type ModelObservationViewName } from './model-observation-views.ts';
import { modelObservationLighting, type ModelObservationLighting } from './model-observation-lighting.ts';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { CompletionRunService } from '../workspace/completion-run-service.ts';
import { withWorkspaceWriteLock } from '../workspace/workspace-write-lock.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

type ObservationJob = {
  version: 1;
  id: string;
  completion: ModelJobCompletionContext;
  ownerPid: number | null;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
  cancelRequested: boolean;
  request?: {
    path: string;
    expectedSourceHash: string;
    previewSettingsHash?: string;
    views?: ModelObservationViewName[];
    lighting?: ModelObservationLighting;
    focus?: ModelObservationFocus;
    diagnostic?: 'uv-checker';
  };
  attempt?: number;
  history?: Array<{ attempt: number; status: string; sourceHash?: string }>;
};
const directory = '.aigame/local/model-observations';
const idPattern = /^model-observation:[a-f0-9-]{36}$/u;
function fail(message: string): never {
  throw new ProjectError('MODEL_OBSERVATION_JOB_INVALID', message);
}
function location(root: string, id: string) {
  if (!idPattern.test(id)) fail('Invalid observation identity.');
  const relative = `${directory}/${id.slice('model-observation:'.length)}.json`;
  assertModelTransactionPaths(root, [relative]);
  return join(root, relative);
}
function read(root: string, id: string): ObservationJob {
  const path = location(root, id);
  if (statSync(path).size > 65536) fail('Observation record exceeds budget.');
  const value = JSON.parse(readFileSync(path, 'utf8')) as ObservationJob;
  if (
    !value ||
    value.version !== 1 ||
    value.id !== id ||
    !/^completion-run:[a-f0-9]{24}$/u.test(
      value.completion?.completionRunId ?? '',
    ) ||
    (value.completion.planStepId !== null &&
      !/^plan-step:[a-f0-9]{24}$/u.test(value.completion.planStepId)) ||
    (value.ownerPid !== null &&
      (!Number.isSafeInteger(value.ownerPid) || value.ownerPid <= 0)) ||
    !['running', 'succeeded', 'failed', 'cancelled', 'interrupted'].includes(
      value.status,
    ) ||
    typeof value.cancelRequested !== 'boolean' ||
    (value.attempt !== undefined &&
      (!Number.isSafeInteger(value.attempt) ||
        value.attempt < 1 ||
        value.attempt > 128)) ||
    (value.history !== undefined &&
      (!Array.isArray(value.history) || value.history.length > 127)) ||
    (value.request !== undefined &&
      (typeof value.request.path !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(value.request.expectedSourceHash)))
  )
    fail('Invalid observation record.');
  if (value.request) modelObservationSelection(value.request.views);
  if (value.request) {
    modelObservationLighting(value.request.lighting);
    modelPreviewSettingsHash(value.request.previewSettingsHash, value.request);
  }
  if (value.request) modelObservationFocus(value.request.focus);
  if (value.request) modelObservationDiagnostic(value.request.diagnostic);
  return value;
}
function save(root: string, job: ObservationJob) {
  const path = location(root, job.id);
  mkdirSync(join(root, directory), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(job), { flag: 'wx' });
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}
function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

async function retryBusy<T>(action: () => T): Promise<T> {
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (
        !(error instanceof ProjectError) ||
        error.code !== 'WORKSPACE_WRITE_BUSY' ||
        Date.now() >= deadline
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}

/** Local derived task records, not model authority or cached image evidence. */
export function listModelObservations(root: string): ObservationJob[] {
  return withWorkspaceWriteLock(root, () => {
    assertModelTransactionPaths(root, [directory]);
    if (!existsSync(join(root, directory))) return [];
    const files = readdirSync(join(root, directory)).filter((file) =>
      file.endsWith('.json'),
    );
    if (files.length > 2048) fail('Observation history exceeds budget.');
    return files.map((file) => {
      const job = read(root, `model-observation:${file.slice(0, -5)}`);
      if (job.ownerPid !== null && !alive(job.ownerPid)) {
        job.ownerPid = null;
        job.status = job.cancelRequested ? 'cancelled' : 'interrupted';
        save(root, job);
      }
      return job;
    });
  });
}

/** Capture host ownership before work; completion never consults the new current Goal. */
export async function runOwnedModelObservation<T>(
  root: string,
  getContext: () => ModelJobCompletionContext | null,
  execute: (signal: AbortSignal, observationId?: string) => Promise<T>,
  signal?: AbortSignal,
  options: {
    retryObservationId?: string;
    request?: {
      path: string;
      expectedSourceHash: string;
      previewSettingsHash?: string;
      views?: ModelObservationViewName[];
      lighting?: ModelObservationLighting;
      focus?: ModelObservationFocus;
      diagnostic?: 'uv-checker';
    };
  } = {},
): Promise<T> {
  if (options.request) {
    const request = structuredClone(options.request);
    if (
      typeof request.path !== 'string' ||
      !request.path ||
      !/^[a-f0-9]{64}$/.test(request.expectedSourceHash)
    )
      fail('Observation requires a model path and exact source hash.');
    modelObservationSelection(request.views);
    modelPreviewSettingsHash(request.previewSettingsHash, request);
    modelObservationLighting(request.lighting);
    modelObservationFocus(request.focus);
    modelObservationDiagnostic(request.diagnostic);
    options = { ...options, request };
  }
  const runs = new CompletionRunService({ projectRoot: root });
  const job = withWorkspaceWriteLock(root, () => {
    const context = getContext();
    if (!context) {
      if (options.retryObservationId)
        fail('Retry requires the original active Goal.');
      return null;
    }
    const run = runs.read(context.completionRunId);
    if (['stopping', 'stopped', 'succeeded', 'failed'].includes(run.status))
      throw new ProjectError(
        'COMPLETION_RUN_STOPPING',
        'Goal is not accepting observations.',
      );
    if (options.retryObservationId) {
      const existing = read(root, options.retryObservationId);
      if (
        existing.completion.completionRunId !== context.completionRunId ||
        !options.request ||
        !existing.request ||
        existing.request.path !== options.request.path ||
        existing.request.previewSettingsHash !==
          options.request.previewSettingsHash ||
        JSON.stringify(modelObservationSelection(existing.request.views)) !==
          JSON.stringify(modelObservationSelection(options.request.views)) ||
        JSON.stringify(modelObservationLighting(existing.request.lighting)) !==
          JSON.stringify(modelObservationLighting(options.request.lighting)) ||
        JSON.stringify(modelObservationFocus(existing.request.focus)) !==
          JSON.stringify(modelObservationFocus(options.request.focus)) ||
        modelObservationDiagnostic(existing.request.diagnostic) !==
          modelObservationDiagnostic(options.request.diagnostic)
      )
        fail(
          'Retry must retain its original Goal, model path, views, lighting/shadows and focus.',
        );
      if (
        existing.ownerPid !== null ||
        !['failed', 'cancelled', 'interrupted'].includes(existing.status)
      )
        fail(
          'Only an acknowledged failed, cancelled or interrupted observation can retry.',
        );
      if ((existing.attempt ?? 1) >= 128)
        fail('Observation retry budget exceeded.');
      existing.history ??= [];
      existing.history.push({
        attempt: existing.attempt ?? 1,
        status: existing.status,
        sourceHash: existing.request.expectedSourceHash,
      });
      existing.attempt = (existing.attempt ?? 1) + 1;
      existing.request = { ...options.request };
      existing.status = 'running';
      existing.ownerPid = process.pid;
      existing.cancelRequested = false;
      save(root, existing);
      return existing;
    }
    assertModelTransactionPaths(root, [directory]);
    if (
      existsSync(join(root, directory)) &&
      readdirSync(join(root, directory)).filter((file) =>
        file.endsWith('.json'),
      ).length >= 2048
    )
      fail('Observation history exceeds budget.');
    const record: ObservationJob = {
      version: 1,
      id: `model-observation:${randomUUID()}`,
      completion: { ...context },
      ownerPid: process.pid,
      status: 'running',
      cancelRequested: false,
      request: options.request ? { ...options.request } : undefined,
      attempt: 1,
      history: [],
    };
    save(root, record);
    return record;
  });
  const controller = new AbortController();
  const combined = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;
  let pollingError: unknown;
  const timer = job
    ? setInterval(() => {
        try {
          if (read(root, job.id).cancelRequested) controller.abort();
        } catch (error) {
          pollingError = error;
          controller.abort();
        }
      }, 25)
    : undefined;
  timer?.unref();
  let status: ObservationJob['status'] = 'failed';
  try {
    if (job)
      runs.link(
        job.completion.completionRunId,
        'observations',
        job.id,
        job.completion.planStepId,
      );
    combined.throwIfAborted();
    const result = await execute(combined, job?.id);
    if (job && read(root, job.id).cancelRequested) controller.abort();
    if (pollingError) throw pollingError;
    combined.throwIfAborted();
    status = 'succeeded';
    return result;
  } catch (error) {
    if (!job) throw error;
    throw new ProjectError(
      error instanceof ProjectError
        ? error.code
        : error instanceof ModelDocumentError
          ? error.diagnostic.code
          : combined.aborted
            ? 'MODEL_OBSERVATION_CANCELLED'
            : 'MODEL_OBSERVATION_FAILED',
      error instanceof Error ? error.message : 'Model observation failed.',
      {
        observationId: job.id,
        attempt: job.attempt ?? 1,
        ...(error instanceof ModelDocumentError
          ? { diagnostic: error.diagnostic }
          : {}),
        ...(error instanceof ProjectError && error.details !== undefined
          ? { cause: error.details }
          : {}),
      },
    );
  } finally {
    if (timer) clearInterval(timer);
    // execute must settle only after its native process closes and scratch is released.
    if (job)
      await retryBusy(() =>
        withWorkspaceWriteLock(root, () => {
          const current = read(root, job.id);
          current.status =
            combined.aborted || current.cancelRequested ? 'cancelled' : status;
          current.ownerPid = null;
          save(root, current);
          if (status === 'succeeded' && current.cancelRequested)
            throw new ProjectError(
              'MODEL_OBSERVATION_CANCELLED',
              'Observation cancelled before completion acknowledgement.',
              { observationId: job.id, attempt: current.attempt ?? 1 },
            );
        }),
      );
  }
}

export async function stopGoalModelObservations(root: string, runId: string) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const owned = (await retryBusy(() => listModelObservations(root))).filter(
      (job) => job.completion.completionRunId === runId,
    );
    for (const job of owned)
      if (job.ownerPid !== null)
        await retryBusy(() =>
          withWorkspaceWriteLock(root, () => {
            const current = read(root, job.id);
            current.cancelRequested = true;
            save(root, current);
          }),
        );
    if (
      (await retryBusy(() => listModelObservations(root)))
        .filter((job) => job.completion.completionRunId === runId)
        .every((job) => job.ownerPid === null)
    )
      return;
    if (Date.now() >= deadline)
      throw new ProjectError(
        'MODEL_GOAL_STOP_PENDING',
        '模型观察尚未确认退出，Goal 保持正在停止。',
      );
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
