import type { ErrorObject } from 'ajv';

/** AJV reports the containing object for required/additional properties. */
export function animationDiagnosticPath(
  error: ErrorObject | undefined,
): string {
  if (!error) return '/';
  const field =
    error.keyword === 'required'
      ? error.params.missingProperty
      : error.keyword === 'additionalProperties'
        ? error.params.additionalProperty
        : undefined;
  if (typeof field === 'string') {
    return `${error.instancePath}/${field.replaceAll('~', '~0').replaceAll('/', '~1')}`;
  }
  return error.instancePath || '/';
}
