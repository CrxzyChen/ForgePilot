import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { handleAssetBrokerRequest } from '../studio/electron/asset-broker-http.ts';
import { ProjectError } from '../studio/contracts/project.ts';

const output = mkdtempSync(resolve('artifacts/r9-host-boundaries-'));
let activeRoot = output,
  dispatches = 0;
const options = {
  token: 'boundary-fixture',
  activeRoot: () => activeRoot,
  dispatch: async (name, input) => {
    dispatches++;
    if (name !== 'asset.job_list')
      throw new ProjectError('ASSET_BROKER_TOOL_NOT_FOUND', 'Not exposed', {
        name,
      });
    return { jobs: [], input };
  },
};
const server = createServer((request, response) => {
  void handleAssetBrokerRequest(options, request, response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const body = { projectRoot: output, name: 'asset.job_list', arguments: {} };
const checks = [];
try {
  for (const spec of [
    { id: 'missing-token', token: '', status: 404 },
    { id: 'wrong-token', token: 'wrong', status: 404 },
    { id: 'wrong-path', path: '/other', status: 404 },
    { id: 'wrong-method', method: 'PUT', status: 404 },
    {
      id: 'wrong-project',
      body: { ...body, projectRoot: join(output, 'other') },
      status: 400,
      code: 'ASSET_BROKER_PROJECT_REJECTED',
    },
    {
      id: 'too-large',
      body: { ...body, padding: 'x'.repeat(256 * 1024) },
      status: 400,
      code: 'ASSET_BROKER_REQUEST_TOO_LARGE',
    },
    {
      id: 'missing-tool',
      body: { ...body, name: null },
      status: 400,
      code: 'ASSET_BROKER_ARGUMENT_INVALID',
    },
  ]) {
    const response = await fetch(base + (spec.path ?? '/v1/asset-tools'), {
      method: spec.method ?? 'POST',
      headers: {
        authorization: `Bearer ${spec.token ?? options.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(spec.body ?? body),
    });
    assert.equal(response.status, spec.status, spec.id);
    const result = await response.json();
    if (spec.code) assert.equal(result.error.code, spec.code, spec.id);
    assert.equal(dispatches, 0, spec.id);
    checks.push(spec.id);
  }
  activeRoot = null;
  const closed = await fetch(base + '/v1/asset-tools', {
    method: 'POST',
    headers: { authorization: `Bearer ${options.token}` },
    body: JSON.stringify({ ...body, projectRoot: process.cwd() }),
  });
  assert.equal(
    (await closed.json()).error.code,
    'ASSET_BROKER_PROJECT_REJECTED',
  );
  assert.equal(dispatches, 0);
  checks.push('closed-project');
  activeRoot = output;
  const response = await fetch(base + '/v1/asset-tools', {
    method: 'POST',
    headers: { authorization: `Bearer ${options.token}` },
    body: JSON.stringify(body),
  });
  assert.deepEqual(await response.json(), {
    ok: true,
    value: { jobs: [], input: {} },
  });
  assert.equal(dispatches, 1);
  checks.push('authorized-dispatch');
} finally {
  await new Promise((done) => server.close(done));
}

await build({
  entryPoints: ['studio/electron/command-handler.ts'],
  outfile: join(output, 'handler.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  logLevel: 'silent',
});
for (const name of ['trusted', 'untrusted'])
  writeFileSync(
    join(output, name + '.html'),
    '<!doctype html><title>R9 isolated sender</title>',
  );
writeFileSync(
  join(output, 'preload.cjs'),
  "const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('fixture',{invoke:value=>ipcRenderer.invoke('r9:command',value)});",
);
writeFileSync(
  join(output, 'runner.cjs'),
  `
const {app,BrowserWindow,ipcMain}=require('electron');const fs=require('node:fs');const assert=require('node:assert/strict');
const {trustedCommandHandler}=require('./handler.cjs');app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.disableHardwareAcceleration();
app.whenReady().then(async()=>{let calls=0;const windows=[];try{
ipcMain.handle('r9:command',trustedCommandHandler(${JSON.stringify(pathToFileURL(join(output, 'trusted.html')).href)},async input=>{calls++;if(input.fail)throw Error('fixture-failure');return {echo:input};}));
for(const name of ['trusted','untrusted']){const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(join(output, 'preload.cjs'))},contextIsolation:true,nodeIntegration:false,sandbox:true}});windows.push(w);await w.loadFile(${JSON.stringify(output)}+'/'+name+'.html');}
assert.deepEqual(await windows[0].webContents.executeJavaScript('window.fixture.invoke({value:42})'),{ok:true,value:{echo:{value:42}}});assert.equal(calls,1);
assert.deepEqual(await windows[0].webContents.executeJavaScript('window.fixture.invoke({fail:true})'),{ok:false,error:{code:'COMMAND_EXECUTION_FAILED',message:'fixture-failure'}});assert.equal(calls,2);
await assert.rejects(windows[1].webContents.executeJavaScript('window.fixture.invoke({value:99})'),/IPC|renderer/);assert.equal(calls,2);
fs.writeFileSync(${JSON.stringify(join(output, 'electron-result.json'))},JSON.stringify({passed:true,trustedSender:true,operationError:true,untrustedSenderRejectedBeforeOperation:true,calls}));windows.forEach(w=>w.destroy());app.exit(0);
}catch(error){console.error(error);windows.forEach(w=>w.destroy());app.exit(1);}});
`,
);
const run = spawnSync(electron, [join(output, 'runner.cjs')], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30000,
});
assert.equal(run.status, 0, run.stdout + run.stderr + String(run.error ?? ''));
const files = [
  'studio/electron/command-handler.ts',
  'studio/electron/asset-broker-http.ts',
  'studio/electron/main.ts',
  'scripts/check-r9-host-boundaries.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      partial: true,
      checks,
      electron: JSON.parse(
        readFileSync(join(output, 'electron-result.json'), 'utf8'),
      ),
      node: process.version,
      platform: process.platform,
      sources: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
      scope:
        'Real HTTP and isolated Electron IPC adapters. No full application permission workflow acceptance.',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, partial: true, output }, null, 2));
