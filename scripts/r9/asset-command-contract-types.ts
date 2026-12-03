import type { AssetCommandInputs, AssetCommandResults, CommandResult, StudioChangeSet, ChangeSetSummary } from '../../studio/contracts/commands/index.ts';

const request: AssetCommandInputs['asset.generate'] = {
  kind: 'image',
  prompt: 'test',
  outputName: 'test.png',
};
const credential: AssetCommandInputs['asset.generate'] = {
  ...request,
  // @ts-expect-error Tool input cannot provide a host credential reference.
  credentialRef: 'private',
};
// @ts-expect-error Output inspection cannot claim subjective listening.
const listening: AssetCommandResults['asset.inspect_candidate']['subjectiveListening'] = true;
const failure: CommandResult<null> = {
  ok: false,
  // @ts-expect-error Error responses need a stable machine-readable code.
  error: { message: 'failure' },
};
export function requireFullEvidence(
  summary: ChangeSetSummary,
): StudioChangeSet {
  // @ts-expect-error A discovery summary cannot replace full approval evidence.
  return summary;
}
void [request, credential, listening, failure];
