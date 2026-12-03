import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = 'artifacts/engine-functional/r18-workbench-journey/prepared-05ldo8vu/fixture.json';
const fixture = readJson<{ presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath);
const base = resolve('artifacts/engine-functional/r18-controller-initial-parameters'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];
const inputs = fixture.presets.filter(p => p.preset !== '2d').flatMap(seed => Object.keys(seed.sourceHashes).map(path => join(seed.root, path)));
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R18', 'r18-engine-qualification/1', 'controller-initial-parameters', 'COMPILER_REJECTION_AND_LEGAL_SDK_WRITE_NOT_FULL_QUALIFICATION', fixture.presets.filter(p => p.preset !== '2d').map(seed => ({
  id: seed.preset, async run() {
    const root = join(out, seed.preset);
    for (const [path, hash] of Object.entries(seed.sourceHashes)) {
      const from = join(seed.root, path), target = join(root, path); assert.equal(hashFile(from), hash);
      mkdirSync(dirname(target), { recursive: true }); copyFileSync(from, target); artifacts.push(target);
    }
    const compile = () => prepareNativeProjectDefinition(root, undefined, backend);
    compile();
    const scenePath = join(root, 'scenes/main.game.json'), original = readFileSync(scenePath);
    for (const componentId of ['instance:parameters', 'instance:controller']) {
      const scene = JSON.parse(original.toString()) as { objects: Array<{ id: string; components: Array<{ id: string; data: Record<string, unknown> }> }> };
      scene.objects.find(o => o.id === 'actor:0')!.components.find(c => c.id === componentId)!.data.p_speed = .5;
      writeFileSync(scenePath, JSON.stringify(scene)); const before = hashFile(scenePath);
      try {
        assert.throws(compile, (error: unknown) => {
          assert(error instanceof ProjectError);
          assert.equal(error.code, 'NATIVE_CONTROLLER_COMPONENT_INVALID');
          assert.deepEqual(error.details, { objectId: 'actor:0', componentId: 'instance:parameters', fieldPath: '/p_speed', controllerComponentId: 'instance:controller', expected: componentId === 'instance:controller' ? .5 : 0, actual: componentId === 'instance:parameters' ? .5 : 0 });
          return true;
        });
        assert.equal(hashFile(scenePath), before);
      } finally { writeFileSync(scenePath, original); }
    }
    const scriptPath = join(root, 'scripts/render-animation.ts'), source = readFileSync(scriptPath, 'utf8');
    assert(source.includes(' for(let actor=0;actor<32;actor++){'));
    writeFileSync(scriptPath, source.replace(' for(let actor=0;actor<32;actor++){', " if(ctx.tick===0)ctx.writeField('actor:0','instance:parameters','/p_speed',.5);\n for(let actor=0;actor<32;actor++){"));
    const definition = compile(); assert.equal(definition.command.animation!.bindings.length, 32); assert.equal(definition.command.animation!.skins!.length, 128);
    const session = await NativeProjectSession.open(root, resolve('target/debug/game-runtime.exe'), { observe: false, render: false, seed: 1801, compilerBackend: backend });
    const pid = session.pid;
    try {
      const receipt = await session.advance([[], []]); assert.equal(receipt.failure, null); assert.equal(session.tick, 2);
      const observed = await session.observeNative([{ object: 'actor:0', component: 'instance:parameters' }, { object: 'actor:0', component: 'instance:controller' }]);
      assert.equal(observed.failed, false); assert.equal(observed.components.length, 2);
      for (const item of observed.components) {
        const value = item.component?.value; assert(value && typeof value === 'object' && 'p_speed' in value);
        assert.equal(value.p_speed, .5);
      }
      const path = join(out, seed.preset + '-observed.json'); writeFileSync(path, JSON.stringify({ receipt, observed }, null, 2)); artifacts.push(path);
    } finally { await session.close(); }
    assert(pid); assert.throws(() => process.kill(pid, 0));
    return { rejectedMismatches: 2, sourcePreserved: true, sdkWriteCommitted: true, actors: 32, skins: 128, processRetired: true };
  }
})), [process.argv[1]!, fixturePath, 'docs/design/R18-CONTROLLER-INITIAL-PARAMETERS-CONTRACT.json', ...Object.keys(deps.metafile!.inputs), 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', ...inputs], () => artifacts);
