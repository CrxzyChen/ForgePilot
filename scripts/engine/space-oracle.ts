import assert from 'node:assert/strict';
import type { createSpaceResourceFixture } from './space-resource-fixture.ts';
type Fixture = ReturnType<typeof createSpaceResourceFixture>;
type Point = [number, number, number];
export type TranslationOracle = Map<string, { two: Point; three: Point }>;
/** Deliberately full authoring walk and parent-chain sum. Fixture uses pure
 * translations; general rotated/sheared affine cases run the original tests. */
export function rebuildTranslations(
  fixture: Fixture,
  committedTick = -1,
  input = 0,
  parentX?: number,
): TranslationOracle {
  const local = new Map(
    fixture.objects.map((object, i) => {
      const two = object.components.find((c) => c.type === 'core:transform2d')!
        .data.position!;
      const three = object.components.find(
        (c) => c.type === 'core:transform3d',
      )!.data.position!;
      const x =
        i >= 960 && committedTick >= 0
          ? (i % 32) * 4 + ((committedTick % 4) + 1) * 0.05 + input
          : two.x;
      return [
        object.id,
        {
          parent: object.parentId,
          two: [
            i === 0 && parentX !== undefined ? parentX : x,
            two.y,
            0,
          ] as Point,
          three: [
            i === 0 && parentX !== undefined ? parentX : x,
            three.y,
            three.z ?? 0,
          ] as Point,
        },
      ] as const;
    }),
  );
  const result: TranslationOracle = new Map();
  for (const object of fixture.objects) {
    let current: string | null = object.id;
    const two: Point = [0, 0, 0],
      three: Point = [0, 0, 0];
    const path = new Set<string>();
    while (current) {
      assert(!path.has(current), 'Reference hierarchy cycle');
      path.add(current);
      const node: { parent: string | null; two: Point; three: Point } =
        local.get(current)!;
      for (let axis = 0; axis < 3; axis++) {
        two[axis]! += node.two[axis]!;
        three[axis]! += node.three[axis]!;
      }
      current = node.parent;
    }
    result.set(object.id, { two, three });
  }
  return result;
}
export function linearFixtureQueries(
  positions: TranslationOracle,
  tick: number,
) {
  const entries = [...positions];
  const region = entries
    .filter(
      ([, p]) =>
        p.two[0] + 1 >= -1 &&
        p.two[0] - 1 <= 9 &&
        p.two[1] + 1 >= -1 &&
        p.two[1] - 1 <= 9,
    )
    .map(([object]) => ({ object, distance: 0 }))
    .sort((a, b) => a.object.localeCompare(b.object))
    .slice(0, 16);
  const nearest = entries
    .map(([object, p]) => ({
      object,
      distance: Math.hypot(
        Math.max(Math.abs(p.three[0] - 30) - 1, 0),
        Math.max(Math.abs(p.three[1] - 30) - 1, 0),
        Math.max(Math.abs(p.three[2]) - 1, 0),
      ),
    }))
    .filter((hit) => hit.distance <= 12)
    .sort((a, b) => a.distance - b.distance || a.object.localeCompare(b.object))
    .slice(0, 16);
  const ray = entries
    .filter(
      ([, p]) =>
        Math.abs(p.three[1]) <= 1 &&
        Math.abs(p.three[2]) <= 1 &&
        p.three[0] + 1 >= -2 &&
        p.three[0] - 1 <= 130,
    )
    .map(([object, p]) => ({
      object,
      distance: Math.max(0, p.three[0] - 1 + 2),
    }))
    .sort((a, b) => a.distance - b.distance || a.object.localeCompare(b.object))
    .slice(0, 64);
  return {
    region: { snapshotTick: tick, space: '2d', hits: region },
    nearest: { snapshotTick: tick, space: '3d', hits: nearest },
    ray: { snapshotTick: tick, space: '3d', hits: ray },
  };
}
export function near(actual: number[], expected: number[], label: string) {
  assert.equal(actual.length, expected.length, label);
  for (let i = 0; i < actual.length; i++)
    assert(
      Math.abs(actual[i]! - expected[i]!) <= 1e-9,
      `${label}[${i}]: ${actual[i]} != ${expected[i]}`,
    );
}
export function compareHits(
  actual: unknown,
  expected: ReturnType<typeof linearFixtureQueries>[keyof ReturnType<
    typeof linearFixtureQueries
  >],
) {
  const value = actual as typeof expected;
  assert.equal(value.snapshotTick, expected.snapshotTick);
  assert.equal(value.space, expected.space);
  assert.equal(value.hits.length, expected.hits.length);
  for (let i = 0; i < value.hits.length; i++) {
    assert.equal(value.hits[i]!.object, expected.hits[i]!.object);
    near(
      [value.hits[i]!.distance],
      [expected.hits[i]!.distance],
      'candidate distance',
    );
  }
}
