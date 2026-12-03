import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const origin = resolve(process.argv[2]!);
const base = resolve('artifacts/r10-native-audio-window-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const cases = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
  const root = join(output, preset);
  cpSync(join(origin, preset), root, { recursive: true });
  const path = join(root, 'assets/tone.wav');
  const wave = readFileSync(path);
  assert.equal(wave.length, 2044);
  for (let i = 0; i < 1000; i++)
    wave.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 16000),
      44 + i * 2,
    );
  writeFileSync(path, wave);
  const catalogPath = join(root, 'assets/native-resources.json');
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  catalog.resources[0].sourceHash = createHash('sha256')
    .update(wave)
    .digest('hex');
  writeFileSync(catalogPath, JSON.stringify(catalog));
  const script = join(root, 'scripts/audio.ts');
  const code = readFileSync(script, 'utf8');
  assert(code.includes('onFixedUpdate(ctx)'));
  writeFileSync(
    script,
    code.replace(
      'onFixedUpdate(ctx){',
      "onFixedUpdate(ctx){if(ctx.tick===0)ctx.controlAudio!({voice:'voice:a',control:{op:'volume',value:0.01}});",
    ),
  );
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  const built = prepareNativePlayerPackage(
    root,
    { id: 'fixture:audio-window', name: 'Native audio window', version: '1' },
    manifest.scene,
    'test',
  );
  const packagePath = join(root, 'player-package.json');
  writeFileSync(packagePath, JSON.stringify(built.payload));
  cases.push({
    preset,
    root,
    packagePath,
    packageHash: createHash('sha256')
      .update(readFileSync(packagePath))
      .digest('hex'),
    sourceHash: catalog.resources[0].sourceHash,
  });
}
writeFileSync(join(output, 'packages.json'), JSON.stringify(cases, null, 2));
console.log(JSON.stringify({ output, cases }));
