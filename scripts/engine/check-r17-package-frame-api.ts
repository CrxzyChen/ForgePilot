import assert from 'node:assert/strict';
import fs, { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { observePackageReads } from './package-read-observation.mjs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { readPackageVerification, packageVerificationImage, readPackageVerificationWithImage } from '../../studio/workspace/game-package-verification.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = 'artifacts/engine-functional/R17/P88-02-mcp-package-media/run-GvAdcR/result.json';
const fixture = readJson<{ hashes: Record<string, string> }>(fixturePath);
const frameSource = Object.keys(fixture.hashes).find(p => p.includes('project-0') && p.endsWith('native-window.png'))!;
const receiptSource = Object.keys(fixture.hashes).find(p => p.includes('project-0') && /package-verifications[\\/][a-f0-9]{64}\.json$/.test(p))!;
for (const p of [frameSource, receiptSource]) assert.equal(hashFile(p), fixture.hashes[p]);
const receipt = readJson<ReturnType<typeof readPackageVerification>>(receiptSource);
const base = resolve('artifacts/engine-functional/r17-package-frame-api'); mkdirSync(base, { recursive: true }); const root = mkdtempSync(join(base, 'run-'));
const framePath = join(root, receipt.frame.path), receiptPath = join(root, '.aigame/local/package-verifications', receipt.verificationId.slice(21) + '.json');
mkdirSync(join(root, '.aigame/local/package-verifications/run-abcdef'), { recursive: true });
const reset = () => { cpSync(frameSource, framePath); cpSync(receiptSource, receiptPath); };
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const original = fs.readFileSync; let reads: { path: string; bytes: number }[] = [];
const stopObserving = observePackageReads([framePath, receiptPath], (row: { path: string; bytes: number }) => reads.push(row));
const once = () => { assert.equal(reads.filter(r => r.path === framePath).length, 1); assert.equal(reads.filter(r => r.path === receiptPath).length, 1); };
const cases = [
  { id: 'receipt-api-preserves-shape-and-single-read', run() { reset(); reads = []; assert.deepEqual(readPackageVerification(root, receipt.verificationId), receipt); once(); return { frameReads: 1, receiptReads: 1 }; } },
  { id: 'image-api-preserves-bytes-and-single-read', run() { reset(); reads = []; const image = packageVerificationImage(root, receipt.verificationId); once(); assert.equal(image.type, 'image'); assert.equal(image.mimeType, 'image/png'); assert.equal(sha(Buffer.from(image.data, 'base64')), receipt.frame.sha256); return { frameReads: 1, receiptReads: 1, exactHash: true }; } },
  { id: 'paired-api-snapshot-and-later-request-revalidation', run() {
    reset(); reads = []; const pair = readPackageVerificationWithImage(root, receipt.verificationId); once();
    assert.deepEqual(pair.receipt, receipt); assert.deepEqual(Object.keys(pair).sort(), ['image', 'receipt']);
    const changed = original(framePath); changed[40] = changed[40]! ^ 1; writeFileSync(framePath, changed);
    assert.equal(sha(Buffer.from(pair.image.data, 'base64')), pair.receipt.frame.sha256);
    for (const read of [readPackageVerification, packageVerificationImage, readPackageVerificationWithImage]) { reads = []; assert.throws(() => read(root, receipt.verificationId), { code: 'PACKAGE_VERIFICATION_TAMPERED' }); once(); }
    return { stableOwnedSnapshot: true, laterReadersRevalidate: 3 };
  } },
  { id: 'receipt-identity-and-path-rejected-before-image-read', run() {
    reset(); writeFileSync(receiptPath, JSON.stringify({ ...receipt, verifiedFiles: 999 })); reads = [];
    assert.throws(() => readPackageVerificationWithImage(root, receipt.verificationId), { code: 'PACKAGE_VERIFICATION_TAMPERED' }); assert(!reads.some(r => r.path === framePath));
    const { verificationId: _id, ...body } = receipt; body.frame = { ...body.frame, path: '../native-window.png' };
    const hash = sha(JSON.stringify(body)), id = `package-verification:${hash}`;
    writeFileSync(join(root, '.aigame/local/package-verifications', hash + '.json'), JSON.stringify({ ...body, verificationId: id })); reads = [];
    assert.throws(() => readPackageVerificationWithImage(root, id), { code: 'PACKAGE_VERIFICATION_TAMPERED' }); assert(!reads.some(r => r.path === framePath));
    assert.throws(() => readPackageVerificationWithImage(root, 'arbitrary-path'), { code: 'PACKAGE_VERIFICATION_ID_INVALID' });
    return { invalidIdentity: true, hashMismatch: true, invalidFramePath: true, noFrameRead: true };
  } },
  { id: 'existing-file-budgets-before-read', run() {
    reset(); fs.appendFileSync(framePath, Buffer.from([0]));
    for (const read of [readPackageVerification, packageVerificationImage, readPackageVerificationWithImage]) { reads = []; assert.throws(() => read(root, receipt.verificationId), { code: 'PACKAGE_FILE_BUDGET' }); assert(!reads.some(r => r.path === framePath)); }
    writeFileSync(receiptPath, ' '.repeat(1048577)); reads = [];
    assert.throws(() => readPackageVerificationWithImage(root, receipt.verificationId), { code: 'PACKAGE_FILE_BUDGET' }); assert.equal(reads.length, 0);
    return { oversizedFrameReaders: 3, oversizedReceiptRejected: true, imageBudgetBytes: 33554432, receiptBudgetBytes: 1048576 };
  } },
];
try {
  const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-package-frame-api', 'SINGLE_READ_API_INTEGRITY_AND_BUDGETS', cases, [fixturePath, frameSource, receiptSource, 'docs/design/R17-PACKAGE-FRAME-READ-v1.json', ...Object.keys(deps.metafile!.inputs)]);
} finally { stopObserving(); }
