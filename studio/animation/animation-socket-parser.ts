import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-sockets.schema.json' with { type: 'json' };
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { sampleAnimationSockets, type AnimationSocket } from './animation-sockets.ts';
export const ANIMATION_SOCKET_SCHEMA = schema;
export type AnimationSocketSet = {
  schemaVersion: '1.0.0';
  id: string;
  sockets: AnimationSocket[];
};
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true }).compile<AnimationSocketSet>(
  schema,
));
export function parseAnimationSocketSet(
  text: string,
  source: AnimationSource,
): AnimationSocketSet {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_SOCKET', path, message },
    ]);
  };
  if (Buffer.byteLength(text, 'utf8') > 256 * 1024)
    fail('/', 'Socket set exceeds 256 KiB.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('/', 'Invalid socket JSON.');
  }
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_SOCKET_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid socket field.',
      })),
    );
  const poses = source.skeletons.flatMap((s) =>
    s.bones.map((b) => ({ id: b.id, kind: 'bone' as const, pose: b.pose })),
  );
  const ids = new Set<string>();
  value.sockets.forEach((socket, i) => {
    if (ids.has(socket.id))
      fail(`/sockets/${i}/id`, 'Duplicate socket identity.');
    ids.add(socket.id);
    const skeleton = source.skeletons.find((s) => s.id === socket.skeletonId);
    if (!skeleton) fail(`/sockets/${i}/skeletonId`, 'Unknown skeleton.');
    if (!skeleton!.bones.some((b) => b.id === socket.boneId))
      fail(`/sockets/${i}/boneId`, 'Bone does not belong to socket skeleton.');
    try {
      sampleAnimationSockets(source, poses, [socket]);
    } catch (error) {
      fail(`/sockets/${i}/offset`, String(error));
    }
  });
  return value;
}
