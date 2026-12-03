import assert from 'node:assert/strict';
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createControllerProjectFixture } from './controller-project-fixture.ts';
import { createR17AuthoringFixture, r17SourceFiles } from './r17-authoring-fixture-v5.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';

/** Full-size first composition baseline. Other presets are not implicitly admitted. */
export function createR18Combined3dFixture(parent: string) {
  return createR18CombinedFixture(parent, '3d');
}

export function createR18CombinedFixture(parent: string, preset: '3d' | 'mixed') {
  const animation = createControllerProjectFixture(join(parent, 'animation'), 4);
  const domains = createR17AuthoringFixture(join(parent, 'domains'), preset);
  // The mixed project's own template instructions/metadata remain authoritative.
  // Import only authored animation resources and its ordinary SDK source module.
  if (preset === 'mixed') {
    for (const directory of ['assets', 'animations']) cpSync(join(animation.root, directory), join(domains.root, directory), { recursive: true });
    copyFileSync(join(animation.root, 'scripts/render-animation.ts'), join(domains.root, 'scripts/render-animation.ts'));
  }
  const base = preset === '3d' ? animation : { ...animation, root: domains.root, put(path: string, data: unknown) {
    const target = join(domains.root, path); mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + '\n');
  } };
  const scene = structuredClone(base.scene);
  scene.space = preset;
  const manifest = structuredClone(base.manifest) as Record<string, any>;
  const prototype = scene.objects.find(object => object.id === 'static:mesh-0')!;
  for (let index = 512; index < 1024; index++) {
    const object = structuredClone(prototype);
    object.id = object.name = `static:mesh-${index}`;
    object.order = scene.objects.length;
    const transform = object.components.find(component => component.type === 'core:transform3d')!;
    transform.data.position = { x: -31 + (index % 32) * 2, y: 0, z: -31 + Math.floor(index / 32) * 2 };
    scene.objects.push(object);
  }
  const selected = new Set(['fixture:body', 'fixture:agent', 'fixture:ui', 'fixture:audio', 'fixture:listener', 'fixture:voice']);
  if (preset === 'mixed') selected.add('fixture:camera2d');
  for (const original of domains.objects.filter(object => selected.has(object.id))) {
    const object = structuredClone(original);
    object.order = scene.objects.length;
    scene.objects.push(object);
  }
  for (const path of ['assets/neutral-tone.wav', 'assets/navigation/neutral.nav.json', 'ui/main.ui.json', 'ui/catalog.json', 'audio/voices.json']) {
    mkdirSync(dirname(join(base.root, path)), { recursive: true });
    if (domains.root !== base.root) copyFileSync(join(domains.root, path), join(base.root, path));
  }
  const resources = JSON.parse(readFileSync(join(base.root, 'assets/resources.json'), 'utf8'));
  const extraResources = JSON.parse(readFileSync(join(domains.root, 'assets/native-resources.json'), 'utf8'));
  resources.resources.push(...extraResources.resources.filter((resource: { kind: string }) => resource.kind === 'audio'));
  base.put('assets/resources.json', resources);
  manifest.version = 'game-project/10';
  manifest.seed = 1801;
  manifest.physics = { ...domains.manifest.physics, capacity: 64, layers: [{ name: 'default', collidesWith: ['default', 'solid'], restitution: 0 }, { name: 'solid', collidesWith: ['default', 'solid'], restitution: 0 }] };
  manifest.ui = domains.manifest.ui;
  manifest.audio = domains.manifest.audio;
  manifest.navigation = domains.manifest.navigation;
  if (preset === 'mixed') {
    manifest.builtin_components.push('core:transform2d', 'render:camera2d', 'render:shape2d');
    const shape = nativeBuiltinComponents(['render:shape2d'], manifest.version)[0]!;
    scene.objects.push({ id: 'fixture:overlay-shape', name: 'Mixed 2D shape', parentId: null, enabled: true, visible: true, order: scene.objects.length, components: [
      { id: 'fixture:overlay-transform', type: 'core:transform2d', enabled: true, data: { position: { x: 2, y: 2 }, rotation: 0, scale: { x: 1, y: 1 } } },
      { id: 'fixture:overlay-shape', type: 'render:shape2d', enabled: true, data: Object.fromEntries(shape.fields.map(field => [field.name, structuredClone(field.default)])) },
    ] });
  }
  manifest.input_actions = { 'input:neutral': 'number' };
  manifest.modules.push({ id: 'module:combined', source: 'scripts/combined.ts' });
  manifest.systems.push({ id: 'system:combined', module: 'module:combined', export: 'update', object_namespace: null, writable: [
    { object: 'fixture:voice', component: 'fixture:voice' },
    { object: 'fixture:ui', component: 'fixture:ui-state' },
    { object: 'fixture:agent', component: 'fixture:agent-transform' },
  ] });
  base.put('scripts/combined.ts', `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 if(!ctx.navigate||!ctx.readNavigation||!ctx.controlAudio||!ctx.readAnimation)throw Error('COMBINED_CAPABILITY_UNAVAILABLE');
 if(ctx.tick===0){ctx.navigate({agent:'agent:neutral',target:[2,0,2]});ctx.controlAudio({voice:'voice:neutral',control:{op:'play',clip:'clip:neutral-tone',looping:true}});}
 ctx.writeField('fixture:ui','fixture:ui-state','/text','Combined '+ctx.tick);
 ctx.setState({tick:ctx.tick,input:ctx.readInput('input:neutral'),random:ctx.randomU32(),navigation:ctx.readNavigation('agent:neutral'),animation:ctx.readAnimation('animation-instance:r15-0')});
}});
`);
  base.put('input/actions.json', JSON.parse(readFileSync(join(domains.root, 'input/actions.json'), 'utf8')));
  const project = JSON.parse(readFileSync(join(base.root, 'project.aigame.json'), 'utf8'));
  project.capabilities = [...new Set([...project.capabilities, 'ui'])];
  base.put('project.aigame.json', project);
  base.put(manifest.scene, scene);
  base.put('scripts/runtime.json', manifest);
  const definition = prepareNativeProjectDefinition(base.root, undefined, {
    imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
  });
  const counts = {
    gameplayObjects: scene.objects.filter(object => object.id.startsWith('static:mesh-')).length,
    animatedActors: definition.command.animation!.bindings.length,
    materialParts: definition.command.animation!.skins!.length,
    totalSceneObjects: scene.objects.length,
  };
  assert.equal(counts.gameplayObjects, 1024);
  assert.equal(counts.animatedActors, 32);
  assert.equal(counts.materialParts, 128);
  assert.equal(new Set(scene.objects.map(object => object.id)).size, scene.objects.length);
  return { root: base.root, preset, manifest, scene, definition, counts, files: r17SourceFiles(base.root) };
}
