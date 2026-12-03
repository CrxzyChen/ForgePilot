import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-instance.schema.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';
import { deferredSchemaValidator } from './deferred-schema-validator.ts';

const instance = deferredSchemaValidator(() =>
  new Ajv2020({ allErrors: true, strict: true }).compile(schema),
);

/** Validate the merged source candidate using the installed clock's instance contract. */
export function validateNativeAnimationClockAuthoring(
  type: string,
  data: Record<string, unknown>,
): void {
  if (type !== 'animation:clock') return;
  const { speedNumerator, speedDenominator, ...fields } = data;
  const value = {
    ...fields,
    speed: { numerator: speedNumerator, denominator: speedDenominator },
  };
  if (!instance.validate(value)) {
    const error = instance.validate.errors?.[0];
    const path = (error?.instancePath ?? '')
      .replace('/speed/numerator', '/speedNumerator')
      .replace('/speed/denominator', '/speedDenominator');
    throw new ProjectError(
      'NATIVE_ANIMATION_CLOCK_INVALID',
      `animation:clock${path} 不符合动画时钟合同：${error?.message ?? '无效组件数据'}。`,
      { componentType: type, path, errors: instance.validate.errors },
    );
  }
  if ((speedNumerator as number) > 16 * (speedDenominator as number))
    throw new ProjectError(
      'NATIVE_ANIMATION_CLOCK_INVALID',
      'animation:clock/speedNumerator 播放倍率必须在 0–16 之间。',
      { componentType: type, path: '/speedNumerator' },
    );
}
