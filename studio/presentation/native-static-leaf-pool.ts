/** Projection-local value sharing after full admission and deep freezing. */
export function createNativeStaticLeafPool() {
  const entries = new Map<string, {value: object; bytes: number}>();
  let bytes = 0;
  return {
    get work() {return {entries: entries.size, bytes, capacityEntries: 256, capacityBytes: 65536};},
    clear() {entries.clear(); bytes = 0;},
    intern<T>(value: T): T {
      if (!value || typeof value !== 'object' || !Object.isFrozen(value)) return value;
      const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
      if (prototype !== (array ? Array.prototype : Object.prototype)) return value;
      const keys = Reflect.ownKeys(value);
      if (array ? value.length !== 4 || keys.length !== 5 : keys.length < 1 || keys.length > 8) return value;
      const fields: unknown[] = [];
      for (const key of keys) {
        if (array && key === 'length') continue;
        if (typeof key !== 'string' || key.length > 64) return value;
        if (array && !['0', '1', '2', '3'].includes(key)) return value;
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) return value;
        const child: unknown = descriptor.value;
        if (typeof child === 'number') {
          if (!Number.isFinite(child)) return value;
          fields.push([key, 'number', Object.is(child, -0) ? '-0' : String(child)]);
        } else if (typeof child === 'string' && child.length <= 128) fields.push([key, 'string', child]);
        else if (typeof child === 'boolean') fields.push([key, 'boolean', child]);
        else if (child === null) fields.push([key, 'null']);
        else if (child === undefined) fields.push([key, 'undefined']);
        else return value;
      }
      const key = JSON.stringify([array ? 'array4' : 'record', fields]);
      if (key.length > 1024) return value;
      const hit = entries.get(key);
      if (hit) return hit.value as T;
      const charge = 192 + key.length * 2 + keys.length * 64;
      while (entries.size >= 256 || bytes + charge > 65536) {
        const first = entries.keys().next().value;
        if (first === undefined) return value;
        bytes -= entries.get(first)!.bytes; entries.delete(first);
      }
      entries.set(key, {value, bytes: charge}); bytes += charge;
      return value;
    },
  };
}
