import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioAssetJobBroker } from '../../studio/workspace/asset-jobs/index.ts';
const output = mkdtempSync(resolve('artifacts/asset-concurrency-review-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(output, 'projects'),
  directoryName: 'fixture',
  name: 'Asset concurrency review',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const requests = [];
const broker = new StudioAssetJobBroker({
  projectRoot: root,
  registry,
  getCredentialRef: () => 'credential:synthetic',
  getProviderConnection: () => ({
    credentialRef: 'credential:synthetic',
    apiHost: 'http://127.0.0.1:43929/v1',
  }),
  resolveCredential: () => 'SYNTHETIC_NOT_A_REAL_SECRET',
  fetchImpl: async (_url, init) =>
    new Promise((resolve) => requests.push({ signal: init.signal, resolve })),
});
const job = broker.submit({
  kind: 'image',
  providerId: 'openai',
  modelId: 'gpt-image-2',
  prompt: 'local mock fixture',
  outputName: 'fixture.png',
});
const first = broker.approveAndRun(job.id, 'human');
const second = broker.approveAndRun(job.id, 'human');

broker.cancel(job.id);
const cancelledSignals = requests.map((r) => r.signal.aborted);

for (const r of requests)
  r.resolve(Response.json({ error: 'synthetic rejection' }, { status: 400 }));
await Promise.allSettled([first, second]);
const checks = [
  {
    id: 'A01',
    actual: requests.length === 1 && cancelledSignals.every(Boolean),
    expected: true,
    passed: requests.length === 1 && cancelledSignals.every(Boolean),
  },
];
const result = {
  checks,
  scope: 'fully injected fetch; no network, real credentials or spending',
  sameJobSubmittedTwice: true,
  providerCalls: requests.length,
  cancelledSignals,
  finalStatus: broker.list().find((j) => j.id === job.id).status,
};
writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
registry.dispose();
manager.closeProject();
console.log(JSON.stringify({ output, ...result }, null, 2));
