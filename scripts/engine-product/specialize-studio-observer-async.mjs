import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { asynchronousObservationSource } from './studio-observer-async-io.mjs';
import { hashFile } from '../engine/evidence.ts';

const input = resolve(process.argv[2]), output = resolve(process.argv[3]);
assert.notEqual(input, output);
const helper = resolve('scripts/engine-product/studio-observer-async-writer.mjs');
const result = asynchronousObservationSource(readFileSync(input, 'utf8'), pathToFileURL(helper).href);
writeFileSync(output, JSON.stringify({ ...result, original: input, originalSha256: hashFile(input), helper, helperSha256: hashFile(helper), controlledDelay: false }), { flag: 'wx' });
