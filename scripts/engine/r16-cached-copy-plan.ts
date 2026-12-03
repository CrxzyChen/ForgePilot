/** Experiment-only: receiver-owned plain data, never a public clone API. */
export function cachedCopyPlan(root: unknown): () => unknown {
  type RecordPlan = { length: number | undefined; keys: string[]; values: unknown[]; children: Array<number | undefined> };
  const records: RecordPlan[] = [];
  const indices = new Map<object, number>();
  const visit = (value: object): number => {
    const known = indices.get(value);
    if (known !== undefined) return known;
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (prototype !== (array ? Array.prototype : Object.prototype) && prototype !== null)
      throw Error('COPY_PLAN_PLAIN_DATA_ONLY');
    const index = records.length;
    const row: RecordPlan = { length: array ? value.length : undefined, keys: [], values: [], children: [] };
    records.push(row); indices.set(value, index);
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if (!Object.hasOwn(descriptor, 'value')) throw Error('COPY_PLAN_ACCESSOR');
      const child: unknown = descriptor.value;
      if (typeof child === 'function' || typeof child === 'symbol') throw Error('COPY_PLAN_VALUE');
      row.keys.push(key);
      row.children.push(child && typeof child === 'object' ? visit(child) : undefined);
      row.values.push(child && typeof child === 'object' ? undefined : child);
    }
    return index;
  };
  if (!root || typeof root !== 'object') throw Error('COPY_PLAN_ROOT');
  visit(root);
  // The plan owns only primitive leaves, keys and numeric edges, not input objects.
  indices.clear();
  return () => {
    // eslint-disable-next-line unicorn/no-new-array -- Preserve sparse array lengths.
    const copies = records.map(row => row.length === undefined ? {} : new Array(row.length)) as Array<Record<string, unknown>>;
    for (let i = 0; i < records.length; i++) {
      const row = records[i]!, copy = copies[i]!;
      for (let j = 0; j < row.keys.length; j++) {
        const key = row.keys[j]!, child = row.children[j];
        const value = child === undefined ? row.values[j] : copies[child];
        if (key === '__proto__') Object.defineProperty(copy, key, { value, enumerable: true, writable: true, configurable: true });
        else copy[key] = value;
      }
    }
    return copies[0];
  };
}
