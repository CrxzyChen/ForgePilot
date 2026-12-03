import assert from 'node:assert/strict';
import {cpSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isAbsolute, join, relative, resolve, sep} from 'node:path';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';

const [runtimeArg, playerArg, sourceArg, outputArg] = process.argv.slice(2);
assert(runtimeArg && playerArg && sourceArg && outputArg,
  'Usage: node scripts/check-runtime-debug-failure-state.mjs <runtime> <player> <source-project> <new-output-directory>');
const runtime = resolve(runtimeArg), player = resolve(playerArg);
const origin = resolve(sourceArg), output = resolve(outputArg);
const outputRelative = relative(origin, output);
assert(outputRelative.split(sep)[0] === '..' || isAbsolute(outputRelative),
  'Evidence must be outside the source project');
mkdirSync(output);
const checks = [], records = {};
const excluded = new Set(['.aigame', 'out', '.git', '.ai', '.codex', '.agents']);
const identity = view => ({session: view.snapshot.session, revision: view.snapshot.revision, stop: view.snapshot.stop});
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');

async function scenario(failing) {
  const name = failing ? 'failed-tick' : 'successful-tick';
  const root = join(output, name);
  cpSync(origin, root, {recursive: true, filter: path => !relative(origin, path).split(sep).some(part => excluded.has(part))});
  const manifest = JSON.parse(readFileSync(join(root, 'scripts/runtime.json')));
  const sourceModule = manifest.modules[0];
  const system = manifest.systems.find(row => row.module === sourceModule.id);
  assert(sourceModule && system && /^[A-Za-z_$][\w$]*$/u.test(system.export));
  writeFileSync(join(root, sourceModule.source), `import {defineSystem} from '@aigame/sdk';
export const ${system.export}=defineSystem({onFixedUpdate(ctx){
 const currentTick=ctx.tick;
 ${failing ? "throw new Error('REVIEW_COMMIT_TICK_FAILURE_'+currentTick);" : 'ctx.setState({reviewTick:currentTick});'}
}});
`);
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl' + (process.platform === 'win32' ? '.exe' : '')),
    worldRuntimePath: runtime,
    playerExecutablePath: player,
    uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
    runtimeExecution: 'native-run-loop/1',
  });
  const call = async (command, args = {}) => (await registry.executeAsync(command, args)).data;
  const record = records[name] = {};
  try {
    record.start = await call('runtime.script_debug.start', {
      saveEvolution: 'native-save-evolution-source-debug/1',
      worldDebug: 'native-save-evolution-world-debug/1',
    });
    const deadline = Date.now() + 60_000;
    do {
      record.paused = await call('runtime.script_debug.read');
      if (record.paused.snapshot.state === 'paused') break;
      await new Promise(resolve => setTimeout(resolve, 30));
    } while (Date.now() < deadline);
    assert.equal(record.paused.snapshot.state, 'paused');
    record.committed = await call('runtime.script_debug.commit_tick', identity(record.paused));
    record.state = await call('runtime.read_state');
    assert.equal(record.committed.snapshot.state, failing ? 'failed' : 'ready');
    assert.equal(record.state.status, failing ? 'failed' : 'paused');
    assert.equal(record.state.tick, failing ? 0 : 1);
    assert(record.committed.snapshot.stop > record.paused.snapshot.stop);
    if (failing) {
      assert.equal(record.state.diagnostics[0].code, 'SDK_SYSTEM_FAILED');
      assert.match(record.state.diagnostics[0].message, /REVIEW_COMMIT_TICK_FAILURE_0/u);
      record.followup = [];
      for (const [command, args, expectedCode] of [
        ['runtime.script_debug.continue', identity(record.committed), 'SCRIPT_DEBUG_TERMINAL'],
        ['runtime.script_debug.step', identity(record.committed), 'SCRIPT_DEBUG_TERMINAL'],
        ['runtime.script_debug.save_world', {...identity(record.committed), version: 'native-save-evolution-debug-world-save/1', slot: 'failed-world', write: 'replace'}, 'SCRIPT_DEBUG_SAVE_STATE'],
        ['runtime.script_debug.save_progress', {...identity(record.committed), version: 'native-save-evolution-debug-save/1', slot: 'failed-progress', write: 'replace'}, 'SCRIPT_DEBUG_SAVE_STATE'],
        ['runtime.script_debug.load_world', {...identity(record.committed), version: 'native-save-evolution-debug-world-load/1', slot: 'failed-world'}, 'SCRIPT_DEBUG_LOAD_STATE'],
      ]) {
        await assert.rejects(call(command, args), error => error.code === expectedCode);
        const state = await call('runtime.read_state');
        assert.equal(state.status, 'failed');
        assert.equal(state.tick, 0);
        assert.equal(state.diagnostics[0].code, 'SDK_SYSTEM_FAILED');
        record.followup.push({command, expectedCode, status: state.status, tick: state.tick});
      }
      checks.push('failed-commit-keeps-terminal-host-state-and-original-diagnostic');
      checks.push('terminal-controls-and-persistence-stay-rejected-without-status-downgrade');
    } else {
      assert(!record.state.diagnostics.some(row => row.severity === 'error'));
      checks.push('successful-commit-still-pauses-at-ready-boundary');
    }
    await call('runtime.stop');
    assert.equal((await call('runtime.read_state')).status, 'stopped');
  } finally {
    await registry.retireRuntimeSessions();
    registry.dispose();
    await NativeSessionHost.shutdownIdleWorkers();
  }
}

try {
  await scenario(true);
  await scenario(false);
  const sources = Object.fromEntries([
    'studio/workspace/runtime-control-service.ts',
    'studio/runtime-host/adapters/script-debug-transport.ts',
    'scripts/check-runtime-debug-failure-state.mjs',
  ].map(path => [path, sha(path)]));
  writeFileSync(join(output, 'result.json'), JSON.stringify({status: 'PASS', checks, records, sources,
    binaries: {runtime: {path: runtime, sha256: sha(runtime)}, player: {path: player, sha256: sha(player)}}}, null, 2) + '\n');
  for (const check of checks) console.log('PASS', check);
} catch (error) {
  writeFileSync(join(output, 'failure.json'), JSON.stringify({checks, records, error: String(error), stack: error.stack}, null, 2) + '\n');
  throw error;
}
