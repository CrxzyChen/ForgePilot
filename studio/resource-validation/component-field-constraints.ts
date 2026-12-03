import type { ComponentField } from '../contracts/component-definitions.ts';

/** The caller has checked the value against its declared field type. */
export function satisfiesComponentFieldConstraints(field: ComponentField, value: unknown): boolean {
  const limits = field.constraints;
  const axes =
    field.type === 'vec2'
      ? ['x', 'y']
      : field.type === 'vec3'
        ? ['x', 'y', 'z']
        : [];
  const numbers =
    typeof value === 'number'
      ? [value]
      : axes.map((axis) => (value as Record<string, number>)[axis]!);
  const invalid = numbers.some(
    (n) =>
      !Number.isFinite(n) ||
      (limits?.minimum !== undefined && n < limits.minimum) ||
      (limits?.maximum !== undefined && n > limits.maximum) ||
      (limits?.gpuFinite && !Number.isFinite(Math.fround(n))) ||
      (limits?.positiveNormal &&
        !(Math.fround(n) >= 2 ** -126 && Number.isFinite(Math.fround(n)))),
  );
  const squared = limits?.nonzeroVector
    ? numbers.reduce((sum, n) => sum + n * n, 0)
    : 1;
  return !(
    invalid ||
    !Number.isFinite(squared) ||
    squared <= 1e-24 ||
    (limits?.enum && !limits.enum.includes(value as string)) ||
    (limits?.resourceCatalog &&
      value !== '' &&
      !limits.resourceCatalog.includes(value as string)) ||
    (limits?.rgbaColor &&
      !/^#[\da-f]{6}(?:[\da-f]{2})?$/iu.test(String(value))) ||
    (limits?.opaqueColor && !/^#[\da-f]{6}(?:ff)?$/iu.test(String(value)))
  );
}
