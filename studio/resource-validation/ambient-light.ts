import { ModelDocumentError } from '../contracts/model-error.ts';
/** Source-level constant fill; undefined retains the historical 0.22 default. */
export function ambientIntensity(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  )
    throw new ModelDocumentError(
      'AMBIENT_LIGHT_INVALID',
      '/ambientIntensity',
      'Expected constant ambient fill in [0,1].',
    );
  return value;
}
