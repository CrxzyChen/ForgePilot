import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SceneAuthoringService } from './scene-authoring-service.ts';

const scenePath = 'scenes/main.game.json';
function fixture(indent?: string, eol = '\n', suffix = '\n') {
  const root = mkdtempSync(join(tmpdir(), 'scene-format-'));
  for (const p of ['scenes', 'scripts', 'prefabs']) mkdirSync(join(root, p));
  for (const p of ['project.aigame.json', 'scripts/runtime.json'])
    copyFileSync(resolve('fixtures/authoring/collect-room-3d', p), join(root, p));
  const scene = {
    schemaVersion: '2.0.0-alpha.1', id: 'test:scene/main', name: 'Source', space: '3d',
    objects: [{ id: 'test:object/root', name: 'Root', parentId: null, order: 0, enabled: true,
      components: [{ id: 'test:component/root', type: 'core:transform3d', enabled: true,
        data: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } } }] }],
  };
  const encode = (v: unknown) => JSON.stringify(v, null, indent).replace(/\n/gu, eol) + suffix;
  const source = encode(scene);
  writeFileSync(join(root, scenePath), source);
  return { root, scene, source, encode, service: new SceneAuthoringService(root) };
}

void test('parameter edits preserve compact, spaces, tabs, EOL and trailing whitespace without changing other values', () => {
  for (const [indent, eol, suffix] of [
    [undefined, '\n', ''], [undefined, '\n', '\n'], ['  ', '\n', '\n'],
    ['    ', '\r\n', '\r\n'], ['\t', '\r\n', ''], ['  ', '\n', '\n\n  '],
  ] as const) {
    const f = fixture(indent, eol, suffix);
    const mutation = f.service.mutate('scene.transform.move', { scene: scenePath, objectId: 'test:object/root', value: { x: 1, y: 0, z: 0 } });
    f.scene.objects[0].components[0].data.position.x = 1;
    assert.equal(mutation.after.at(-1)?.content, f.encode(f.scene));
    assert.equal(mutation.before.at(-1)?.content, f.source);
    assert.equal(readFileSync(join(f.root, scenePath), 'utf8'), f.source);
  }
});

void test('rename in place, path move and copy retain existing source style', () => {
  const f = fixture();
  for (const command of ['scene.rename', 'scene.duplicate']) {
    const m = f.service.mutate(command, { scene: scenePath, path: 'scenes/copy.game.json', name: 'Renamed' });
    const result = m.after.find(x => x.path === 'scenes/copy.game.json')!.content!;
    assert.equal(result, f.encode(JSON.parse(result)));
    assert.equal(JSON.parse(result).name, 'Renamed');
  }
  const m = f.service.mutate('scene.rename', { scene: scenePath, name: 'In place' });
  const value = { ...f.scene, name: 'In place' };
  assert.equal(m.after[0].content, f.encode(value));
});

void test('new Scene and Prefab use existing default formatting', () => {
  const f = fixture();
  for (const [command, input] of [
    ['scene.create', { path: 'scenes/new.game.json', name: 'New' }],
    ['prefab.create', { scene: scenePath, objectId: 'test:object/root', path: 'prefabs/group.prefab.json', name: 'Group' }],
  ] as const) {
    const value = f.service.mutate(command, input).after[0].content!;
    assert.equal(value, `${JSON.stringify(JSON.parse(value), null, 2)}\n`);
  }
});

void test('applying an instance keeps existing Prefab format; instantiate and revert keep Scene format', () => {
  const f = fixture();
  const path = 'prefabs/group.prefab.json';
  const created = f.service.mutate('prefab.create', { scene: scenePath, objectId: 'test:object/root', path, name: 'Group' });
  const prefab = JSON.parse(created.after[0].content!);
  writeFileSync(join(f.root, path), JSON.stringify(prefab));
  const inst = f.service.mutate('prefab.instantiate', { scene: scenePath, path });
  const instSource = inst.after.at(-1)!.content!;
  assert.equal(instSource, f.encode(JSON.parse(instSource)));
  const next = JSON.parse(instSource);
  const instance = next.objects.find((o: { id: string }) => o.id !== 'test:object/root');
  instance.name = 'Modified';
  writeFileSync(join(f.root, scenePath), f.encode(next));
  const applied = f.service.mutate('prefab.apply', { scene: scenePath, objectId: instance.id });
  prefab.objects[0].name = 'Modified';
  assert.equal(applied.after[0].content, JSON.stringify(prefab));
  const reverted = f.service.mutate('prefab.revert', { scene: scenePath, objectId: instance.id });
  assert.equal(reverted.after.at(-1)!.content, f.encode(JSON.parse(reverted.after.at(-1)!.content!)));
});

void test('escaped string line breaks do not affect formatting and invalid edits do not write', () => {
  const f = fixture();
  f.scene.name = 'Escaped\n  text\r\n\tvalue';
  const source = f.encode(f.scene);
  writeFileSync(join(f.root, scenePath), source);
  const value = f.service.mutate('scene.transform.move', { scene: scenePath, objectId: 'test:object/root', delta: { x: 1, y: 0, z: 0 } }).after.at(-1)!.content!;
  assert.equal(value, f.encode(JSON.parse(value)));
  assert.equal(JSON.parse(value).name, f.scene.name);
  assert.throws(() => f.service.mutate('scene.transform.move', { scene: scenePath, objectId: 'test:object/root', value: { x: Infinity, y: 0, z: 0 } }));
  assert.equal(readFileSync(join(f.root, scenePath), 'utf8'), source);
});

void test('captured transform source guards reject stale or invalid versions without replacing current source',()=>{
  const f=fixture(),sourceHash=createHash('sha256').update(f.source).digest('hex');
  const input={scene:scenePath,objectId:'test:object/root',delta:{x:1,y:0,z:0},expectedSourceHash:sourceHash};
  for(const command of ['scene.transform.move','scene.transform.rotate','scene.transform.scale']) {
    const result=f.service.mutate(command,input);
    assert.equal(result.before.at(-1)!.content,f.source);assert.notEqual(result.after.at(-1)!.content,f.source);
    assert.throws(()=>f.service.mutate(command,{...input,expectedSourceHash:'bad'}),{code:'AUTHORING_ARGUMENT_INVALID'});
    assert.throws(()=>f.service.mutate(command,{...input,expectedSourceHash:'0'.repeat(64)}),{code:'SCENE_TRANSFORM_STALE'});
  }
  const changed=f.source+'\n';writeFileSync(join(f.root,scenePath),changed);
  assert.throws(()=>f.service.mutate('scene.transform.move',input),{code:'SCENE_TRANSFORM_STALE'});
  assert.equal(readFileSync(join(f.root,scenePath),'utf8'),changed);
});
