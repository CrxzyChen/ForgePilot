import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { startWindowsComputeGuard } from '../runtime-host/compute-process-guard.ts';
import { runAnimationParityScenario } from './animation-parity-scenario.ts';
import { runCapabilityLifecycleScenario } from './capability-lifecycle-scenario.ts';
import { runUiParityScenario } from './ui-parity-scenario.ts';
import { runPrefabParityScenario } from './prefab-parity-scenario.ts';
import { runAuthoringParityScenario } from './authoring-parity-scenario.ts';
import { createAuthoringParityMcp } from './authoring-parity-mcp-client.ts';
import { authoringRecipeMode } from './installed-authoring-test-protocol.ts';

const controller = new AbortController();
let started = false;
let release: (() => void) | undefined;
const cancel = () => {
  controller.abort(new Error('Installed authoring recipe cancelled.'));
  release?.();
};
process.on('disconnect', () => {
  cancel();
  if (!started) process.exit(1);
});
process.on('message', (message: unknown) => {
  if (!message || typeof message !== 'object' || !('type' in message)) return;
  if (message.type === 'cancel') cancel();
  if (message.type === 'execute') release?.();
});

const send = (message: unknown) =>
  new Promise<void>((resolveSend, reject) => {
    if (!process.connected || !process.send)
      return reject(new Error('Recipe host disconnected.'));
    process.send(message, (error) => (error ? reject(error) : resolveSend()));
  });

process.once('message', async (message: unknown) => {
  started = true;
  try {
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      message.type !== 'run' ||
      !('recipe' in message) ||
      typeof message.recipe !== 'string' ||
      !('root' in message) ||
      typeof message.root !== 'string' ||
      !isAbsolute(message.root) ||
      Object.keys(message).some(
        (key) => !['type', 'recipe', 'root'].includes(key),
      )
    )
      throw new Error('Invalid private authoring test startup.');
    const mode = authoringRecipeMode(message.recipe);
    const root = realpathSync(message.root);
    if (root !== message.root)
      throw new Error('Noncanonical authoring test scratch directory.');
    const directory = dirname(fileURLToPath(import.meta.url));
    const source = import.meta.url.endsWith('.ts');
    const installation = resolve(directory, source ? '../..' : '../../..');
    const binary = (name: string) =>
      join(installation, source ? 'target/debug' : 'bin', `${name}.exe`);
    // No computation children may start until Job assignment is acknowledged by the host.
    const guard = await startWindowsComputeGuard(process.ppid);
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    await send({ type: 'ready', pid: process.pid, guardPid: guard.pid });
    if (!controller.signal.aborted) await gate;
    controller.signal.throwIfAborted();
    const options = {
      output: root,
      templateRoot: join(installation, 'templates'),
      kernelCliPath: binary('kernelctl'),
      runtimeExecutable: binary('game-runtime'),
      signal: controller.signal,
      createMcp(projectRoot: string) {
        const client = createAuthoringParityMcp({
          projectRoot,
          entry: join(
            installation,
            source
              ? 'studio/server/engine-mcp-server.ts'
              : 'dist/electron/engine-mcp/server.js',
          ),
          kernelCliPath: binary('kernelctl'),
          worldRuntimePath: binary('game-runtime'),
          playerPath: binary('ai-game-player'),
        });
        if (process.connected)
          process.send?.({ type: 'mcp-started', pid: client.pid });
        return client;
      },
    };
    const result = await (mode === 'capability'
      ? runCapabilityLifecycleScenario(options)
      : mode === 'animation'
        ? runAnimationParityScenario({
            ...options,
            fixtureRoot: source
              ? join(installation, 'fixtures/r10/native-animation-project')
              : join(directory, 'fixtures/animation'),
          })
        : mode === 'ui'
          ? runUiParityScenario(options)
          : mode === 'prefab'
            ? runPrefabParityScenario(options)
            : runAuthoringParityScenario({ ...options, mode }));
    controller.signal.throwIfAborted();
    await send({
      type: 'result',
      result: {
        version: 'installed-authoring-test-result/1',
        recipe: message.recipe,
        backend: 'game-runtime',
        status: 'completed',
        qualification: 'NOT_EVALUATED',
        scenario: result,
        diagnostics: [],
      },
    });
  } catch (error) {
    if (process.connected)
      await send({
        type: 'failure',
        message: error instanceof Error ? error.message : String(error),
      }).catch(() => {});
    process.exitCode = 1;
  } finally {
    // Scenario cleanup is complete. Job closure also stops private idle services.
    process.exit(process.exitCode ?? 0);
  }
});
