import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { readPackageVerificationWithImage } from '../../studio/workspace/game-package-verification.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = 'artifacts/engine-functional/R17/P88-02-mcp-package-media/run-GvAdcR/result.json';
const fixture = readJson<{ hashes: Record<string, string> }>(fixturePath);
const image = Object.keys(fixture.hashes).find(p => p.includes('project-0') && p.endsWith('native-window.png'))!;
const metadata = Object.keys(fixture.hashes).find(p => p.includes('project-0') && /package-verifications[\\/][a-f0-9]{64}\.json$/.test(p))!;
for (const p of [image, metadata]) assert.equal(hashFile(p), fixture.hashes[p]);
const receipt = readJson<ReturnType<typeof readPackageVerificationWithImage>['receipt']>(metadata);
const base = resolve('artifacts/engine-functional/r17-package-read-race'); fs.mkdirSync(base, { recursive: true });
const root = fs.mkdtempSync(join(base, 'run-'));
const frame = join(root, receipt.frame.path), record = join(root, '.aigame/local/package-verifications', receipt.verificationId.slice(21) + '.json');
fs.mkdirSync(join(root, '.aigame/local/package-verifications/run-abcdef'), { recursive: true });
const original = { lstatSync: fs.lstatSync, readFileSync: fs.readFileSync, openSync: fs.openSync, readSync: fs.readSync, closeSync: fs.closeSync };
const outputs: string[] = [];
const cases = (['frame', 'receipt'] as const).flatMap(kind => (['after-path-stat', 'before-data-read'] as const).map(stage => ({
  id: `${kind}-${stage}`, run() {
    fs.copyFileSync(image, frame); fs.copyFileSync(metadata, record);
    const target = kind === 'frame' ? frame : record, max = kind === 'frame' ? 33554432 : 1048576;
    let stats = 0, mutated = false, returned = 0, fileApiReturned = 0, maxRequest = 0, opens = 0, closes = 0;
    const descriptors = new Set<number>();
    const mutate = () => {
      if (mutated) return;
      mutated = true;
      const size = original.lstatSync(target).size;
      fs.appendFileSync(target, Buffer.alloc(max + 1 - size, kind === 'receipt' ? 32 : 0));
    };
    Object.assign(fs, { lstatSync: ((...args: Parameters<typeof fs.lstatSync>) => {
      const value = Reflect.apply(original.lstatSync, fs, args);
      if (typeof args[0] === 'string' && resolve(args[0]) === target && ++stats === 2 && stage === 'after-path-stat') mutate();
      return value;
    }) as typeof fs.lstatSync });
    fs.readFileSync = ((...args: Parameters<typeof fs.readFileSync>) => {
      const selected = typeof args[0] === 'string' && resolve(args[0]) === target;
      if (selected && stage === 'before-data-read') mutate();
      const value = Reflect.apply(original.readFileSync, fs, args) as Buffer | string;
      if (selected) fileApiReturned += typeof value === 'string' ? Buffer.byteLength(value) : value.byteLength;
      return value;
    }) as typeof fs.readFileSync;
    fs.openSync = ((...args: Parameters<typeof fs.openSync>) => {
      const fd = Reflect.apply(original.openSync, fs, args);
      if (typeof args[0] === 'string' && resolve(args[0]) === target && args[1] === 'r') { descriptors.add(fd); opens++; }
      return fd;
    }) as typeof fs.openSync;
    fs.readSync = ((fd: number, buffer: Uint8Array, offset: number, length: number, position: number) => {
      if (descriptors.has(fd)) { if (stage === 'before-data-read') mutate(); maxRequest = Math.max(maxRequest, length); }
      const n = original.readSync(fd, buffer, offset, length, position);
      if (descriptors.has(fd)) returned += n;
      return n;
    }) as typeof fs.readSync;
    fs.closeSync = ((fd: number) => {
      original.closeSync(fd);
      if (descriptors.delete(fd)) closes++;
    }) as typeof fs.closeSync;
    syncBuiltinESMExports();
    let code: string | null = null, succeeded = false;
    try { readPackageVerificationWithImage(root, receipt.verificationId); succeeded = true; }
    catch (error) { code = (error as { code?: string }).code ?? String(error); }
    finally { Object.assign(fs, original); syncBuiltinESMExports(); }
    const observation = { kind, stage, mutated, succeeded, code, returnedBytes: returned, fileApiReturnedBytes: fileApiReturned, max, maxRequest, opens, closes, remainingDescriptors: descriptors.size };
    const p = join(root, `${kind}-${stage}.json`); fs.writeFileSync(p, JSON.stringify(observation, null, 2)); outputs.push(p);
    assert(mutated); assert.equal(succeeded, false); assert.equal(code, 'PACKAGE_FILE_BUDGET');
    assert(returned <= max + 1); assert(maxRequest <= 65536); assert.equal(opens, closes); assert.equal(descriptors.size, 0);
    return observation;
  },
})));
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-package-read-race', process.argv.includes('--baseline') ? 'BASELINE' : 'BOUNDED_PACKAGE_READ_RACES', cases,
  [fixturePath, image, metadata, 'docs/design/R17-PACKAGE-BOUNDED-READ-v1.json', ...Object.keys(deps.metafile!.inputs)], () => outputs);
