import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  validScenePickControl,
  validScenePickHit,
  validSceneSelectionGeometry,
  validSceneSelectionView,
  type SceneSelectionGeometry,
  type SceneSelectionShape,
} from '../../contracts/scene-render-preview.ts';
import { animationIdentity } from '../../engine-math/animation-math.ts';
import {
  nativeSelectionEdges,
  prepareSceneSelection,
  sceneImagePoint,
} from './native-scene-selection.ts';

const view = {
  viewProjection: animationIdentity(),
  inverseViewProjection: animationIdentity(),
};
const box = (id: string, z: number): SceneSelectionShape => ({
  objectId: id,
  localBounds: [
    [-0.2, -0.2, z],
    [0.2, 0.2, z + 0.1],
  ],
  worldMatrix: animationIdentity(),
});
const geometry = (shapes: SceneSelectionShape[]): SceneSelectionGeometry => ({
  version: 'scene-selection/1',
  shapes,
  unavailableDraws: 0,
});

void test('selection rejects invalid versions, matrices, bounds and metadata capacity', () => {
  const g = geometry([box('test:near', 0.2)]);
  assert(validSceneSelectionGeometry(g));
  assert(validSceneSelectionView(view));
  for (const bad of [
    { ...g, version: 'old' },
    { ...g, unavailableDraws: -1 },
    { ...g, shapes: Array(32769).fill(g.shapes[0]) },
    geometry([
      {
        ...g.shapes[0],
        localBounds: [
          [1, 1, 1],
          [0, 0, 0],
        ],
      },
    ]),
    geometry([
      {
        ...g.shapes[0],
        worldMatrix: [NaN, ...g.shapes[0].worldMatrix.slice(1)],
      },
    ]),
  ])
    assert(!validSceneSelectionGeometry(bad));
  assert(!validSceneSelectionView({ ...view, viewProjection: [1] }));
});
void test('CSS letterbox mapping rejects margins and remains independent of device pixels', () => {
  assert.deepEqual(sceneImagePoint(1600, 1000, 800, 500), { x: 480, y: 270 });
  assert.equal(sceneImagePoint(1600, 1000, 800, 20), null);
  assert.deepEqual(sceneImagePoint(960, 720, 480, 360), { x: 480, y: 270 });
  assert.equal(sceneImagePoint(960, 720, 480, 30), null);
  assert.equal(sceneImagePoint(0, 720, 0, 0), null);
});
void test('native picking validates displayed frame, bounded point and incomplete results', () => {
  const pick = {
    requestId: 'pick_1',
    sequence: 2,
    frameSequence: 1,
    point: [480, 270],
  };
  assert(validScenePickControl(pick));
  for (const bad of [
    { ...pick, frameSequence: 2 },
    { ...pick, point: [-1, 0] },
    { ...pick, point: [0, 541] },
    { ...pick, unexpected: true },
  ])
    assert(!validScenePickControl(bad));
  assert(
    validScenePickHit({
      objectId: null,
      unavailableDraws: 1,
      trianglesTested: 0,
      queryMs: 0,
    }),
  );
  assert(
    !validScenePickHit({
      objectId: null,
      unavailableDraws: -1,
      trianglesTested: 0,
      queryMs: 0,
    }),
  );
});
void test('native zero-to-one depth clips behind and far bounds while retaining near intersections', () => {
  const g = geometry([
    box('test:behind', -0.4),
    box('test:beyond', 1.2),
    box('test:crossing', -0.05),
  ]);
  const s = prepareSceneSelection(g),
    ids = new Set(g.shapes.map((x) => x.objectId));
  const edges = nativeSelectionEdges(s, view, ids);
  assert.deepEqual(
    [...new Set(edges.map((x) => x.objectId))],
    ['test:crossing'],
  );
});
void test('mirrored/sheared bounds and a changed displayed camera use the same geometric space', () => {
  const b = box('test:mirror', 0.2),
    matrix = animationIdentity();
  matrix[0] = -2;
  matrix[4] = 0.5;
  matrix[12] = 0.3;
  const s = prepareSceneSelection(geometry([{ ...b, worldMatrix: matrix }])),
    ids = new Set([b.objectId]);
  const translated = {
    viewProjection: animationIdentity(),
    inverseViewProjection: animationIdentity(),
  };
  translated.viewProjection[12] = 1;
  translated.inverseViewProjection[12] = -1;
  assert(nativeSelectionEdges(s, view, ids).length > 0);
  assert.notDeepEqual(
    nativeSelectionEdges(s, view, ids),
    nativeSelectionEdges(s, translated, ids),
  );
});
void test('selected outlines have an explicit segment budget independent of query geometry', () => {
  const b = box('test:shape', 0.2);
  const crowded = prepareSceneSelection(geometry(Array(350).fill(b)));
  assert.throws(
    () => nativeSelectionEdges(crowded, view, new Set([b.objectId])),
    /预算/,
  );
});
