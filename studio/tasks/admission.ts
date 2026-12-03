/** Admission policy only. Executors retain their slot until actual resource release. */
export type TaskPriority = 'interactive' | 'batch';
export type TaskIdentity = {
  ownerId: string;
  projectId: string;
  generation: number;
  attempt: number;
  requestId: string;
  chain: 'runtime' | 'changeset' | 'model' | 'animation';
};
export type TaskRequest = TaskIdentity & {
  priority: TaskPriority;
  timeoutMs: number;
  /** A session's ticks use one stream; previews must not impersonate an ordered stream. */
  orderedStream?: string;
};
export type TaskStopReason =
  | 'cancelled'
  | 'timeout'
  | 'queue-timeout'
  | 'owner-closed';
export type TaskRecord = TaskRequest & {
  id: string;
  sequence: number;
  submittedAt: number;
  deadline: number;
  status: 'queued' | 'running' | 'stopping';
  stopReason?: TaskStopReason;
};
export type AdmissionState = {
  epoch: string;
  sequence: number;
  interactiveStreak: number;
  tasks: TaskRecord[];
};
export type AdmissionEvent =
  | { type: 'start'; task: TaskRecord }
  | { type: 'stop'; task: TaskRecord; reason: TaskStopReason }
  | { type: 'removed'; task: TaskRecord; reason: TaskStopReason };

export const TASK_BUDGET = Object.freeze({
  concurrency: 2,
  projectConcurrency: 2,
  waiting: 16,
  queueTimeoutMs: 10000,
  interactiveBurst: 4,
});

export class TaskAdmissionError extends Error {
  readonly code: 'TASK_BUSY' | 'TASK_INPUT';
  constructor(code: 'TASK_BUSY' | 'TASK_INPUT', message: string) {
    super(message);
    this.name = 'TaskAdmissionError';
    this.code = code;
  }
}

export function createAdmissionState(epoch: string): AdmissionState {
  if (!epoch || epoch.length > 128)
    throw new TaskAdmissionError('TASK_INPUT', 'Invalid scheduler epoch.');
  return { epoch, sequence: 0, interactiveStreak: 0, tasks: [] };
}

function validate(request: TaskRequest, now: number) {
  const ids = [request.ownerId, request.projectId, request.requestId];
  if (request.orderedStream !== undefined) ids.push(request.orderedStream);
  if (
    ids.some((id) => typeof id !== 'string' || !id || id.length > 512) ||
    !['runtime', 'changeset', 'model', 'animation'].includes(request.chain) ||
    !['interactive', 'batch'].includes(request.priority) ||
    !Number.isSafeInteger(request.generation) ||
    request.generation < 0 ||
    !Number.isSafeInteger(request.attempt) ||
    request.attempt < 1 ||
    !Number.isSafeInteger(request.timeoutMs) ||
    request.timeoutMs < 1 ||
    // Discovery subtracts elapsed time before submission. The changeset adapter
    // independently checks this remaining deadline against source-admitted capacity.
    (request.timeoutMs > 60000 && !(request.chain === 'changeset' && request.timeoutMs <= 180000)) ||
    !Number.isFinite(now) ||
    now < 0 ||
    (request.chain === 'runtime' && !request.orderedStream) ||
    (request.chain !== 'runtime' && request.orderedStream !== undefined)
  ) {
    throw new TaskAdmissionError(
      'TASK_INPUT',
      'Invalid task identity, deadline or ordered stream.',
    );
  }
}

function sameStream(a: TaskRecord, b: TaskRecord) {
  return (
    a.orderedStream !== undefined &&
    a.orderedStream === b.orderedStream &&
    a.ownerId === b.ownerId &&
    a.projectId === b.projectId &&
    a.generation === b.generation
  );
}

/** Called under the coordinator's exclusive ownership; never awaits or runs computation. */
export function advanceAdmission(
  state: AdmissionState,
  now: number,
): AdmissionEvent[] {
  const events: AdmissionEvent[] = [];
  // Cancellation removes queued entries; iterating the live array would skip neighbours.
  const observed = [...state.tasks];
  for (const task of observed) {
    if (task.status === 'stopping') continue;
    const reason =
      now >= task.deadline
        ? 'timeout'
        : task.status === 'queued' &&
            now - task.submittedAt >= TASK_BUDGET.queueTimeoutMs
          ? 'queue-timeout'
          : null;
    if (reason)
      events.push(...stopAdmission(state, task.id, task.ownerId, reason));
  }
  for (;;) {
    const running = state.tasks.filter((task) => task.status !== 'queued');
    if (running.length >= TASK_BUDGET.concurrency) break;
    const eligible = state.tasks.filter(
      (task) =>
        task.status === 'queued' &&
        running.filter((other) => other.projectId === task.projectId).length <
          TASK_BUDGET.projectConcurrency &&
        !state.tasks.some(
          (other) => other.sequence < task.sequence && sameStream(other, task),
        ),
    );
    const batch = eligible.find((task) => task.priority === 'batch');
    const interactive = eligible.find(
      (task) => task.priority === 'interactive',
    );
    const selected =
      interactive &&
      (!batch || state.interactiveStreak < TASK_BUDGET.interactiveBurst)
        ? interactive
        : batch;
    if (!selected) break;
    state.interactiveStreak =
      selected.priority === 'interactive' && batch
        ? state.interactiveStreak + 1
        : 0;
    selected.status = 'running';
    events.push({ type: 'start', task: { ...selected } });
  }
  return events;
}

/** Admission does not silently drop older ticks or coalesce requests. */
export function submitAdmission(
  state: AdmissionState,
  request: TaskRequest,
  now: number,
) {
  validate(request, now);
  // Advance is a separate operation: rejection must never consume unreported start events.
  if (
    state.tasks.filter((task) => task.status === 'queued').length >=
    TASK_BUDGET.waiting
  ) {
    throw new TaskAdmissionError(
      'TASK_BUSY',
      'Heavy task waiting budget exhausted.',
    );
  }
  const sequence = ++state.sequence;
  const task: TaskRecord = {
    ownerId: request.ownerId,
    projectId: request.projectId,
    generation: request.generation,
    attempt: request.attempt,
    requestId: request.requestId,
    chain: request.chain,
    priority: request.priority,
    timeoutMs: request.timeoutMs,
    ...(request.orderedStream === undefined
      ? {}
      : { orderedStream: request.orderedStream }),
    id: `task:${state.epoch}:${sequence}`,
    sequence,
    submittedAt: now,
    deadline: now + request.timeoutMs,
    status: 'queued',
  };
  state.tasks.push(task);
  return { id: task.id, events: advanceAdmission(state, now) };
}

/** Cancel acknowledges immediately; stopping tasks continue consuming capacity. */
export function stopAdmission(
  state: AdmissionState,
  id: string,
  ownerId: string,
  reason: TaskStopReason = 'cancelled',
): AdmissionEvent[] {
  const task = state.tasks.find(
    (task) => task.id === id && task.ownerId === ownerId,
  );
  if (!task || task.status === 'stopping') return [];
  if (task.status === 'queued') {
    state.tasks.splice(state.tasks.indexOf(task), 1);
    return [{ type: 'removed', task: { ...task }, reason }];
  }
  task.status = 'stopping';
  task.stopReason = reason;
  return [{ type: 'stop', task: { ...task }, reason }];
}

/** Must only be called after executor termination/close, not after sending cancellation. */
export function releaseAdmission(
  state: AdmissionState,
  id: string,
  ownerId: string,
  now: number,
) {
  const task = state.tasks.find(
    (task) => task.id === id && task.ownerId === ownerId,
  );
  if (!task || task.status === 'queued')
    return { acceptResult: false, events: [] as AdmissionEvent[] };
  const acceptResult = task.status === 'running' && now < task.deadline;
  state.tasks.splice(state.tasks.indexOf(task), 1);
  return { acceptResult, events: advanceAdmission(state, now) };
}

export function closeAdmissionOwner(
  state: AdmissionState,
  ownerId: string,
): AdmissionEvent[] {
  return state.tasks
    .filter((task) => task.ownerId === ownerId)
    .flatMap((task) => stopAdmission(state, task.id, ownerId, 'owner-closed'));
}

/** Project switching invalidates only this host's old project generation. */
export function invalidateAdmissionGeneration(
  state: AdmissionState,
  scope: Pick<TaskIdentity, 'ownerId' | 'projectId' | 'generation'>,
): AdmissionEvent[] {
  return state.tasks
    .filter(
      (task) =>
        task.ownerId === scope.ownerId &&
        task.projectId === scope.projectId &&
        task.generation === scope.generation,
    )
    .flatMap((task) => stopAdmission(state, task.id, scope.ownerId));
}
