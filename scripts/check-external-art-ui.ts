import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { build } from 'vite';
const root = resolve('.');
const onlyCase = process.argv
  .find((value) => value.startsWith('--case='))
  ?.slice(7);
mkdirSync(join(root, 'artifacts'), { recursive: true });
const out = mkdtempSync(join(root, 'artifacts/external-art-ui-'));
const index = join(out, 'index.html');
writeFileSync(
  index,
  '<!doctype html><html><head><meta charset="utf-8"><title>External art UI · isolated verification</title><link rel="stylesheet" href="../../studio/electron/renderer/styles.css"><style>html,body,#root{height:100%;margin:0;overflow:auto}.external-art-test-navigation{display:flex;gap:6px;padding:8px}.external-art-test-navigation button{font-size:10px;background:#111721;color:#c9d1d9;border:1px solid #728091;padding:5px}.external-art-test-resources{width:min(320px,100%);height:calc(100% - 40px);overflow:auto}.settings-editor{height:calc(100% - 40px)}</style></head><body><div id="root"></div><script type="module" src="../../scripts/fixtures/external-art-ui.tsx"></script></body></html>',
);
await build({
  configFile: false,
  root: out,
  base: './',
  logLevel: 'warn',
  build: {
    outDir: join(out, 'dist'),
    emptyOutDir: true,
    minify: false,
    rolldownOptions: { input: index },
  },
});
const config = join(out, 'config.json');
writeFileSync(
  config,
  JSON.stringify(
    { out, index: join(out, 'dist/index.html'), onlyCase },
    null,
    2,
  ),
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const electron = createRequire(import.meta.url)('electron') as string;
const child = spawn(
  electron,
  [resolve('scripts/check-external-art-ui-probe.mjs'), config],
  { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let stdout = '',
  stderr = '';
child.stdout.on('data', (data) => {
  stdout += data;
  process.stdout.write(data);
});
child.stderr.on('data', (data) => {
  stderr += data;
  writeFileSync(join(out, 'stderr.log'), stderr);
});
const timer = setTimeout(() => child.kill(), 90000);
const exitCode = await new Promise<number | null>((done, fail) => {
  child.once('close', done);
  child.once('error', fail);
}).finally(() => clearTimeout(timer));
writeFileSync(
  join(out, 'process.json'),
  JSON.stringify({ exitCode, stdout, stderr }, null, 2),
);
const report = JSON.parse(
  readFileSync(join(out, 'ui-result.json'), 'utf8'),
) as {
  status: string;
  cases: Array<{ id: string; status: string; error?: string }>;
};
console.log(JSON.stringify({ out, ...report }));
assert.equal(exitCode, 0);
assert.equal(report.status, 'PASS');
