import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { hashFile } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r14-slope-probe', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r14-slope-probe/run-'));
const runtime = resolve('target/release/game-runtime.exe');
const rows = [];
for (const z of [-18.6, -7.8, -6.6, -5.4, 0, 6.6, 18.6]) {
  const fixture = createMotionFixture(output, 'probe-' + String(z).replace('.', '-'));
  const manifest = JSON.parse(readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'));
  manifest.physics.version = 'native-scene-physics/2';
  manifest.physics.capacity = 2;
  manifest.physics.layers.forEach((layer: { restitution: number }) => { layer.restitution = 0; });
  delete manifest.navigation;
  manifest.systems[0].writable = [{ object: 'motion:body-074', component: 'instance:t' }];
  const scene = JSON.parse(readFileSync(join(fixture.root, fixture.scenes[1]!), 'utf8'));
  scene.objects = scene.objects.filter((object: { id: string }) => ['motion:body-074', 'motion:body-112'].includes(object.id));
  const angle = Math.PI / 9;
  for (const object of scene.objects) {
    const transform = object.components.find((c: { type: string }) => c.type === 'core:transform3d').data;
    if (object.id === 'motion:body-074') transform.position = { x: 0.5, y: Math.tan(angle) * 0.5 + 0.5 + 0.36 / Math.cos(angle), z: Math.fround(z) };
    else { transform.position = { x: 0, y: 0, z: 0 }; transform.rotation = { x: 0, y: 0, z: 20 }; }
  }
  writeFileSync(join(fixture.root, 'scripts/runtime.json'), JSON.stringify(manifest));
  writeFileSync(join(fixture.root, fixture.scenes[1]!), JSON.stringify(scene));
  writeFileSync(join(fixture.root, 'scripts/motion-3d.ts'), `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(!ctx.moveCharacter||!ctx.readCharacterMovement)throw Error('missing');if(ctx.tick===0)ctx.moveCharacter({body:'motion:body-074',translation:[1,-.05,0]});if(ctx.tick===1)ctx.setState({result:ctx.readCharacterMovement('motion:body-074')});}});`);
  const session = await NativeProjectSession.open(fixture.root, runtime, { observe: true, observeSdkAccess: true, render: false });
  try {
    const reply = await session.advance([[], []]);
    assert.equal(reply.failure, null);
    const tick = reply.ticks[1] as { state: { systems: Record<string, unknown> } };
    const row = { z, result: tick.state.systems['motion:system'], reply, scope: 'DIAGNOSTIC_TWO_BODY_REDUCTION_NOT_ACCEPTANCE' };
    rows.push(row);
    const path = join(output, 'probe-' + z + '.json');
    writeFileSync(path, JSON.stringify(row, null, 2) + '\n');
    console.log(JSON.stringify({ z, result: row.result }));
  } finally { await session.close(); }
}
writeFileSync(join(output, 'result.json'), JSON.stringify({ scope: 'DIAGNOSTIC_NOT_ACCEPTANCE', source: 'scripts/engine/probe-r14-character-slope.ts', runtime, binarySha256: hashFile(runtime), rows }, null, 2) + '\n');
console.log(output);
