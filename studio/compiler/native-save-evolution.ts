import { ProjectError } from '../contracts/project.ts';
import {validNativeSaveEvolution,type NativeSaveEvolution} from '../contracts/native-save-evolution.ts';
import type {NativeGameFlow} from '../contracts/native-game-flow.ts';
export function compileSaveEvolution(value: unknown, flow: NativeGameFlow | undefined, persistence: unknown, network: unknown): NativeSaveEvolution | undefined {
  if (value===undefined) return undefined;
  if (!validNativeSaveEvolution(value)) throw new ProjectError('NATIVE_SAVE_EVOLUTION_INVALID','Expected explicit compatible identities and bounded structural progress migrations.');
  if (flow?.version!=='native-game-flow/2'||persistence!=='native-persistence-mailbox/2'||network!==undefined)
    throw new ProjectError('NATIVE_SAVE_EVOLUTION_SELECTION','Save evolution requires structured game progress and mailbox/2 without a network session.');
  return structuredClone(value);
}
