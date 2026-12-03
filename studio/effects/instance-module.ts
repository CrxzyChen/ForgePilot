import type { assembleEffectApplication } from './effect-application.ts';
import { digest, fail, hash, semantic } from '../asset-library/files.ts';

export type EffectAssembly = ReturnType<typeof assembleEffectApplication>;

/** The existing semantic instance identity owns one deterministic project module. */
export function effectInstanceLocation(instanceId: string) {
  semantic(instanceId);
  if (instanceId.length > 100) fail('效果实例身份超出预算。');
  const key = hash(instanceId).slice(0, 24);
  return {
    moduleId: 'effect:' + key,
    modulePath: 'scripts/effects/' + key + '.ts',
  };
}

/** Complete generated definition, shared by first application and explicit rebinding.
 * This does not execute or parse arbitrary project JavaScript. */
export function effectInstanceModule(
  assembly: EffectAssembly,
  frameworkHash: string,
): Buffer {
  digest(assembly.sourceHash);
  digest(frameworkHash);
  return Buffer.from(
    "import { prepareEffect, type EffectDefinition, type EffectBindings } from '../engine/composite-effect.ts';\n" +
      'export const sourceHash = ' +
      JSON.stringify(assembly.sourceHash) +
      ';\n' +
      'export const frameworkHash = ' +
      JSON.stringify(frameworkHash) +
      ';\n' +
      'export const source: EffectDefinition = ' +
      JSON.stringify(assembly.source) +
      ';\n' +
      'export const binding: EffectBindings = ' +
      JSON.stringify(assembly.binding) +
      ';\n' +
      'export const prepared = prepareEffect(sourceHash, source, binding);\n',
  );
}
