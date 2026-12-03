import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';

/** Complete neutral source, initialized using the installed sole Game SDK. */
export function createAudio2PublicFixture(
  parent: string,
  family: 'audio' | 'mixed' | 'ui' = 'mixed',
) {
  const target = createUiAudioTargetFixture(parent, false);
  const { root, manifest, scene } = target;
  const audio = family !== 'ui',
    ui = family !== 'audio';
  if (!audio) delete manifest.audio;
  if (!ui) delete manifest.ui;
  scene.objects = (scene.objects as SceneObjectDocument[]).filter((o) =>
    o.components.every(
      (c) =>
        (audio || !c.type.startsWith('audio:')) &&
        (ui || c.type !== 'ui:state'),
    ),
  );
  const keys = new Set(scene.objects.map((o: SceneObjectDocument) => o.id));
  manifest.systems[0].writable = manifest.systems[0].writable.filter(
    (k: { object: string }) => keys.has(k.object),
  );
  const resources = target.resources.filter((r) =>
    r.kind === 'audio' ? audio : ui,
  );
  const put = (path: string, value: unknown) =>
    writeFileSync(
      join(root, path),
      typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n',
    );
  put('assets/native-resources.json', {
    version: 'native-resource-catalog/3',
    resources,
  });
  put('scripts/runtime.json', manifest);
  put('input/actions.json', {
    version: 'input-actions/1',
    actions: [{ id: 'ui:activate', bindings: ['Enter'] }],
  });
  put(manifest.scene, scene);
  const original = readFileSync(join(root, 'scripts/ui-audio.ts'), 'utf8');
  const source =
    family === 'mixed'
      ? original
      : family === 'audio'
        ? original.replace(
            " if(ctx.tick%60===0)ctx.writeField('fixture:row-000','instance:ui','/text','当前 Tick '+ctx.tick);",
            '',
          )
        : "import {defineSystem} from '@aigame/sdk';\nexport const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick%60===0)ctx.writeField('fixture:row-000','instance:ui','/text','当前 Tick '+ctx.tick);}});\n";
  put('scripts/ui-audio.ts', source);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  return { ...target, manifest, scene, resources, files, family };
}
