import type { ComponentDescriptor } from '../capabilities/capability-registry.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import { uninitializedComponentFields } from '../resource-validation/component-required-fields.ts';

/** Report schema additions that were never initialized in existing authored data.
 * Structural inspection never mutates the scene. The native runtime separately
 * requires every declared field on a custom component instance.
 */
export function sceneComponentFieldDiagnostics(
  scene: SceneDocument,
  descriptors: readonly ComponentDescriptor[],
  path: string,
) {
  const fields = new Map(
    descriptors.map((descriptor) => [descriptor.type, descriptor.fields]),
  );
  return Array.from(
    uninitializedComponentFields(scene.objects, fields),
    (issue) => ({
      code: 'SCENE_COMPONENT_FIELDS_UNINITIALIZED',
      severity: 'warning' as const,
      path,
      sceneId: scene.id,
      ...issue,
      message: `组件未显式初始化已登记字段：${issue.missingFields.join('、')}。原生运行要求显式字段，请在此实例补齐后再预览或交付。`,
    }),
  );
}
