import { ProjectError } from '../contracts/project.ts';
import { validNativeGameFlow, type NativeGameFlow } from '../contracts/native-game-flow.ts';
export function compileGameFlow(value: unknown, persistence: unknown, systems: readonly {id: string}[]): NativeGameFlow | undefined {
  if (value === undefined) return undefined;
  if (!validNativeGameFlow(value)) throw new ProjectError('SDK_GAME_FLOW_SCHEMA','Expected explicit native-game-flow/1 scalar fields or /2 structured shapes, defaults and restart policy.');
  if (persistence !== 'native-persistence-mailbox/2') throw new ProjectError('SDK_GAME_FLOW_UNAVAILABLE','Game flow requires explicit mailbox/2.');
  if (!systems.some(s => s.id === value.system)) throw new ProjectError('SDK_GAME_FLOW_PERMISSION','Game flow owner must be a declared schedule system.');
  return structuredClone(value);
}
