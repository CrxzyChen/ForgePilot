/** Node/Electron hosts support raw JSON primitives; keep this local until the
 * project's TypeScript standard library declares that runtime API. */
export function preserveNativeJsonNumber(
  _key: string,
  value: unknown,
): unknown {
  return Object.is(value, -0)
    ? (JSON as typeof JSON & { rawJSON(text: string): unknown }).rawJSON('-0')
    : value;
}
