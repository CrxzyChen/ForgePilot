import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createR17AuthoringFixture, r17Hash, r17SourceFiles } from './r17-authoring-fixture-v5.ts';
import { modelPng } from '../fixtures/model-png.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import type { SceneComponentDocument, SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';

/** Sprite material parts are explicit 2D content, not a claim of 3D skin/PBR support. */
export function createR18Combined2dFixture(parent: string) {
  const base = createR17AuthoringFixture(parent, '2d');
  const put = (path: string, value: unknown) => {
    const target = join(base.root, path); mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n');
  };
  const manifest = structuredClone(base.manifest);
  const scene = JSON.parse(readFileSync(join(base.root, manifest.scene), 'utf8'));
  scene.objects = scene.objects.filter((object: SceneObjectDocument) => !['fixture:animation', 'fixture:paint'].includes(object.id));
  const objects: SceneObjectDocument[] = scene.objects;
  const descriptors = nativeBuiltinComponents(['render:sprite2d'], 'game-project/10');
  const component = (id: string, type: string, data: Record<string, unknown>): SceneComponentDocument => ({ id, type, enabled: true, data });
  const transform = (x: number, y: number) => component('instance:t', 'core:transform2d', { position: { x, y }, rotation: 0, scale: { x: 1, y: 1 } });
  const sprite = (part: number) => component('instance:sprite', 'render:sprite2d', {
    ...Object.fromEntries(descriptors[0]!.fields.map(field => [field.name, structuredClone(field.default)])),
    texture: `image:combined-${part}`, size: { x: .7, y: .7 }, tint: '#ffffffff', filter: 'nearest', atlasRegion: '0,0,16,16',
  });
  const add = (id: string, components: SceneComponentDocument[], parentId: string | null = null) => objects.push({ id, name: id, parentId, enabled: true, visible: true, order: objects.length, components });
  for (let index = 0; index < 1024; index++) add(`static:sprite-${index}`, [transform((index % 32) * 2 - 31, Math.floor(index / 32) * 2 - 31), sprite(index % 4)]);
  const resources = JSON.parse(readFileSync(join(base.root, manifest.resource_catalog), 'utf8'));
  const colors = [[255, 64, 64], [64, 255, 64], [64, 64, 255], [255, 255, 64]] as const;
  for (let part = 0; part < 4; part++) {
    const pixels = modelPng(16, 255, 16, colors[part]);
    const projectPath = `assets/combined-${part}.png`; put(projectPath, pixels);
    resources.resources.push({ id: `image:combined-${part}`, kind: 'image', projectPath, sourceHash: r17Hash(pixels) });
  }
  const bindings = [];
  const writable = [{ object: 'fixture:voice', component: 'fixture:voice' }, { object: 'fixture:ui', component: 'fixture:ui-state' }];
  for (let actor = 0; actor < 32; actor++) {
    const id = `actor:${actor}`, instance = `animation-instance:combined-${actor}`;
    add(id, [transform((actor % 8) * 3 - 10.5, Math.floor(actor / 8) * 3 - 4.5), component('instance:clock', 'animation:clock', {
      schemaVersion: '1.0.0', instanceId: instance, animationId: 'animation:combined', clipId: 'clip:idle', simulationTicksPerSecond: 60,
      anchorTick: 0, positionTick: actor, speedNumerator: 1, speedDenominator: 1, playing: true, loop: true,
    })]);
    bindings.push({ id: instance, key: { object: id, component: 'instance:clock' }, animation: 'animation:combined' });
    writable.push({ object: id, component: 'instance:t' }, { object: id, component: 'instance:clock' });
    for (let part = 0; part < 4; part++) {
      const child = `part:${actor}-${part}`;
      add(child, [transform((part % 2) * .8 - .4, Math.floor(part / 2) * .8 - .4), sprite(part)], id);
      writable.push({ object: child, component: 'instance:sprite' });
    }
  }
  const body = objects.find(object => object.id === 'fixture:body')!;
  body.components.find(entry => entry.id === 'fixture:rigidbody')!.data.velocity = { x: .25, y: 0 };
  manifest.seed = 1801;
  manifest.builtin_components.push('render:sprite2d');
  manifest.modules = [{ id: 'module:combined', source: 'scripts/combined.ts' }];
  manifest.systems = [{ id: 'system:combined', module: 'module:combined', export: 'update', object_namespace: null, writable }];
  put('animations/clocks.json', { version: 'native-animation-clocks/1', catalog: [{ id: 'animation:combined', ticks_per_second: 60,
    clips: [{ id: 'clip:idle', duration_ticks: 60 }, { id: 'clip:walk', duration_ticks: 60 }] }], bindings });
  put('scripts/combined.ts', `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 if(!ctx.readAnimation||!ctx.controlAnimation||!ctx.controlAudio)throw Error('COMBINED_CAPABILITY_UNAVAILABLE');
 if(ctx.tick===0)ctx.controlAudio({voice:'voice:neutral',control:{op:'play',clip:'clip:neutral-tone',looping:true}});
 for(let actor=0;actor<32;actor++){
  const instance='animation-instance:combined-'+actor;
  if(ctx.tick===120)ctx.controlAnimation({instance,control:{op:'play',clip:'clip:walk',looping:true}});
  const clock=ctx.readAnimation(instance);
  ctx.writeField('actor:'+actor,'instance:t','/position/x',(actor%8)*3-10.5+clock.sourceTick/60);
  if(ctx.tick===90)for(let part=0;part<4;part++)ctx.writeField('part:'+actor+'-'+part,'instance:sprite','/tint','#80ffffff');
 }
 ctx.writeField('fixture:ui','fixture:ui-state','/text','Combined '+ctx.tick);
 ctx.setState({tick:ctx.tick,input:ctx.readInput('input:neutral'),random:ctx.randomU32(),animation:ctx.readAnimation('animation-instance:combined-0')});
}});
`);
  put(manifest.resource_catalog, resources); put(manifest.scene, scene); put('scripts/runtime.json', manifest);
  const definition = prepareNativeProjectDefinition(base.root, undefined, {
    imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
  });
  const counts = { gameplayObjects: objects.filter(object => object.id.startsWith('static:sprite-')).length,
    animatedActors: definition.command.animation!.bindings.length, materialParts: objects.filter(object => object.id.startsWith('part:')).length,
    totalSceneObjects: objects.length };
  assert.deepEqual([counts.gameplayObjects, counts.animatedActors, counts.materialParts], [1024, 32, 128]);
  assert.equal(new Set(objects.map(object => object.id)).size, objects.length);
  assert(objects.every(object => !object.components.some(entry => entry.type.endsWith('3d'))));
  return { root: base.root, preset: '2d' as const, manifest, scene, definition, counts, files: r17SourceFiles(base.root) };
}
