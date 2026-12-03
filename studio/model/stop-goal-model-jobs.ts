import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ModelBuildJobs } from './model-build-jobs.ts';
import { ProjectError } from '../contracts/project.ts';
import { stopGoalModelObservations } from './model-observation-jobs.ts';

/** Cancels only recorded ownership, never all work in a project or server. */
export async function stopGoalModelJobs(projectRoot: string, runId: string) {
  const [, builds] = await Promise.all([
    stopGoalModelObservations(projectRoot, runId),
    stopGoalModelBuilds(projectRoot, runId),
  ]);
  return builds;
}

async function stopGoalModelBuilds(projectRoot: string, runId: string) {
  if (!existsSync(join(projectRoot, '.aigame/model-jobs'))) return [];
  const jobs = new ModelBuildJobs(projectRoot);
  const deadline = Date.now() + 5000;
  for (;;) {
    const owned = jobs
      .list()
      .filter((job) => job.completion?.completionRunId === runId);
    for (const job of owned)
      if (job.status === 'queued' || job.status === 'running')
        jobs.cancel(job.id);
    const current = jobs
      .list()
      .filter((job) => job.completion?.completionRunId === runId);
    if (
      current.every(
        (job) =>
          job.ownerPid === null && !['queued', 'running'].includes(job.status),
      )
    )
      return current;
    if (Date.now() >= deadline)
      throw new ProjectError(
        'MODEL_GOAL_STOP_PENDING',
        '模型构建尚未确认退出，Goal 保持正在停止，可重试核对。',
      );
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
