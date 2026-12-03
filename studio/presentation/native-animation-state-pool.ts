/** Projection-local sharing after full animation binding admission and freezing. */
export function createAnimationStatePool() {
  const entries = new Map<string, {value: object; bytes: number}>();
  let bytes = 0;
  return {
    get work() { return {entries: entries.size, bytes, capacityEntries: 128, capacityBytes: 262144}; },
    clear() { entries.clear(); bytes = 0; },
    intern<T>(value: T): T {
      if (!value || typeof value !== 'object') return value;
      const seen = new Set<object>();
      let fields = 0, strings = 0;
      const encode = (item: unknown, depth: number): unknown[] | null => {
        if (item === null) return ['null'];
        if (item === undefined) return ['undefined'];
        if (typeof item === 'boolean') return ['boolean', item];
        if (typeof item === 'number') return Number.isFinite(item) ? ['number', Object.is(item, -0) ? '-0' : String(item)] : null;
        if (typeof item === 'string') { strings += item.length; return item.length <= 256 && strings <= 2048 ? ['string', item] : null; }
        if (typeof item !== 'object' || depth > 3 || seen.has(item) || seen.size >= 16 || !Object.isFrozen(item)) return null;
        const array = Array.isArray(item);
        if (Object.getPrototypeOf(item) !== (array ? Array.prototype : Object.prototype)) return null;
        const keys = Reflect.ownKeys(item);
        if (array ? item.length > 16 || keys.length !== item.length + 1 : keys.length > 24) return null;
        seen.add(item);
        const encoded: unknown[] = [];
        for (const key of keys) {
          if (array && key === 'length') continue;
          if (++fields > 64 || typeof key !== 'string' || key.length > 64) return null;
          if (array && (!/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= item.length)) return null;
          const descriptor = Object.getOwnPropertyDescriptor(item, key);
          if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) return null;
          const child = encode(descriptor.value, depth + 1);
          if (child === null) return null;
          encoded.push([key, child]);
        }
        return [array ? 'array' : 'record', encoded];
      };
      const encoded = encode(value, 0);
      if (encoded === null) return value;
      const key = JSON.stringify(encoded);
      if (key.length > 4096) return value;
      const hit = entries.get(key);
      if (hit) return hit.value as T;
      const charge = 192 + key.length * 2 + seen.size * 128 + fields * 64 + strings * 2;
      while (entries.size >= 128 || bytes + charge > 262144) {
        const first = entries.keys().next().value;
        if (first === undefined) return value;
        bytes -= entries.get(first)!.bytes;
        entries.delete(first);
      }
      entries.set(key, {value, bytes: charge});
      bytes += charge;
      return value;
    },
  };
}
