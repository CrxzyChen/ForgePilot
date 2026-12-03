import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import contract from '../../docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json' with { type: 'json' };

const gatePath = contract.originalLifecycle;
const original = JSON.parse(readFileSync(gatePath, 'utf8'));
assert.equal(original.status, 'PASS');
assert.deepEqual(original.failures, []);
assert.deepEqual(original.skips, []);
assert.deepEqual(original.changedInputs, []);
const packagePath = Object.keys(original.hashes).find((p) =>
  p.endsWith('lifecycle.player.json'),
)!;
assert(packagePath);
assert.equal(hashFile(packagePath), original.hashes[packagePath]);
const root = dirname(packagePath);
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
const binary = resolve('target/release/ai-game-player.exe');
assert.equal(hashFile(binary), contract.originalBinarySha256);
const base = resolve(
  'artifacts/engine-functional/r16-native-ui-resource-frames',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'fixture-'));
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
const originals = Object.entries(original.hashes).filter(([p]) =>
  resolve(p).startsWith(resolve(root) + '\\'),
);
for (const [path, expected] of originals)
  assert.equal(hashFile(path), expected, path);
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'native-ui-resource-fixture',
  'CURRENT_COMPILER_EXACT_NATIVE_RESOURCE_LIFECYCLE_PACKAGE_ONLY',
  [
    {
      id: 'current-compiler-exact-native-lifecycle-package',
      run() {
        const result = createNativePlayerPackagePreparer({
          imageInspectorExecutable: binary,
          uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
        })(
          root,
          {
            id: 'fixture:player-lifecycle',
            name: 'R16 Player UI Input',
            version: '1',
          },
          manifest.scene,
          'functional-r16',
        );
        const old = readFileSync(packagePath);
        assert.deepEqual(
          JSON.parse(JSON.stringify(result.payload)),
          JSON.parse(old.toString('utf8')),
        );
        const current = Buffer.from(JSON.stringify(result.payload, null, 2));
        assert.deepEqual(current, old);
        const currentPackage = join(out, 'lifecycle.player.json');
        writeFileSync(currentPackage, current);
        return {
          originalGate: gatePath,
          fixtureRoot: root,
          originalPackage: packagePath,
          currentPackage,
          packageSha256: hashFile(packagePath),
          exactJsonAndBytes: true,
          nativeBinarySha256: hashFile(binary),
          scope:
            'Read-only current compiler re-admission; original project/files/binary untouched. Does not relabel historical full parent current.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/testing/R16-NATIVE-UI-RESOURCE-FRAMES.json',
    ...Object.keys(deps.metafile!.inputs),
    gatePath,
    ...originals.map(([p]) => p),
    binary,
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  ],
  () => [join(out, 'lifecycle.player.json')].filter(existsSync),
);
