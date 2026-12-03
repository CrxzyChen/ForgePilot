const negativeZero = (_key: string, value: unknown) =>
  Object.is(value, -0) ? {negativeZero: true} : value;
const plainScalar = (value: unknown) =>
  (value === null || value === undefined || typeof value === 'string' ||
    typeof value === 'number' || typeof value === 'boolean') && !Object.is(value, -0);
function scalarRecord(value: unknown) {
  if (value === null) return true;
  if (!value || typeof value !== 'object' ||
    ![Object.prototype,null].includes(Object.getPrototypeOf(value)) ||
    'toJSON' in value) return false;
  const keys = Object.keys(value);
  if (keys.length > 16) return false;
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value,key);
    if (!property || !('value' in property) ||
      !plainScalar(property.value)) return false;
  }
  return true;
}
/** Original bytes; the callback is unnecessary for proven plain non--0 scalars. */
export function primitiveGroupSerialization(asset: unknown, texture: unknown,
  material: unknown, roughness: unknown, mirror: boolean): string {
  const values = [asset,texture,material,roughness,mirror];
  return scalarRecord(asset) && scalarRecord(texture) && plainScalar(roughness) &&
    scalarRecord(material)
    ? JSON.stringify(values) : JSON.stringify(values,negativeZero);
}
export function shadowGroupSerialization(buffer: unknown, texture: unknown, count: unknown,
  alpha: unknown, cutoff: unknown, doubleSided: unknown, mirror: unknown): string {
  const values = [buffer,texture,count,alpha,cutoff,doubleSided,mirror];
  for (const value of values)
    if (!plainScalar(value)) return JSON.stringify(values,negativeZero);
  return JSON.stringify(values);
}
