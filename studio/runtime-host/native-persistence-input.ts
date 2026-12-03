import { validNativeGameFlowTransfer } from '../contracts/native-game-flow.ts';
import type { NativePersistenceYield, NativePersistenceDelivery } from '../contracts/session-data.ts';
import { ProjectError } from '../contracts/project.ts';

export function validNativePersistenceYield(
  value: unknown,
  boundary: 'yield/1' | undefined,
  requested: number,
  committed: number,
  failed: boolean,
  version: NativePersistenceYield['version'] = 'native-persistence-yield/1',
): boolean {
  if (value === undefined) return true;
  if (
    boundary !== 'yield/1' ||
    failed ||
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  )
    return false;
  const v = value as NativePersistenceYield;
  if (
    Object.keys(v).sort().join(',') !== 'pending,remaining_frames,version' ||
    v.version !== version ||
    v.remaining_frames !== requested - committed ||
    !Array.isArray(v.pending) ||
    v.pending.length < 1 ||
    v.pending.length > 16
  )
    return false;
  const seen = new Set<string>();
  return v.pending.every((p) => {
    if (
      !p ||
      typeof p !== 'object' ||
      Array.isArray(p) ||
      Object.keys(p).sort().join(',') !==
        (p.operation === 'scene'
          ? (p.game_flow === undefined ? 'id,operation,outcome,scene,system' : 'game_flow,id,operation,outcome,scene,system')
          : 'id,operation,outcome,slot,system') ||
      typeof p.id !== 'string' ||
      !/^save:(0|[1-9][0-9]*)$/.test(p.id) ||
      !Number.isSafeInteger(Number(p.id.slice(5))) ||
      seen.has(p.id) ||
      p.outcome !== null ||
      (p.operation === 'scene'
        ? version !== 'native-persistence-yield/2' ||
          typeof p.scene !== 'string' ||
          p.scene.length > 256 ||
          !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(p.scene)
        : !['save', 'load'].includes(p.operation) ||
          typeof p.slot !== 'string' ||
          !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(p.slot)) ||
      typeof p.system !== 'string' ||
      p.system.length > 256 ||
      !/^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/.test(p.system)
    )
      return false;
    if (p.operation === 'scene' && p.game_flow !== undefined && !validNativeGameFlowTransfer(p.game_flow)) return false;
    seen.add(p.id);
    return true;
  });
}

export function copyNativePersistenceDelivery(
  value: NativePersistenceDelivery | undefined,
): NativePersistenceDelivery | undefined {
  if (value === undefined) return undefined;
  const fail = () => {
    throw new ProjectError(
      'NATIVE_PERSISTENCE_INPUT_INVALID',
      'Expected session-scoped, unique, bounded persistence outcomes.',
    );
  };
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
  const keys = (v: object, expected: string) =>
    Object.keys(v).sort().join(',') === expected;
  if (
    !record(value) ||
    !keys(value, 'inputs,session') ||
    typeof value.session !== 'string' ||
    !/^session:[a-zA-Z0-9_-]{1,120}$/.test(value.session) ||
    !Array.isArray(value.inputs) ||
    value.inputs.length > 16
  )
    fail();
  const seen = new Set<string>();
  for (const input of value.inputs) {
    if (
      !record(input) ||
      !keys(input, 'id,outcome') ||
      typeof input.id !== 'string' ||
      !/^save:(0|[1-9][0-9]*)$/.test(input.id) ||
      !Number.isSafeInteger(Number(input.id.slice(5))) ||
      seen.has(input.id) ||
      !record(input.outcome)
    )
      fail();
    seen.add(input.id);
    const result = input.outcome;
    if (result.status === 'saved' || result.status === 'loaded') {
      if (
        !keys(result, 'status,tick') ||
        !Number.isSafeInteger(result.tick) ||
        result.tick < 0
      )
        fail();
    } else if (result.status === 'missing') {
      if (!keys(result, 'status')) fail();
    } else if (result.status === 'failed') {
      if (
        !keys(result, 'code,status') ||
        typeof result.code !== 'string' ||
        !/^[A-Z0-9_]{1,64}$/.test(result.code)
      )
        fail();
    } else fail();
  }
  return structuredClone(value);
}
