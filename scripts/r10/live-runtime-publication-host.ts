import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
const registry = new StudioCommandRegistry({
  projectRoot: resolve(process.argv[2]!),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const send = (value: unknown) =>
  process.stdout.write(JSON.stringify(value) + '\n');
registry.onRuntimePublication((update) => send({ update }));
let closing: Promise<void> | undefined;
const close = () =>
  (closing ??= (async () => {
    await registry.executeAsync('runtime.stop');
    registry.dispose();
    await NativeSessionHost.shutdownIdleWorkers();
  })());
const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  void (async () => {
    const request = JSON.parse(line);
    try {
      let value: unknown;
      if (request.kind === 'refresh') registry.refreshRuntimePublication();
      else if (request.kind === 'input')
        value = registry.queueRuntimeInput(request.input);
      else if (request.kind === 'execute')
        value = await registry.executeAsync(request.command, request.input);
      else if (request.kind === 'close') {
        await close();
        lines.close();
      } else throw Error('Unknown harness command');
      send({ id: request.id, result: { ok: true, value } });
    } catch (error) {
      send({
        id: request.id,
        result: {
          ok: false,
          error: { code: 'TEST_HOST', message: String(error) },
        },
      });
    }
  })().catch((error) => {
    console.error(error);
    process.exitCode = 1;
    lines.close();
  });
});
lines.on('close', () => {
  void close().finally(() => process.stdin.destroy());
});
