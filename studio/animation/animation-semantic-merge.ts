import { isDeepStrictEqual } from 'node:util';

/** Inputs must already be schema validated; semantic table keys must be unique. */
export function mergeSemanticRecords(
  base: unknown,
  local: unknown,
  incoming: unknown,
  keyFields: Record<string, string>,
  atomicFields: string[] = [],
) {
  const conflicts: { path: string; reason: string }[] = [];
  const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
  const escape = (key: string) =>
    key.replaceAll('~', '~0').replaceAll('/', '~1');
  const merge = (
    a: unknown,
    b: unknown,
    c: unknown,
    path: string,
    field: string,
  ): unknown => {
    if (isDeepStrictEqual(b, c)) return b;
    if (isDeepStrictEqual(a, b)) return c;
    if (isDeepStrictEqual(a, c)) return b;
    if (
      Array.isArray(a) &&
      Array.isArray(b) &&
      Array.isArray(c) &&
      keyFields[field]
    ) {
      const key = keyFields[field];
      const table = (values: unknown[]) =>
        new Map(
          values.map((value) => [
            (value as Record<string, string>)[key],
            value,
          ]),
        );
      const aa = table(a),
        bb = table(b),
        cc = table(c);
      const result: unknown[] = [];
      for (const id of new Set([...aa.keys(), ...bb.keys(), ...cc.keys()])) {
        const value = merge(
          aa.get(id),
          bb.get(id),
          cc.get(id),
          `${path}/${escape(id)}`,
          '',
        );
        if (value !== undefined) result.push(value);
      }
      if (field === 'keys')
        result.sort(
          (x, y) => (x as { tick: number }).tick - (y as { tick: number }).tick,
        );
      return result;
    }
    if (!atomicFields.includes(field) && object(a) && object(b) && object(c)) {
      const result: Record<string, unknown> = {};
      for (const key of new Set([
        ...Object.keys(a),
        ...Object.keys(b),
        ...Object.keys(c),
      ])) {
        const value = merge(
          a[key],
          b[key],
          c[key],
          `${path}/${escape(key)}`,
          key,
        );
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    conflicts.push({
      path,
      reason:
        b === undefined || c === undefined
          ? 'Deletion conflicts with an independent edit.'
          : 'Both sources changed the same field.',
    });
    return b;
  };
  const candidate = merge(base, local, incoming, '', '');
  return { candidate, conflicts };
}
