/// <reference types="node" />
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { componentForProject } from '../studio/capabilities/capability-registry.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';

const out = resolve('artifacts', `selected-render-authoring-${Date.now()}`);
mkdirSync(join(out, 'projects'), { recursive: true });
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'settings'), engineVersion: '0.4.0-preview.1' });
const project = manager.createProject({ parentDirectory: join(out, 'projects'), directoryName: 'scene', name: 'Selected render', preset: 'empty-3d', initializeGit: false });
const root = project.root;
const runtime = JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'));
const enabled = project.manifest.capabilities;
assert.equal(componentForProject(root, enabled, 'render:material')?.fields.length, 3, '/7 keeps its contract');
assert.equal(componentForProject(root, enabled, 'render:point-light'), null, '/7 does not acquire a new builtin');
runtime.version = 'game-project/9'; runtime.rendering = { version: 'native-scene-render/1' };
runtime.builtin_components.push('render:directional-light');
runtime.builtin_components.push('render:point-light');
writeFileSync(join(root, 'scripts/runtime.json'), JSON.stringify(runtime));
assert.equal(componentForProject(root, enabled, 'render:directional-light')?.fields.length, 5);
assert.equal(componentForProject(root, enabled, 'render:material')?.fields.length, 10);
assert.equal(componentForProject(root, enabled, 'render:camera3d')?.fields.length, 7);
assert.equal(componentForProject(root, enabled, 'render:point-light')?.fields.length, 3);
assert.equal(componentForProject(root, enabled, 'render:point-light')?.runtimeSupport?.state, 'available');
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath });
const changes = new StudioChangeSetService({ projectRoot: root, kernelCliPath, registry });
const scene = project.manifest.entry.scene;
const operations = [
  { command: 'scene.object.create', input: { scene, id: 'selected-render:fill', name: 'Fill' } },
  { command: 'scene.component.add', input: { scene, objectId: 'selected-render:fill', type: 'render:point-light', data: { color: '#b8d2ee', intensity: 8, radius: 12 } } },
  { command: 'scene.object.create', input: { scene, id: 'selected-render:sun', name: 'Sun' } },
  { command: 'scene.component.add', input: { scene, objectId: 'selected-render:sun', type: 'render:directional-light', data: { color: '#fff0d0', intensity: 2.4, ambientIntensity: 0.28, direction: { x: 1, y: -1.8, z: -0.65 }, shadowEnabled: false } } },
  { command: 'scene.object.create', input: { scene, id: 'selected-render:box', name: 'Box' } },
  { command: 'scene.component.add', input: { scene, objectId: 'selected-render:box', type: 'render:material', data: { color: '#998877', mode: 'pbr', metallic: 0.4, roughness: 0.7 } } },
  { command: 'scene.object.create', input: { scene, id: 'selected-render:camera', name: 'Camera' } },
  { command: 'scene.component.add', input: { scene, objectId: 'selected-render:camera', type: 'render:camera3d', data: { projection: 'orthographic', orthographicHeight: 25 } } },
];
const change = await changes.propose({ summary: 'Selected fields must be authorable through the ordinary transaction', operations });
assert.equal(change.status, 'awaitingApproval'); changes.approve(change.id); changes.apply(change.id);
assert(prepareNativeProject(root));
const saved = JSON.parse(readFileSync(join(root, scene), 'utf8'));
const light = saved.objects.find((o: { id: string }) => o.id === 'selected-render:sun').components.find((c: { type: string }) => c.type === 'render:directional-light');
assert.equal(light.data.ambientIntensity, 0.28);
assert.deepEqual(saved.objects.find((o: { id: string }) => o.id === 'selected-render:fill').components.find((c: { type: string }) => c.type === 'render:point-light').data, { color: '#b8d2ee', intensity: 8, radius: 12 });
await assert.rejects(changes.propose({ summary: 'Reject out-of-contract point intensity', operations: [
  { command: 'scene.object.create', input: { scene, id: 'selected-render:invalid', name: 'Invalid' } },
  { command: 'scene.component.add', input: { scene, objectId: 'selected-render:invalid', type: 'render:point-light', data: { intensity: 17 } } },
] }));
assert(!readFileSync(join(root, scene), 'utf8').includes('selected-render:invalid'));
const fillComponent = saved.objects.find((o: { id: string }) => o.id === 'selected-render:fill').components.find((c: { type: string }) => c.type === 'render:point-light');
for (const data of [{ radius: 0 }, { intensity: 17 }, { color: '#ffffff80' }]) {
  await assert.rejects(changes.propose({ summary: 'Reject invalid point update before mutation', operations: [
    { command: 'scene.component.update', input: { scene, objectId: 'selected-render:fill', componentId: fillComponent.id, data } },
  ] }));
}
assert.deepEqual(JSON.parse(readFileSync(join(root, scene), 'utf8')), saved, 'rejected updates preserve scene state');
changes.rollback(change.id);
assert(!readFileSync(join(root, scene), 'utf8').includes('selected-render:sun'));
assert(!readFileSync(join(root, scene), 'utf8').includes('selected-render:fill'));
registry.dispose(); manager.closeProject();
console.log(JSON.stringify({ status: 'PASS', out, changeId: change.id, scope: '/7 preserved; /9 descriptor discovery, semantic preview/apply/native admission/rollback; point add/update bounds reject without mutation' }));
