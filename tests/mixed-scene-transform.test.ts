import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { findSceneTransform, sceneTransformSpace } from '../studio/commands/scene-transform-target.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { applySceneTransformPreview, sceneTransformDeltaFromPointer } from '../studio/electron/renderer/scene-transform-preview.ts';
import { composeProject } from '../studio/project/template-composer.ts';
import { SceneAuthoringService } from '../studio/workspace/scene-authoring-service.ts';

test('mixed scene transforms preview and save to the same stable component', (context) => {
  const root = mkdtempSync(join(tmpdir(), 'mixed-scene-transform-'));
  context.after(() => rmSync(root, { recursive:true, force:true }));
  composeProject({destination: root, templateRoot: resolve('templates'), name: 'Mixed gizmo', namespace: 'gizmo',
    engineVersion: '0.4.0-preview.1', preset: 'empty'});
  const scene = 'scenes/main.game.json';
  const path = join(root, scene);
  const original: SceneDocument = JSON.parse(readFileSync(path, 'utf8'));
  const objectId = 'gizmo:object';
  const flat = {id:'gizmo:flat', type:'core:transform2d', enabled:true,
    data:{position:{x:0,y:0},rotation:0,scale:{x:1,y:1}}};
  const solid = {id:'gizmo:solid', type:'core:transform3d', enabled:true,
    data:{position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}};
  const service = new SceneAuthoringService(root);
  for (const components of [[solid], [flat], [flat, solid], [solid, flat]]) {
    original.objects = [{id:objectId, name:'Object', enabled:true, parentId:null, order:0, components}];
    writeFileSync(path, JSON.stringify(original));
    for (const componentId of [undefined, ...components.map(c => c.id)]) {
      const selected = findSceneTransform(original.objects[0], componentId)!;
      assert.equal(selected.id, componentId ?? components[0].id);
      const space = sceneTransformSpace(selected.type)!;
      const delta = sceneTransformDeltaFromPointer('rotate', space, {x:2, y:-1});
      const expected = selected.id === solid.id ? {x:15,y:30,z:0} : 30;
      assert.deepEqual(delta, expected);
      const preview = applySceneTransformPreview(original, {scenePath:scene, objectId, componentId, tool:'rotate', delta});
      const mutation = service.mutate('scene.transform.rotate', {scene, objectId, ...(componentId && {componentId}), delta});
      const saved: SceneDocument = JSON.parse(mutation.after[0].content!);
      assert.deepEqual(saved, preview);
      for (const component of saved.objects[0].components) {
        if (component.id === selected.id) assert.deepEqual(component.data.rotation, expected);
        else assert.deepEqual(component, components.find(c => c.id === component.id));
      }
    }
    assert.throws(() => service.mutate('scene.transform.rotate', {
      scene,objectId,componentId:'gizmo:retired',delta:{x:15,y:30,z:0},
    }), {code:'SCENE_TRANSFORM_NOT_FOUND'});
    assert.deepEqual(JSON.parse(readFileSync(path,'utf8')), original);
  }
});
