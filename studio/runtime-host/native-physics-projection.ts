import type { NativeRuntimeClient } from './adapters/native-runtime-client.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
import { validateNativeComponentObservation, type NativeObservationIdentity } from '../resource-validation/native-component-observation.ts';
import { ProjectError } from '../contracts/project.ts';

/** Cold only: observe solver-canonical bound poses before publishing the local projection.
 * No full checkpoint (physical saves are unavailable), no mutation of cached source data.
 */
export async function nativePhysicsProjectionComponents(
  client: Pick<NativeRuntimeClient, 'request'>,
  identity: NativeObservationIdentity,
  program: NativeOpenCommand,
): Promise<NativeOpenCommand['components']> {
  if (!program.physics) return program.components;
  const poses = new Map<string, NativeOpenCommand['components'][number][1]>();
  const keys = program.physics.world.bodies.map((body) => body.transform);
  for (let i = 0; i < keys.length; i += 256) {
    const batch = keys.slice(i, i + 256);
    const raw = await client.request({
      op: 'observe_components',
      request: {
        version: 'native-component-observation/1',
        session: identity.session,
        revision: identity.revision,
        expected_tick: identity.tick,
        components: batch,
      },
    });
    const observed = validateNativeComponentObservation(
      raw,
      batch,
      identity,
      false,
    );
    for (const entry of observed.components) {
      const component = entry.component;
      if (
        !component ||
        component.component_type !==
          `core:transform${program.physics.world.dimension}` ||
        !component.value ||
        typeof component.value !== 'object' ||
        Array.isArray(component.value)
      )
        throw new ProjectError(
          'NATIVE_PHYSICS_PROJECTION',
          'Missing canonical physical transform.',
        );
      poses.set(JSON.stringify([entry.key.object, entry.key.component]), {
        component_type: component.component_type,
        ...(component.enabled === false ? { enabled: false } : {}),
        value: component.value as Record<string, unknown>,
      });
    }
  }
  return program.components.map(([key, value]) => [
    key,
    poses.get(JSON.stringify([key.object, key.component])) ?? value,
  ]);
}
