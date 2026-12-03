import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import type { NativeAnimationSource } from '../contracts/compiled-project.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/native-animation-clock-source.schema.json' with { type: 'json' };
import componentSchema from '../../schemas/native-animation-clock-component.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true, strict: true }).compile(schema));
function fail(detail: string): never {
  throw new ProjectError('NATIVE_ANIMATION_INVALID', detail);
}
export function nativeAnimationSelection(value: unknown, version: unknown) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Expected animation selection.');
  const v = value as Record<string, unknown>;
  if (v.version === 'native-scene-animation/3') {
    const fields=['version','source','skins','controllers','controllerHash'];
    if (!['game-project/9','game-project/10'].includes(String(version)) || Object.keys(v).length !== fields.length
      || fields.some(k=>!Object.hasOwn(v,k)) || typeof v.controllerHash !== 'string' || !/^[a-f0-9]{64}$/u.test(v.controllerHash))
      fail('Full controllers require project /9 and exact pinned selection /3.');
    for (const k of ['source','skins','controllers']) {
      const p=v[k];
      if (typeof p !== 'string' || p.length>240 || !/^animations\/[a-zA-Z0-9_./-]+\.json$/u.test(p)
        || p.split('/').some(s=>!s||s==='.'||s==='..')) fail('Expected portable controller JSON resource path.');
    }
    return {source:v.source as string,skins:v.skins as string,controllers:v.controllers as string,controllerHash:v.controllerHash};
  }
  if (
    Object.keys(v).some(
      (k) =>
        !(
          v.version === 'native-scene-animation/2'
            ? ['version', 'source', 'skins']
            : ['version', 'source']
        ).includes(k),
    ) ||
    !['native-scene-animation/1', 'native-scene-animation/2'].includes(
      String(v.version),
    ) ||
    (v.version === 'native-scene-animation/2' &&
      !['game-project/7', 'game-project/8', 'game-project/9', 'game-project/10'].includes(String(version))) ||
    ![
      'game-project/5',
      'game-project/6',
      'game-project/7',
      'game-project/8',
      'game-project/9',
      'game-project/10',
    ].includes(String(version))
  )
    fail(
      'Animation clocks require explicit native-scene-animation/1 and project /5 through /8.',
    );
  if (
    typeof v.source !== 'string' ||
    v.source.length > 256 ||
    !v.source.endsWith('.json') ||
    // eslint-disable-next-line no-control-regex -- Portable SDK paths intentionally reject ASCII controls.
    /[\\:\x00-\x1f]/u.test(v.source) ||
    v.source.split('/').some((p) => !p || p === '../runtime' || p === '..')
  )
    fail('Expected portable project-relative JSON path.');
  if (
    v.version === 'native-scene-animation/2' &&
    (typeof v.skins !== 'string' ||
      v.skins.length > 256 ||
      !v.skins.endsWith('.json') ||
      // eslint-disable-next-line no-control-regex -- Portable SDK paths intentionally reject ASCII controls.
      /[\\:\x00-\x1f]/u.test(v.skins) ||
      v.skins.split('/').some((p) => !p || p === '../runtime' || p === '..'))
  )
    fail('Expected portable skin binding source.');
  return {
    source: v.source,
    skins:
      v.version === 'native-scene-animation/2'
        ? (v.skins as string)
        : undefined,
  };
}
export function compileNativeAnimation(
  value: unknown,
  components: NativeOpenCommand['components'],
): NativeAnimationSource {
  if (!validate.validate(value)) fail(JSON.stringify(validate.validate.errors));
  const source = value as NativeAnimationSource;
  const catalogs = new Map(source.catalog.map((c) => [c.id, c]));
  if (
    catalogs.size !== source.catalog.length ||
    source.catalog.some(
      (c) => new Set(c.clips.map((clip) => clip.id)).size !== c.clips.length,
    )
  )
    fail('Duplicate animation or clip identity.');
  const clocks = components.filter(
    ([, c]) => c.component_type === 'animation:clock',
  );
  const byKey = new Map(clocks.map(([k, c]) => [JSON.stringify(k), c]));
  const ids = new Set<string>(),
    keys = new Set<string>();
  if (clocks.length !== source.bindings.length)
    fail('Clock binding set differs from scene.');
  for (const binding of source.bindings) {
    const key = JSON.stringify({
      object: binding.key.object,
      component: binding.key.component,
    });
    const clock = byKey.get(key),
      catalog = catalogs.get(binding.animation);
    if (
      ids.has(binding.id) ||
      keys.has(key) ||
      !catalog ||
      !clock ||
      clock.enabled === false ||
      clock.value.instanceId !== binding.id ||
      clock.value.animationId !== binding.animation ||
      !catalog.clips.some((c) => c.id === clock.value.clipId)
    )
      fail('Invalid scene clock binding.');
    ids.add(binding.id);
    keys.add(key);
  }
  return source;
}
export function installAnimationSchema(registry: Record<string, unknown>) {
  const components = registry.components;
  if (
    !Array.isArray(components) ||
    components.some((c) => c?.type === 'animation:clock')
  )
    fail('Project registry cannot override the engine clock schema.');
  return {
    ...registry,
    components: [...components, structuredClone(componentSchema)],
  };
}
