import type { ValidateFunction } from 'ajv';

/** Static schema ownership stays with this module/process, never with inputs. */
export function deferredSchemaValidator<T>(
  compile: () => ValidateFunction<T>,
): { readonly validate: ValidateFunction<T> } {
  let compiled: ValidateFunction<T> | undefined;
  return {
    get validate() {
      // A failed compile must propagate and must not become cached success.
      return (compiled ??= compile());
    },
  };
}
