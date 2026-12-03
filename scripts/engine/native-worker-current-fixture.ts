import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createNativeAccessFixture as createOriginal} from '../r10/native-access-fixture.ts';
import {nativeBuiltinComponents} from '../../studio/compiler/native-project-contract.ts';

/** Fresh contract admission only; preserves the original 512/256 workload and IDs. */
export function createNativeAccessFixture(root: string) {
  const files = createOriginal(root);
  const manifest = JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'));
  manifest.version = 'game-project/9';
  manifest.rendering = {version: 'native-scene-render/1'};
  manifest.builtin_components = ['render:camera2d'];
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
  scene.objects.push({id:'fixture:current-camera', name:'Current contract camera', enabled:true,
    parentId:null, order:scene.objects.length,
    components:nativeBuiltinComponents(manifest.builtin_components, manifest.version).map(d => ({
      id:'instance:current-camera', type:d.type, enabled:true,
      data:Object.fromEntries(d.fields.map(f => [f.name, structuredClone(f.default)])),
    })),
  });
  writeFileSync(join(root, 'scripts/runtime.json'), JSON.stringify(manifest));
  writeFileSync(join(root, manifest.scene), JSON.stringify(scene));
  // The original system body and its assertions are byte-for-byte unchanged.
  const script = readFileSync(join(root, 'scripts/work.ts'), 'utf8');
  writeFileSync(join(root, 'scripts/work.ts'), "import {defineSystem} from '@aigame/sdk';\n" +
    script.replace('export const update = {', 'export const update = defineSystem({').replace('}};', '}});'));
  return files;
}
