import type { AnimationCommandInputs, AnimationQueryRequest, AnimationSourcePreview, HistoryCommandInputs, HistoryCommandResults, AnimationCommandResults, StudioCommandRequest, StudioCommandResponse } from '../../studio/contracts/commands/index.ts';

const compression: AnimationCommandInputs['animation.compress.preview'] = {
  path: 'animations/sample.animation.json',
  expectedSourceHash: 'a'.repeat(64),
  translationError: 0.01,
  rotationErrorRadians: 0.01,
  scaleError: 0.01,
  sampleStepTicks: 1,
};
const preview: AnimationQueryRequest<'animation.compress.preview'> = {
  requestId: 'request-1',
  command: 'animation.compress.preview',
  input: compression,
};
// @ts-expect-error Required tolerances cannot be omitted.
const missing: AnimationCommandInputs['animation.compress.preview'] = {
  path: '',
  expectedSourceHash: '',
};
// @ts-expect-error Hashes are required for revision-bound reads.
const missingRevision: AnimationCommandInputs['animation.query'] = { path: '' };
// @ts-expect-error An unknown command cannot cross the typed query boundary.
type UnknownCommand = AnimationQueryRequest<'animation.nonexistent'>;
// @ts-expect-error Command and input are correlated for a concrete invocation.
const wrongInput: AnimationQueryRequest<'animation.query'> = preview;
export type ContractNegativeCase = UnknownCommand;
void [preview, missing, missingRevision, wrongInput];

// @ts-expect-error A write proposal must carry the file revision being replaced.
const unguardedWrite: AnimationSourcePreview['operations'][number] = {
  command: 'project.file.write',
  input: { path: 'animations/sample.animation.json', content: '{}' },
};
const arbitraryUndo: HistoryCommandInputs['history.undo'] = {
  // @ts-expect-error History selects its owned transaction; callers cannot select one.
  transactionId: 'other',
};
// @ts-expect-error Domain history does not return an unrelated transaction payload.
const historyPayload: HistoryCommandResults['history.redo'] = {
  transactionId: 'other',
};
void [unguardedWrite, arbitraryUndo, historyPayload];

export function assertAnimationResults(
  query: AnimationCommandResults['animation.query'],
  sample: AnimationCommandResults['animation.sample'],
  preview: AnimationCommandResults['animation.morph.preview'],
) {
  const nodeId: string = query.source.nodes[0].id;
  const matrixElement: number = sample.nodeMatrices[0].matrix[0];
  // @ts-expect-error Queries contain authored source data, not renderer handles.
  const rendererHandle = query.rendererHandle;
  // @ts-expect-error Sampling and source queries have distinct result shapes.
  const confused: AnimationCommandResults['animation.query'] = sample;
  // @ts-expect-error A validated morph proposal payload is structured data.
  const malformed: (typeof preview.operations)[number]['input']['morph'] =
    'not a morph set';
  return { nodeId, matrixElement, rendererHandle, confused, malformed };
}

// @ts-expect-error Even the whole request union keeps command and input correlated.
const mismatchedRequest: StudioCommandRequest = {
  command: 'history.undo',
  input: { id: 'asset:other' },
};
const failedSample: StudioCommandResponse<'animation.sample'> = {
  ok: false,
  error: {
    code: 'ANIMATION_SOURCE_STALE',
    message: 'Read the current revision.',
  },
};
void [mismatchedRequest, failedSample];
