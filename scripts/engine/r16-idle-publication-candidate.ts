import assert from 'node:assert/strict';

// Diagnostic source substitution only. No product source is edited by this module.
export const helper = `
/** Compare only disposable plain-data projections; work is bounded per patch. */
function sameAssetProjectionValue(left: unknown, right: unknown, budget: { remaining: number }, depth = 0): boolean {
  if (--budget.remaining < 0 || depth > 32) return false;
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const prototype = Object.getPrototypeOf(left);
  if (prototype !== Object.getPrototypeOf(right) || (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null)) return false;
  const keys = Object.keys(left), otherKeys = Object.keys(right);
  if (keys.length !== otherKeys.length || keys.length > budget.remaining) return false;
  for (const key of keys) {
    if (!Object.hasOwn(right, key) || !sameAssetProjectionValue((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key], budget, depth + 1)) return false;
  }
  return !Array.isArray(left) || left.length === (right as unknown[]).length;
}
`;

export function candidateSource(original: string) {
  const before = '    this.#snapshot = { ...this.#snapshot, ...patch };';
  assert.equal(original.split(before).length, 2);
  const after = `    const budget = { remaining: 4096 };
    if ((Object.keys(patch) as Array<keyof Snapshot>).every((key) =>
      sameAssetProjectionValue(this.#snapshot[key], patch[key], budget))) return;
${before}`;
  const source = helper + original.replace(before, () => after);
  assert.equal(source.slice(helper.length).replace(after, () => before), original);
  return { source, before, after, helper };
}
