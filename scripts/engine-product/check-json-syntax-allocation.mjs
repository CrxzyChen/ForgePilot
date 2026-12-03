import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validJsonBytes } from '../../studio/workspace/json-byte-syntax.ts';
import { WorkspaceJsonDiagnostics } from '../../studio/workspace/workspace-json-diagnostics.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/json-syntax-'));
const baseline = resolve(
  'artifacts/engine-product/N08/json-syntax-before/workspace-json-diagnostics.ts',
);
assert.equal(
  hashFile(baseline),
  '4b9e8ccb789236313f97ac3366337778162687a2e63b1a214412a0e5152548b8',
);
const baselineModule = join(out, 'baseline.ts');
writeFileSync(
  baselineModule,
  readFileSync(baseline, 'utf8').replace(
    "'../contracts/project.ts'",
    JSON.stringify(pathToFileURL(resolve('studio/contracts/project.ts')).href),
  ),
);
const Before = (await import(pathToFileURL(baselineModule).href))
  .WorkspaceJsonDiagnostics;
const artifacts = [baselineModule];
const inputFiles = [
  process.argv[1],
  process.execPath,
  baseline,
  'studio/workspace/json-byte-syntax.ts',
  'studio/workspace/workspace-json-diagnostics.ts',
  'docs/development/contracts/N08-JSON-SYNTAX-ALLOCATION.md',
];
const save = (name, value) => {
  const p = join(out, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2));
  artifacts.push(p);
  return p;
};
const probe = join(out, 'allocation.mjs');
writeFileSync(
  probe,
  `import {Session} from 'node:inspector';import {writeFileSync} from 'node:fs';import {validJsonBytes} from ${JSON.stringify(pathToFileURL(resolve('studio/workspace/json-byte-syntax.ts')).href)};
const [mode,output]=process.argv.slice(2),bytes=Buffer.from(JSON.stringify({rows:Array.from({length:16384},(_,i)=>({id:i,text:'中文 neutral row '.repeat(8),value:i/3,visible:true,children:[null,false,i]}))}));
const session=new Session();session.connect();const call=(method,params={})=>new Promise((yes,no)=>session.post(method,params,(error,result)=>error?no(error):yes(result)));
const sampling={samplingInterval:16384,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
await call('HeapProfiler.startSampling',sampling);const start=performance.now();let accepted=0;
for(let i=0;i<12;i++){if(mode==='baseline'){try{JSON.parse(bytes.toString('utf8'));accepted++;}catch{}}else if(validJsonBytes(bytes))accepted++;}
const elapsedMs=performance.now()-start,reply=await call('HeapProfiler.stopSampling');session.disconnect();let estimatedBytes=0;
function walk(node){estimatedBytes+=node.selfSize;for(const child of node.children)walk(child);}walk(reply.profile.head);
writeFileSync(output,JSON.stringify({mode,bytes:bytes.length,iterations:12,accepted,elapsedMs,estimatedBytes,reply,sampling,versions:process.versions,forcedGc:false,qualification:'NOT_RUN'}));
`,
);
inputFiles.push(probe);
await runEngineGate(
  'N08',
  'engine-product-development/1',
  'json-syntax-allocation',
  'SCOPED_SYNTAX_REGRESSION_NOT_MEMORY_QUALIFICATION',
  [
    {
      id: 'strict-json-grammar-utf8-and-deterministic-mutation-differential',
      run() {
        let checked = 0,
          accepted = 0,
          seed = 1701;
        const random = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed;
        };
        function compare(value) {
          const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
          let expected = true;
          try {
            JSON.parse(bytes.toString('utf8'));
          } catch {
            expected = false;
          }
          const actual = validJsonBytes(bytes);
          if (actual !== expected)
            save('mismatch', {
              hex: bytes.toString('hex'),
              text: bytes.toString('utf8'),
              expected,
              actual,
            });
          assert.equal(
            actual,
            expected,
            'JSON syntax differs at case ' + checked,
          );
          checked++;
          if (actual) accepted++;
        }
        const cases = [
          '',
          ' ',
          'null',
          'true',
          'false',
          '0',
          '-0',
          '1e9999',
          '1e-9999',
          '1.23E+2',
          '[1,true,null,{},[]]',
          '{"a":1,"a":2,"__proto__":{}}',
          '"\\uD800"',
          '"\\uDC00"',
          '"中文😀\u2028"',
          '"\\b\\f\\n\\r\\t\\/\\\\\\\""',
          '\t\r\n {"x":[0]} \r\n',
          '""',
          '[]',
          '{}',
          '+1',
          '01',
          '-01',
          '.1',
          '1.',
          '1e',
          '1e+',
          'NaN',
          'Infinity',
          'undefined',
          '[,]',
          '[1,]',
          '{"a":1,}',
          '{a:1}',
          '{"a" 1}',
          '[1 2]',
          'true false',
          '{}[]',
          '[}',
          '{]',
          '"\\x00"',
          '"\\u000x"',
          '\uFEFF{}',
        ];
        for (const value of cases) {
          compare(value);
          const bytes = Buffer.from(value);
          for (let i = 0; i < bytes.length; i++) compare(bytes.subarray(0, i));
        }
        // All two-byte combinations exercise malformed UTF-8 and replacement
        // adjacency to ASCII syntax. Both quoted and unquoted placements matter.
        for (let a = 0; a < 256; a++)
          for (let b = 0; b < 256; b++) {
            compare(Buffer.from([34, a, b, 34]));
            compare(Buffer.from([a, b]));
          }
        const values = [
          null,
          true,
          false,
          0,
          -0,
          1e200,
          '中文😀\\\"',
          '\ud800',
          '\udc00',
          '\u0000',
        ];
        function tree(depth) {
          const n = random();
          if (!depth || n % 3 === 0) return values[n % values.length];
          return n % 2
            ? { a: tree(depth - 1), b: tree(depth - 1) }
            : [tree(depth - 1), tree(depth - 1)];
        }
        for (let i = 0; i < 2000; i++) {
          const bytes = Buffer.from(JSON.stringify(tree(6)));
          compare(bytes);
          for (let j = 0; j < 12; j++) {
            const mutation = Buffer.from(bytes);
            mutation[random() % mutation.length] = random() % 256;
            compare(mutation);
          }
        }
        for (let i = 0; i < 10000; i++) {
          const bytes = Buffer.alloc(random() % 96);
          for (let j = 0; j < bytes.length; j++) bytes[j] = random() % 256;
          compare(bytes);
          compare(Buffer.concat([Buffer.from('"'), bytes, Buffer.from('"')]));
        }
        for (const depth of [128, 4096, 20000]) {
          compare('['.repeat(depth) + '0' + ']'.repeat(depth));
          compare('{"a":'.repeat(depth) + '0' + '}'.repeat(depth));
          compare('['.repeat(depth) + '0' + ']'.repeat(depth - 1));
        }
        for (const size of [65535, 65536, 65537, 4 * 1024 * 1024]) {
          compare('"' + 'x'.repeat(size) + '"');
          compare('"' + 'x'.repeat(size) + '\\');
        }
        assert(accepted > 10000 && checked > 170000);
        return {
          checked,
          accepted,
          rejected: checked - accepted,
          seed: 1701,
          deepestNesting: 20000,
        };
      },
    },
    {
      id: 'actual-cache-differential-cold-warm-tamper-race-budget-and-dispose',
      run() {
        function exercise(Cache, name) {
          const directory = join(out, name);
          fs.mkdirSync(directory);
          const paths = ['a.json', 'b.json', 'c.json'].map((p) =>
            join(directory, p),
          );
          const cache = new Cache({ maxEntries: 2, maxKeyCodeUnits: 4096 }),
            results = [];
          const capture = (run) => {
            try {
              results.push({ value: run() });
            } catch (e) {
              results.push({ error: e.code ?? e.name });
            }
          };
          for (const p of paths) {
            writeFileSync(p, '{"x":1}');
            capture(() => cache.read(p));
          }
          capture(() => cache.read(paths[0]));
          capture(() => cache.read(paths[0]));
          const stat = fs.statSync(paths[0]);
          writeFileSync(paths[0], '!"x":1}');
          fs.utimesSync(paths[0], stat.atime, stat.mtime);
          capture(() => cache.read(paths[0]));
          writeFileSync(paths[0], Buffer.from([34, 0xff, 34]));
          capture(() => cache.read(paths[0]));
          const original = fs.readFileSync;
          fs.readFileSync = new Proxy(original, {
            apply(fn, self, args) {
              if (args[0] === paths[0])
                writeFileSync(paths[0], '{"race":true}');
              return Reflect.apply(fn, self, args);
            },
          });
          syncBuiltinESMExports();
          try {
            writeFileSync(paths[0], '!');
            capture(() => cache.read(paths[0]));
          } finally {
            fs.readFileSync = original;
            syncBuiltinESMExports();
          }
          capture(() => cache.read(paths[0]));
          fs.unlinkSync(paths[0]);
          capture(() => cache.read(paths[0]));
          writeFileSync(paths[0], 'null');
          capture(() => cache.read(paths[0]));
          cache.retain(new Set([paths[0]]));
          results.push({
            entries: cache.work.entries,
            fullReads: cache.work.fullReads,
            hits: cache.work.hits,
            hashBytes: cache.work.hashBytes,
          });
          const tiny = new Cache({ maxKeyCodeUnits: 1 });
          capture(() => tiny.read(paths[0]));
          assert.equal(tiny.work.entries, 0);
          tiny.dispose();
          cache.dispose();
          cache.dispose();
          capture(() => cache.read(paths[0]));
          assert.equal(cache.work.entries, 0);
          assert.equal(cache.work.scratchBytes, 0);
          return results;
        }
        const before = exercise(Before, 'before'),
          after = exercise(WorkspaceJsonDiagnostics, 'after');
        assert.deepEqual(after, before);
        return { receipt: save('cache-differential', { before, after }) };
      },
    },
    {
      id: 'fixed-input-allocation-decreases-with-identical-syntax-status',
      run() {
        const results = {};
        for (const mode of ['baseline', 'candidate']) {
          const p = join(out, mode + '-allocation.json');
          const child = spawnSync(process.execPath, [probe, mode, p], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 60000,
          });
          save(mode + '-process', {
            exit: child.status,
            stdout: child.stdout,
            stderr: child.stderr,
            error: child.error?.message,
          });
          assert.equal(child.status, 0, child.stderr);
          artifacts.push(p);
          results[mode] = JSON.parse(readFileSync(p, 'utf8'));
        }
        assert.equal(results.baseline.accepted, 12);
        assert.equal(results.candidate.accepted, 12);
        assert.equal(results.baseline.bytes, results.candidate.bytes);
        assert(
          results.candidate.estimatedBytes <
            results.baseline.estimatedBytes * 0.25,
        );
        return {
          bytes: results.baseline.bytes,
          iterations: 12,
          baselineEstimatedBytes: results.baseline.estimatedBytes,
          candidateEstimatedBytes: results.candidate.estimatedBytes,
          ratio:
            results.candidate.estimatedBytes / results.baseline.estimatedBytes,
          baselineMs: results.baseline.elapsedMs,
          candidateMs: results.candidate.elapsedMs,
          qualification: 'NOT_RUN',
        };
      },
    },
  ],
  inputFiles,
  () => artifacts,
);
console.log(JSON.stringify({ out }));
