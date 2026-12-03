import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {modelPng} from '../fixtures/model-png.ts';
import {hashFile} from './evidence.ts';

export function prepareMixedSceneFixture(root: string) {
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const put = (path: string, value: unknown) =>
  writeFileSync(
    join(root, path),
    typeof value === 'string' || Buffer.isBuffer(value)
      ? value
      : JSON.stringify(value, null, 2),
  );
const originalScript = readFileSync(join(root, 'scripts/ui-audio.ts'), 'utf8');
const voicesDeclaration = originalScript.slice(originalScript.indexOf('const voices='), originalScript.indexOf('export const update='));
assert(voicesDeclaration.startsWith('const voices=') && voicesDeclaration.includes('voice:neutral-31'));
const main = read('scripts/runtime.json');
assert.equal(main.version, 'game-project/10');
assert.equal(main.audio.version, 'native-scene-audio/2');
assert.equal(read('audio/voices.json').voices.length,32);
assert.equal(read('ui/main.ui.json').nodes.filter((n: {id: string})=>n.id.startsWith('row-')).length,200);
main.persistence = 'native-persistence-mailbox/2';
const second = structuredClone(main);
const scene = read(main.scene);
const nextScene = structuredClone(scene);
const catalog = read('ui/catalog.json');
const nextCatalog = structuredClone(catalog);
const document = read('ui/main.ui.json');
const nextDocument = structuredClone(document);
const bindings = {
  'ui:main': 'F10',
  'ui:next': 'F11',
  'scene:next': 'KeyN',
  'scene:main': 'KeyB',
  'game:enter': 'Enter',
  'game:space': 'Space',
  'game:click': 'Mouse0',
  'game:key': 'KeyA',
};
put('input/actions.json', {
  version: 'input-actions/1',
  actions: Object.entries(bindings).map(([id, key]) => ({
    id,
    bindings: [key],
  })),
});
main.input_actions = {
  'ui:main': 'number',
  'scene:next': 'number',
  'game:enter': 'number',
  'game:space': 'number',
  'game:click': 'number',
  'game:key': 'number',
};
second.input_actions = {
  ...main.input_actions,
  'ui:next': 'number',
  'scene:main': 'number',
};
delete second.input_actions['ui:main'];
delete second.input_actions['scene:next'];
second.scene = 'scenes/next.game.json';
second.modules[0].source = 'scripts/ui-next.ts';
second.ui.source = 'ui/next-catalog.json';
nextCatalog.documents[0].source = 'ui/next.ui.json';
for (const binding of catalog.documents[0].bindings) binding.action = 'ui:main';
for (const binding of nextCatalog.documents[0].bindings)
  binding.action = 'ui:next';
document.nodes.find((n: { id: string }) => n.id === 'title').text =
  '主场景 · 图像与输入';
nextDocument.nodes.find((n: { id: string }) => n.id === 'title').text =
  '新场景 · 图像与输入';
nextDocument.nodes.find(
  (n: { id: string }) => n.id === 'image',
).image.resource = 'image:alternate';
for (const [target, prefix] of [
  [scene, '主场'],
  [nextScene, '新场'],
] as const) {
  target.objects.find((o: {id:string})=>o.id==='fixture:row-001').components.find((c:{type:string})=>c.type==='ui:state').data.text='游戏0';
  const object = target.objects.find(
    (o: { id: string }) => o.id === 'fixture:row-000',
  );
  object.components.find(
    (c: { type: string }) => c.type === 'ui:state',
  ).data.text = prefix + '触发0';
}
put('assets/alternate-ui.png', modelPng(16, 255, 16, [255, 0, 255]));
const resources = read('assets/native-resources.json');
resources.resources.push({
  id: 'image:alternate',
  kind: 'image',
  projectPath: 'assets/alternate-ui.png',
  sourceHash: hashFile(join(root, 'assets/alternate-ui.png')),
});
put('assets/native-resources.json', resources);
for (const [source, prefix, action, next, trigger] of [
  ['scripts/ui-audio.ts', '主场', 'ui:main', 'scene:next', 'scene:next'],
  ['scripts/ui-next.ts', '新场', 'ui:next', 'scene:main', 'scene:main'],
]) {
  put(
    source!,
    `import {defineSystem} from '@aigame/sdk';${voicesDeclaration}export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)for(const row of voices)ctx.controlAudio!({voice:row.voice,control:{op:'play',clip:row.clip,looping:true}});for(const event of ctx.inputEvents()){if(event.action.startsWith('game:')){const before=String(ctx.readField('fixture:row-001','instance:ui','/text'));ctx.writeField('fixture:row-001','instance:ui','/text','游戏'+((Number(before.slice(2))||0)+1));}if(event.value!==1)continue;if(event.action==='${action}'){const old=String(ctx.readField('fixture:row-000','instance:ui','/text'));ctx.writeField('fixture:row-000','instance:ui','/text','${prefix}触发'+((Number(old.slice(4))||0)+1));}if(event.action==='${trigger}')ctx.requestScene('${next}');}}});\n`,
  );
}
put('scripts/runtime.json', main);
put('scripts/next-runtime.json', second);
put(main.scene, scene);
put(second.scene, nextScene);
put('ui/catalog.json', catalog);
put('ui/next-catalog.json', nextCatalog);
put('ui/main.ui.json', document);
put('ui/next.ui.json', nextDocument);
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'scene:main': { manifest: 'scripts/runtime.json' },
    'scene:next': { manifest: 'scripts/next-runtime.json' },
  },
});

}
