import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { retainedRustAssertions } from './rust-preservation.ts';

const contract = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const preservation = retainedRustAssertions();
const proof = preservation.proof.filter(p => p.originId === contract.originalAssertionId);
assert.equal(proof.length, 1);
assert.equal(proof[0].beforeHash, proof[0].afterHash);
writeFileSync(contract.referenceOutput, JSON.stringify({
  status: 'PASS_ORIGINAL_SKIN_TIMESTAMP_SOURCE_PRESERVATION_ONLY', proof,
  originalTestIdentities: preservation.originalTests,
  retainedMacroAssertions: preservation.retainedMacroAssertions,
  scope: 'Lexical preservation only; no native or performance outcome inferred.'
}, null, 2) + '\n', { flag: 'wx' });
