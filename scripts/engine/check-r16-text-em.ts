import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/testing/R16-TEXT-EM-METRICS.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const base = resolve('artifacts/engine-functional/r16-text-em-metrics');
mkdirSync(base, { recursive: true });
const frozen = join(base, 'baseline-glyph-cache.ts');
if (!existsSync(frozen)) {
  assert(baseline);
  assert.equal(hashFile(spec.baselineSource.path), spec.baselineSource.sha256);
  copyFileSync(spec.baselineSource.path, frozen);
}
assert.equal(hashFile(frozen), spec.baselineSource.sha256);
if (baseline)
  assert.equal(hashFile(spec.baselineSource.path), spec.baselineSource.sha256);
const out = mkdtempSync(join(base, 'driver-'));
const original = readFileSync(frozen, 'utf8').replaceAll('\r\n', '\n');
const scale =
  '100 / (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent)';
assert.equal(original.split(scale).length, 2);
const reference = join(out, 'em-reference.ts');
writeFileSync(reference, original.replace(scale, '1'));

// Preserve the eleven original cases verbatim. Addressable changes below only
// select the corrected unit oracle, bind this contract and add the em metric case.
const inherited = 'scripts/engine/check-r16-glyph-constructor-cleanup.ts';
const source = readFileSync(inherited, 'utf8').replaceAll('\r\n', '\n');
let driver = source;
const changes: { before: string; after: string }[] = [];
function change(before: string, after: string) {
  assert.equal(driver.split(before).length, 2, before);
  driver = driver.replace(before, after);
  changes.push({ before, after });
}
change(
  "from './evidence.ts'",
  `from ${JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)}`,
);
const settings = {
  source: reference,
  sha256: hashFile(reference),
  candidate: spec.baselineSource.path,
  candidateSha256: hashFile(spec.baselineSource.path),
  product: spec.baselineSource.path,
};
change(
  "const contract = 'docs/testing/R16-GLYPH-CONSTRUCTOR-CLEANUP.json', spec = JSON.parse(readFileSync(contract, 'utf8'));",
  `const contract = ${JSON.stringify(contract)}, spec = ${JSON.stringify(settings)};`,
);
change(
  "const candidate = baseline ? original : readFileSync(product ? spec.product : spec.candidate, 'utf8');",
  "const candidate = readFileSync(spec.product, 'utf8');",
);
change(
  "resolve('artifacts/engine-functional/r16-glyph-constructor-cleanup')",
  "resolve('artifacts/engine-functional/r16-text-em-metrics/probes')",
);
change(
  "import './scripts/engine/r16-glyph-constructor-cleanup-probe.ts';",
  "import './scripts/engine/r16-glyph-constructor-cleanup-probe.ts'; import './scripts/engine/r16-text-em-probe.ts';",
);
change(
  "r.status='COMPLETE'",
  "r.em=await w.webContents.executeJavaScript('window.textEmProbe()');for(const p of r.em.pictures)for(const role of ['candidate','expected']){const path=" +
    JSON.stringify(out.replaceAll('\\', '/')) +
    "+'/em-'+role+'-'+p.dpi+'.png';fs.writeFileSync(path,Buffer.from(p[role].split(',')[1],'base64'));p[role]=path;}r.status='COMPLETE'",
);
change(
  "baseline ? 'glyph-constructor-cleanup-baseline' : product ? 'glyph-constructor-cleanup-product' : 'glyph-constructor-cleanup-experiment'",
  "baseline ? 'text-em-metrics-baseline' : 'text-em-metrics-current'",
);
change(
  "'CONSTRUCTOR_FAILURE_CLEANUP_NOT_RSS'",
  "'FONT_EM_GEOMETRY_AND_ORIGINAL_REGRESSIONS_NOT_RSS'",
);
change(
  "  { id: 'six-constructor-errors-preserve-identity-and-original-code'",
  `  { id: 'pinned-em-font-metrics-and-composed-ink-at-three-dpi', run() {
    assert.equal(run.status, 0); assert.equal(result.status, 'COMPLETE');
    assert.equal(result.em?.rows.length, 81); assert.equal(result.em?.failures, 0,
      JSON.stringify(result.em?.rows.filter((row: { passed: boolean }) => !row.passed)));
    for (const picture of result.em.pictures) artifacts.push(picture.candidate, picture.expected);
    return result.em;
  } },
  { id: 'six-constructor-errors-preserve-identity-and-original-code'`,
);
change(
  "], ['scripts/engine/check-r16-glyph-constructor-cleanup.ts'",
  `], [${JSON.stringify(process.argv[1]!)}, ${JSON.stringify(join(out, 'method.json'))}, ${JSON.stringify(join(out, 'driver.ts'))}, ${JSON.stringify(frozen)}, 'scripts/engine/check-r16-glyph-constructor-cleanup.ts'`,
);
const reverted = [...changes].reverse().reduce((value, entry) => {
  assert.equal(value.split(entry.after).length, 2, entry.after);
  return value.replace(entry.after, entry.before);
}, driver);
assert.equal(reverted, source);
writeFileSync(join(out, 'driver.ts'), driver);
writeFileSync(
  join(out, 'method.json'),
  JSON.stringify(
    {
      identity: spec.identity,
      baseline,
      inherited,
      inheritedSha256: hashFile(inherited),
      frozen,
      frozenSha256: hashFile(frozen),
      reference,
      referenceSha256: hashFile(reference),
      formulaChange: { before: scale, after: '1' },
      changes,
      reversesExactly: true,
      originalCasesAndAssertionsUnchanged: true,
    },
    null,
    2,
  ),
);
const result = spawnSync(
  process.execPath,
  [join(out, 'driver.ts'), ...(baseline ? ['--baseline'] : [])],
  { cwd: process.cwd(), windowsHide: true, encoding: 'utf8', timeout: 150000 },
);
writeFileSync(
  join(out, 'command.json'),
  JSON.stringify(
    {
      args: [join(out, 'driver.ts'), ...(baseline ? ['--baseline'] : [])],
      exitCode: result.status,
      error: result.error?.message,
      stdout: result.stdout,
      stderr: result.stderr,
    },
    null,
    2,
  ),
);
process.stdout.write(result.stdout ?? '');
process.stderr.write(result.stderr ?? '');
process.exitCode = result.status ?? 1;
