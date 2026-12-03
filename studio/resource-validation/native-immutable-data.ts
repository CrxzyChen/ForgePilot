/** Called only after bounded value validation; reusing data must retain no hidden graph. */
const immutableData = new WeakSet<object>();
export function frozenData(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  if (immutableData.has(value)) return true;
  if (!Object.isFrozen(value)) return false;
  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (
    array
      ? prototype !== Array.prototype
      : prototype !== Object.prototype && prototype !== null
  )
    return false;
  const names = Reflect.ownKeys(value);
  if (array && names.length !== value.length + 1) return false;
  for (const name of names) {
    if (array && name === 'length') continue;
    if (typeof name !== 'string') return false;
    if (
      array &&
      (!Number.isInteger(Number(name)) ||
        Number(name) < 0 ||
        Number(name) >= value.length ||
        String(Number(name)) !== name)
    )
      return false;
    const field = Object.getOwnPropertyDescriptor(value, name)!;
    // Hidden references and accessors are not charged JSON data. Never retain them.
    if (
      !field.enumerable ||
      !Object.hasOwn(field, 'value') ||
      !frozenData(field.value)
    )
      return false;
  }
  immutableData.add(value);
  return true;
}
