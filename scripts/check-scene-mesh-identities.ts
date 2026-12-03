import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { SceneDocument, SceneObjectDocument } from '../studio/contracts/scene-documents.ts';
import { projectEditorScene } from '../studio/electron/renderer/scene-editor-projection.ts';

void test('editable meshes with the same component ID bind independently across objects and scene reordering', () => {
  const makeObject = (name: string, order: number): SceneObjectDocument => ({
    id: 'village:' + name,
    name, order, enabled: true, parentId: null,
    components: [{ id: 'village:mesh', type: 'render:mesh3d', enabled: true, data: { mesh: 'mesh:' + name } }],
  });
  const objects = [makeObject('field', 1), makeObject('carpenter', 2)];
  const scene: SceneDocument = { schemaVersion: '2.0.0-alpha.1', id: 'village:main', name: 'Village', space: '3d', objects };
  const nativeResources = objects.map(o => ({
    id: `mesh:${o.name}` as const, kind: 'mesh' as const, projectPath: 'models/' + o.name + '.glb',
    sourceHash: createHash('sha256').update(o.name).digest('hex'),
  }));
  function projected(scene: SceneDocument) {
    const { payload } = projectEditorScene({ scene, nativeResources, nativeSelectedRender: true });
    return new Map(payload.drawables.map(draw => [draw.id, [draw.objectId, draw.asset?.id]]));
  }
  const bindings = projected(scene);
  assert.equal(bindings.size, 2);
  for (const obj of objects) {
    const nativeId = createHash('sha256').update(JSON.stringify([obj.id, 'village:mesh'])).digest('hex');
    assert.deepEqual(bindings.get(`render:${nativeId}`), [obj.id, 'mesh:' + obj.name]);
  }
  assert.deepEqual(projected({ ...scene, objects: [...objects].reverse() }), bindings);
});
