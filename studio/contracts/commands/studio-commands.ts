import type { AssetCommandInputs, AssetCommandResults } from './asset-jobs.ts';
import type { ChangeCommandInputs, ChangeCommandResults } from './changesets.ts';
import type { HistoryCommandInputs, HistoryCommandResults } from './history.ts';
import type { ModelJobCommandInputs, ModelJobCommandResults } from './model-jobs.ts';
import type { AnimationCommandInputs } from './animation-inputs.generated.ts';
import type { AnimationCommandResults } from './animation-command-results.ts';
import type { CommandResult } from './result.ts';

/** R9's frozen five domains. Other workspace commands remain outside this map. */
export interface StudioCommandInputs
  extends
    AssetCommandInputs,
    ChangeCommandInputs,
    HistoryCommandInputs,
    ModelJobCommandInputs,
    AnimationCommandInputs {}

export interface StudioCommandResults
  extends
    AssetCommandResults,
    ChangeCommandResults,
    HistoryCommandResults,
    ModelJobCommandResults,
    AnimationCommandResults {}

export type StudioCommand = keyof StudioCommandInputs;

/** Distributive mapping preserves command/input correlation for queued requests. */
export type StudioCommandRequest<C extends StudioCommand = StudioCommand> = {
  [K in C]: { command: K; input: StudioCommandInputs[K] };
}[C];

export type StudioCommandResponse<C extends StudioCommand> = CommandResult<
  StudioCommandResults[C]
>;
