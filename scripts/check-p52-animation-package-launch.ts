import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { verifyGamePackage } from '../studio/workspace/game-package-verification.ts';
const source = resolve(process.argv[2]);
const result = JSON.parse(readFileSync(source, 'utf8'));
assert(result.passed && result.report.zipSha256);
const receipt = await verifyGamePackage({projectRoot: result.root,
  runtimeExecutablePath: result.runtimeExecutablePath ?? resolve('target/debug/ai-game-player.exe'),
  profile: 'development', expectedZipSha256: result.report.zipSha256});
writeFileSync(join(dirname(source), 'launch-result.json'), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify(receipt, null, 2));
