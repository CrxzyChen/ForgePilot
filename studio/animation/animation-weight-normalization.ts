type Influence = { boneId: string; weight: number };
/** Deterministic strongest-N reduction. Ties use semantic ID code point order. */
export function normalizeAnimationWeights(
  input: Influence[],
  maximum: number,
  known: ReadonlySet<string>,
) {
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > 8)
    throw Error('ANIMATION_WEIGHT_LIMIT: expected 1..8');
  if (
    !input.length ||
    input.length > 128 ||
    new Set(input.map((i) => i.boneId)).size !== input.length
  )
    throw Error(
      'ANIMATION_WEIGHT_INPUT: empty, oversized or duplicate influences',
    );
  if (
    input.some(
      (i) =>
        !known.has(i.boneId) ||
        !Number.isFinite(i.weight) ||
        i.weight < 0 ||
        i.weight > 1,
    )
  )
    throw Error('ANIMATION_WEIGHT_INPUT: unknown binding or invalid weight');
  const sorted = input
    .filter((i) => i.weight > 0)
    .map((i) => ({ ...i }))
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        (a.boneId < b.boneId ? -1 : a.boneId > b.boneId ? 1 : 0),
    );
  if (!sorted.length)
    throw Error('ANIMATION_WEIGHT_ZERO: no positive influence');
  const total = sorted.reduce((sum, i) => sum + i.weight, 0);
  const kept = sorted.slice(0, maximum);
  const sum = kept.reduce((sum, i) => sum + i.weight, 0);
  const influences = kept.map((i) => ({ ...i, weight: i.weight / sum }));
  // Put rounding residual on the largest influence without changing the selection.
  influences[0].weight += 1 - influences.reduce((sum, i) => sum + i.weight, 0);
  return {
    influences,
    removedBoneIds: sorted.slice(maximum).map((i) => i.boneId),
    removedWeightFraction: (total - sum) / total,
  };
}
