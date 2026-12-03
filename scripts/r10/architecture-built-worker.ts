import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { NativeSessionHost as HostImplementation } from '../../studio/runtime-host/native-session-host.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { createHostPresentationDecoders } from '../../studio/presentation/host-presentation-decoders.ts';

export async function checkBuiltWorker() {
  const stage = resolve('artifacts/r10-architecture/electron-build/final');
  const scratch = mkdtempSync(resolve('artifacts/r10-architecture/built-worker-'));
  const manager = new ProjectManager({ templateRoot: join(stage, 'templates'), storageDirectory: join(scratch, 'studio'), engineVersion: '0.4.0-preview.1' });
  const project = manager.createProject({ parentDirectory: scratch, name: 'Compiled framework worker', directoryName: 'project', preset: 'empty-2d', initializeGit: false });
  const binary = resolve('target/debug/game-runtime.exe');
  const source = await NativeSessionHost.open(project.root, binary, { render: true });
  let compiled: HostImplementation | undefined;
  try {
    compiled = await HostImplementation.open(project.root, binary, { render: true }, { workerUrl: pathToFileURL(join(stage, 'dist/electron/native-session-worker/worker.js')), decoders: createHostPresentationDecoders });
    await source.advance([[], [], []]);
    await compiled.advance([[], [], []]);
    assert.equal(source.tick, 3); assert.equal(compiled.tick, 3);
    assert.deepEqual(await source.checkpoint(), await compiled.checkpoint());
    assert.deepEqual(source.renderSnapshot(1, 0)?.payload, compiled.renderSnapshot(1, 0)?.payload);
    return { project: project.root, sourceAndCompiledWorkerTicks: 3, checkpointAndPresentationParity: true, installedResourceLayout: 'appRoot/dist/electron + sdk + templates', scope: 'Real compiled Worker/child process; no Electron window or installation' };
  } finally {
    await source.close(); await compiled?.close();
    await HostImplementation.shutdownIdleWorkers();
  }
}
