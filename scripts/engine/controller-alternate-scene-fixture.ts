import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
/** Fresh shared resources, with an explicit controller scene beside a basic default scene. */
export function createControllerAlternateSceneFixture(parent:string) {
  const f=createControllerProjectFixture(mkdtempSync(join(parent,'controller-alternate-'))),fullManifest=structuredClone(f.manifest),fullScene=structuredClone(f.scene);
  fullManifest.scene='scenes/controller-alternate.json';fullScene.id='scene:r15-controller-alternate';
  f.put(fullManifest.scene,fullScene);f.put('scripts/controller-runtime.json',fullManifest);
  const basic=structuredClone(f.manifest),scene=structuredClone(f.scene);
  basic.animation={version:'native-scene-animation/2',source:basic.animation.source,skins:basic.animation.skins};
  delete basic.physics;basic.builtin_components=basic.builtin_components.filter((t:string)=>!t.startsWith('physics:'));
  basic.systems[0].writable=[];
  // Basic scene owns only clocks; its guest must not access removed controller state.
  basic.modules[0]!.source='scripts/basic-render-animation.ts';
  f.put('scripts/basic-render-animation.ts','export function update() {}\n');
  for(const object of scene.objects)object.components=object.components.filter(c=>!c.type.startsWith('physics:')
    &&(!c.type.startsWith('animation:')||c.type==='animation:clock'));
  scene.id='scene:r15-basic-default';f.put(basic.scene,scene);f.put('scripts/runtime.json',basic);
  f.put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:controller':{manifest:'scripts/controller-runtime.json'},'fixture:basic':{manifest:'scripts/runtime.json'}}});
  return{...f,fullManifest,fullScene};
}
