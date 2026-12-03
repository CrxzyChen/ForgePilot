import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ProjectSocketAttachment } from './animation-socket-snapshot.ts';
import { projectSocketSnapshot } from './animation-socket-snapshot.ts';
import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';
import { invertAnimationMatrix } from '../engine-math/animation-math.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
export type AnimationSocketBinding = Omit<
  ProjectSocketAttachment,
  'objectId'
> & { schemaVersion: '1.0.0' };
import { ANIMATION_SOCKET_BINDING_SCHEMA } from './animation-socket-binding-schema.ts';
export { ANIMATION_SOCKET_BINDING_SCHEMA } from './animation-socket-binding-schema.ts';
const validate = deferredSchemaValidator(() => new Ajv2020({
  allErrors: true,
}).compile<AnimationSocketBinding>(ANIMATION_SOCKET_BINDING_SCHEMA));
export function parseAnimationSocketBinding(
  value: unknown,
): AnimationSocketBinding {
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_SOCKET_BINDING',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid socket binding.',
      })),
    );
  invertAnimationMatrix(value.localMatrix);
  return structuredClone(value);
}
/** Internal authoring field adapter. Disabled components do not drive a follower;
 * enabled references still require an enabled owner and one unambiguous mesh. */
export function sceneSocketAttachments(
  scene: Pick<SceneDocument, 'objects'>,
): ProjectSocketAttachment[] {
  const result: ProjectSocketAttachment[] = [];
  for (const object of scene.objects) {
    if (object.enabled === false) continue;
    for (const component of object.components) {
      if (
        component.enabled === false ||
        component.type !== 'render:mesh3d' ||
        component.data.socketBinding === undefined
      )
        continue;
      const binding = parseAnimationSocketBinding(component.data.socketBinding);
      const owner = scene.objects.find(
        (o) => o.id === binding.ownerObjectId && o.enabled !== false,
      );
      if (
        !owner?.components.some(
          (c) =>
            c.id === binding.ownerComponentId &&
            c.type === 'render:mesh3d' &&
            c.enabled !== false,
        )
      )
        throw new RangeError('Socket binding owner is missing or disabled.');
      if (object.id === owner.id)
        throw new RangeError('Socket binding cannot follow itself.');
      result.push({ ...binding, objectId: object.id });
      if (result.length > 256)
        throw new RangeError('Scene socket attachment budget exceeded.');
    }
  }
  return result;
}

export function projectSceneSocketSnapshot(
  snapshot: RuntimeRenderSnapshot,
  scene: SceneDocument,
  read: Parameters<typeof projectSocketSnapshot>[2],
): RuntimeRenderSnapshot {
  const attachments = sceneSocketAttachments(scene);
  return attachments.length
    ? projectSocketSnapshot(snapshot, attachments, read)
    : snapshot;
}
