import type {NativeAnimationPoseSelection, NativeAnimationPoseRequest} from '../contracts/native-animation-pose.ts';
import type {NativeAdvance} from '../contracts/session-data.ts';
import {copyNativeAnimationPoseRequests} from './native-animation-pose.ts';
import {ProjectError} from '../contracts/project.ts';

function invalid(): never {throw new ProjectError('NATIVE_ADVANCE_CONTROLLER_INVALID', 'Invalid combined committed presentation receipt.');}
export function copyNativeAnimationPoseSelections(value: unknown): NativeAnimationPoseSelection[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) invalid();
  const seen = new Set<string>();
  return Array.from(value, raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 2 || !Object.hasOwn(raw, 'instance') || !Object.hasOwn(raw, 'sourceHash')) invalid();
    const {instance, sourceHash} = raw as Record<string, unknown>;
    if (typeof instance !== 'string' || instance.length > 160 || !/^animation-instance:[a-z0-9][a-z0-9_./-]*$/u.test(instance) || typeof sourceHash !== 'string' || !/^[a-f0-9]{64}$/u.test(sourceHash) || seen.has(instance)) invalid();
    seen.add(instance); return {instance, sourceHash};
  });
}
export function nativeAdvanceControllerEnvelope(value: unknown): {
  advance: NativeAdvance; actors: unknown; pose: unknown; presentation_failure: unknown;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const row = value as Record<string, unknown>, keys = ['version', 'advance', 'actors', 'pose', 'presentation_failure'];
  if (row.version !== 'native-advance-controller/1' || Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) invalid();
  // Original complete AdvanceReceipt admission remains at the owning host.
  return row as unknown as ReturnType<typeof nativeAdvanceControllerEnvelope>;
}
export function validateAdvanceControllerPresentation(envelope: ReturnType<typeof nativeAdvanceControllerEnvelope>, expected: readonly NativeAnimationPoseRequest[] | undefined): void {
  if (envelope.advance.failure !== null) {
    if (envelope.actors !== null || envelope.pose !== null || envelope.presentation_failure !== null) invalid();
    return;
  }
  if (envelope.presentation_failure !== null) {
    const failure = envelope.presentation_failure;
    if (envelope.actors !== null || envelope.pose !== null || !failure || typeof failure !== 'object' || Array.isArray(failure)) invalid();
    const {code, detail} = failure as Record<string, unknown>;
    if (typeof code !== 'string' || !code || typeof detail !== 'string') invalid();
    throw new ProjectError(code, detail);
  }
  if (!expected || envelope.pose === null) invalid();
  const actors = copyNativeAnimationPoseRequests(envelope.actors);
  if (actors.length !== expected.length || actors.some((actor, index) => actor.instance !== expected[index]!.instance || actor.sourceHash !== expected[index]!.sourceHash || actor.actorWorld.some((lane, i) => !Object.is(lane, expected[index]!.actorWorld[i])))) invalid();
}
