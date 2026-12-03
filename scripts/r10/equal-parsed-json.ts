/** Test harness only. Inputs must come from JSON.parse/native JSON replies.
 * No user objects, proxies, accessors, cycles, sparse arrays or custom prototypes.
 * Compare all keys independent of insertion order without temporary key lists. */
export function equalParsedJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  )
    return false;
  const leftArray = Array.isArray(left);
  if (leftArray !== Array.isArray(right)) return false;
  if (leftArray) {
    const other = right as unknown[];
    if (left.length !== other.length) return false;
    for (let i = 0; i < left.length; i++)
      if (!equalParsedJson(left[i], other[i])) return false;
    return true;
  }
  const a = left as Record<string, unknown>,
    b = right as Record<string, unknown>;
  let countA = 0,
    countB = 0;
  for (const key in a) {
    if (!Object.hasOwn(a, key)) continue;
    countA++;
    if (!Object.hasOwn(b, key) || !equalParsedJson(a[key], b[key]))
      return false;
  }
  for (const key in b) if (Object.hasOwn(b, key)) countB++;
  return countA === countB;
}
