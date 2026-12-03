import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { modelPng } from '../fixtures/model-png.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { McpChangeReview } from '../../studio/server/mcp-change-review.ts';
import { inspectBinaryReview } from '../../studio/workspace/binary-review-inspection.ts';

const parent = resolve(
  'artifacts/engine-functional/r17-binary-review-controls',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const bindingPath =
  'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json';
const binding = readJson(bindingPath),
  exe = binding.executable;
assert.equal(hashFile(exe), binding.executableSha256);
const fixturePath =
  'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const png = modelPng(16, 255, 16),
  signal = new AbortController().signal;
const artifacts = [];
// Deliberately synthetic process fault injector, never evidence of real asset decoding.
const shimSource = join(out, 'inspector-fault.rs'),
  shim = join(out, 'inspector-fault.exe');
writeFileSync(
  shimSource,
  String.raw`
use std::{fs,io::{Read,Write},thread,time::Duration};
fn main() {
 let dir=std::env::current_exe().unwrap().parent().unwrap().to_path_buf();
 fs::write(dir.join("pid"),std::process::id().to_string()).unwrap();
 assert!(std::env::var("REVIEW_FIXTURE_SECRET").is_err());
 let mut bytes=Vec::new();std::io::stdin().read_to_end(&mut bytes).unwrap();
 let mode=fs::read_to_string(dir.join("mode")).unwrap();
 fs::write(dir.join("started"),b"ready").unwrap();
 if mode=="overflow" { std::io::stderr().write_all(&vec![b'x';17000]).unwrap(); }
 if mode=="hang" || mode=="overflow" { loop { thread::sleep(Duration::from_millis(20)); } }
 if mode=="wait" { while !dir.join("release").exists() { thread::sleep(Duration::from_millis(10)); } }
 if mode=="fail" { std::process::exit(7); }
 let report=fs::read_to_string(dir.join("report")).unwrap();println!("{}",report);
}
`,
);
const compiled = spawnSync(
  'rustc',
  [shimSource, '--crate-name', 'review_fault', '-o', shim],
  { windowsHide: true, encoding: 'utf8' },
);
assert.equal(compiled.status, 0, compiled.stderr);
artifacts.push(shimSource, shim);
const imageReport = JSON.stringify({
  kind: 'model-image',
  mimeType: 'image/png',
  width: 16,
  height: 16,
  decodedBytes: 1024,
  hasTransparency: false,
});
function fault(id, mode, report = imageReport) {
  const dir = join(out, id);
  mkdirSync(dir);
  const path = join(dir, 'inspector.exe');
  cpSync(shim, path);
  writeFileSync(join(dir, 'mode'), mode);
  writeFileSync(join(dir, 'report'), report);
  artifacts.push(path, join(dir, 'mode'), join(dir, 'report'));
  return { dir, path };
}
async function started(f) {
  const until = performance.now() + 5000;
  while (!existsSync(join(f.dir, 'started'))) {
    assert(performance.now() < until, 'fixture process did not start');
    await delay(10);
  }
}
function closed(f) {
  const pid = Number(readFileSync(join(f.dir, 'pid'), 'utf8'));
  assert.throws(
    () => process.kill(pid, 0),
    (e) => e.code === 'ESRCH',
  );
}
function fakeChanges() {
  const dto = {
    id: 'change:owned-lifecycle-fixture',
    proposalHash: '1'.repeat(64),
    baseFingerprint: '2'.repeat(64),
    status: 'awaitingApproval',
    files: [
      {
        path: 'asset.png',
        beforeHash: null,
        afterHash: sha(png),
        beforeText: null,
        afterText: null,
      },
    ],
  };
  let reads = 0;
  return {
    dto,
    get reads() {
      return reads;
    },
    read() {
      return structuredClone(dto);
    },
    readCompleteReviewBytes() {
      reads++;
      return { fileHash: sha(png), bytes: png };
    },
  };
}
const cases = [
  {
    id: 'native-invalid-format-size-and-mime-rejected',
    async run() {
      const checks = [];
      for (const [path, bytes, code] of [
        ['bad.png', Buffer.from('not a PNG'), 'CHANGESET_REVIEW_DECODE_FAILED'],
        [
          'bad.wav',
          Buffer.from('RIFF broken\0'),
          'CHANGESET_REVIEW_DECODE_FAILED',
        ],
        [
          'bad.glb',
          Buffer.from('glTF broken\0'),
          'CHANGESET_REVIEW_DECODE_FAILED',
        ],
        ['wrong.jpg', png, 'MODEL_IMAGE_MIME_MISMATCH'],
        ['unknown.bin', Buffer.alloc(10), 'CHANGESET_REVIEW_BINARY'],
        ['empty.wav', Buffer.alloc(0), 'CHANGESET_REVIEW_BINARY_SIZE'],
        [
          'large.wav',
          Buffer.alloc(25 * 1024 * 1024 + 1),
          'CHANGESET_REVIEW_BINARY_SIZE',
        ],
      ]) {
        await assert.rejects(
          inspectBinaryReview(path, bytes, exe, signal),
          (e) => e.code === code,
        );
        checks.push({ path, code });
      }
      await assert.rejects(
        inspectBinaryReview('valid.png', png, join(out, 'absent.exe'), signal),
        (e) => e.code === 'CHANGESET_REVIEW_DECODE_FAILED',
      );
      return { checks, missingExecutableRejected: true };
    },
  },
  {
    id: 'mcp-inline-fake-image-needs-review-and-rejects',
    async run() {
      const root = join(out, 'inline');
      cpSync(seed.root, root, { recursive: true });
      const before = workspaceFingerprint(root);
      const transcript = join(out, 'inline.jsonl');
      writeFileSync(transcript, '');
      artifacts.push(transcript);
      const client = envelopeClient(root, transcript);
      const call = async (name, args, code) => {
        const r = await client.call(name, args);
        assert(r.bytes <= 262144);
        const v = r.result.structuredContent;
        assert.equal(
          Boolean(r.result.isError),
          Boolean(code),
          JSON.stringify(v),
        );
        if (code) assert.equal(v.code, code);
        return v;
      };
      try {
        const p = await call('change.propose', {
          summary: 'Neutral malformed media control',
          operations: [
            {
              command: 'project.file.create',
              input: {
                path: 'assets/fake.png',
                content: 'small inline text, not PNG',
              },
            },
          ],
        });
        await call(
          'change.apply',
          { id: p.id, proposalHash: p.proposalHash },
          'CHANGESET_REVIEW_REQUIRED',
        );
        await call(
          'change.read',
          { id: p.id },
          'CHANGESET_REVIEW_DECODE_FAILED',
        );
        await call(
          'change.review_open',
          { id: p.id, proposalHash: p.proposalHash, inspectorExecutable: exe },
          'CHANGESET_ARGUMENT_INVALID',
        );
        assert.equal(workspaceFingerprint(root), before);
        return { smallInlineMediaCannotBypass: true, sourceUnchanged: true };
      } finally {
        await client.close();
      }
    },
  },
  {
    id: 'mcp-hash-cache-tamper-and-stale-review',
    async run() {
      const root = join(out, 'tamper');
      cpSync(seed.root, root, { recursive: true });
      const before = workspaceFingerprint(root);
      const transcript = join(out, 'tamper.jsonl');
      writeFileSync(transcript, '');
      artifacts.push(transcript);
      const client = envelopeClient(root, transcript);
      const call = async (name, args, code) => {
        const r = await client.call(name, args);
        const v = r.result.structuredContent;
        assert.equal(
          Boolean(r.result.isError),
          Boolean(code),
          JSON.stringify(v),
        );
        if (code) assert.equal(v.code, code);
        return v;
      };
      try {
        // UTF8 with NUL retains exact binary bytes and exercises the common trusted byte port.
        const content = '\0'.repeat(300000),
          p = await call('change.propose', {
            summary: 'Binary cache integrity fixture',
            operations: [
              {
                command: 'project.file.create',
                input: { path: 'notes/raw.bin', content },
              },
            ],
          });
        const args = {
          id: p.id,
          proposalHash: p.proposalHash,
          path: 'notes/raw.bin',
          side: 'after',
        };
        await call('change.read_file', args, 'CHANGESET_REVIEW_BINARY');
        const cache = join(
          root,
          '.aigame/local/changes/review-content',
          sha(content),
        );
        writeFileSync(cache, 'tampered');
        await call(
          'change.review_open',
          { id: p.id, proposalHash: p.proposalHash },
          'CHANGESET_REVIEW_HASH_MISMATCH',
        );
        await call(
          'change.review_open',
          { id: p.id, proposalHash: '0'.repeat(64) },
          'CHANGESET_REVIEW_STALE',
        );
        await call(
          'change.apply',
          { id: p.id, proposalHash: p.proposalHash },
          'CHANGESET_REVIEW_REQUIRED',
        );
        assert.equal(workspaceFingerprint(root), before);
        return {
          wrongBytesRejected: true,
          staleRejected: true,
          sourceUnchanged: true,
        };
      } finally {
        await client.close();
      }
    },
  },
  {
    id: 'opening-concurrency-cancel-close-and-capacity-reuse',
    async run() {
      const f = fault('cancel', 'hang'),
        changes = fakeChanges(),
        lifetime = new AbortController(),
        request = new AbortController();
      const review = new McpChangeReview(changes, lifetime.signal, f.path),
        args = { id: changes.dto.id, proposalHash: changes.dto.proposalHash };
      process.env.REVIEW_FIXTURE_SECRET = 'must-not-reach-child';
      try {
        const opening = review.open(args, request.signal);
        const rejected = assert.rejects(
          opening,
          (e) => e.code === 'CHANGESET_REVIEW_DECODE_FAILED',
        );
        await started(f);
        await assert.rejects(
          review.open(args),
          (e) => e.code === 'CHANGESET_REVIEW_BUSY',
        );
        assert.equal(changes.reads, 1);
        request.abort();
        await rejected;
        closed(f);
        writeFileSync(join(f.dir, 'mode'), 'report');
        const m = await review.open(args);
        assert.equal(m.approvalGranted, false);
        assert.equal(changes.reads, 2);
        review.cancel({ session: m.delivery.session });
        assert.throws(
          () =>
            review.complete({
              ...args,
              session: m.delivery.session,
              snapshotHash: m.delivery.snapshotHash,
            }),
          (e) => e.code === 'REVIEW_DELIVERY_UNKNOWN',
        );
        return {
          singleChild: true,
          noSecondRead: true,
          cancelAwaitedClose: true,
          reopened: true,
          canceledSessionHasNoReceipt: true,
        };
      } finally {
        delete process.env.REVIEW_FIXTURE_SECRET;
        lifetime.abort();
      }
    },
  },
  {
    id: 'proposal-change-during-decoding-rejected',
    async run() {
      const f = fault('stale-await', 'wait'),
        changes = fakeChanges(),
        lifetime = new AbortController();
      const review = new McpChangeReview(changes, lifetime.signal, f.path),
        args = { id: changes.dto.id, proposalHash: changes.dto.proposalHash };
      try {
        const opening = review.open(args);
        const rejected = assert.rejects(
          opening,
          (e) => e.code === 'CHANGESET_REVIEW_STALE',
        );
        await started(f);
        changes.dto.proposalHash = '3'.repeat(64);
        writeFileSync(join(f.dir, 'release'), 'release');
        await rejected;
        closed(f);
        return { identityRecheckedAfterAsyncDecode: true, noReceipt: true };
      } finally {
        lifetime.abort();
      }
    },
  },
  {
    id: 'native-output-overflow-exit-and-report-validation',
    async run() {
      const reports = [
        [
          'overflow',
          'overflow',
          imageReport,
          'CHANGESET_REVIEW_DECODE_FAILED',
          'valid.png',
        ],
        [
          'exit',
          'fail',
          imageReport,
          'CHANGESET_REVIEW_DECODE_FAILED',
          'valid.png',
        ],
        [
          'invalid-image',
          'report',
          '{}',
          'MODEL_IMAGE_INSPECTION_INVALID',
          'valid.png',
        ],
        [
          'invalid-audio',
          'report',
          '{}',
          'ASSET_AUDIO_INSPECTION_INVALID',
          'valid.wav',
        ],
        [
          'invalid-glb',
          'report',
          JSON.stringify({
            kind: 'static-glb',
            parts: 1,
            triangles: 12,
            images: 0,
            gpuRendered: true,
          }),
          'CHANGESET_REVIEW_INSPECTION_INVALID',
          'valid.glb',
        ],
      ];
      for (const [id, mode, report, code, path] of reports) {
        const f = fault(id, mode, report);
        await assert.rejects(
          inspectBinaryReview(path, png, f.path, signal),
          (e) => e.code === code,
        );
        closed(f);
      }
      return { rejected: reports.length, allChildrenClosed: true };
    },
  },
  {
    id: 'native-timeout-closes-process',
    async run() {
      const f = fault('timeout', 'hang'),
        start = performance.now();
      await assert.rejects(
        inspectBinaryReview('valid.png', png, f.path, signal),
        (e) => e.code === 'CHANGESET_REVIEW_DECODE_FAILED',
      );
      closed(f);
      const elapsedMs = performance.now() - start;
      assert(elapsedMs >= 19500 && elapsedMs < 30000);
      return {
        elapsedMs,
        processClosed: true,
        performanceQualification: false,
      };
    },
  },
];
const deps = await build({
  entryPoints: [
    process.argv[1],
    'studio/server/engine-mcp-server.ts',
    'studio/workspace/compute-service-host.ts',
  ],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-binary-review-controls',
  'SCOPED_NATIVE_FAULT_AND_ACTUAL_MCP_INTEGRITY_CONTROLS',
  cases,
  [
    process.argv[1],
    process.execPath,
    bindingPath,
    exe,
    fixturePath,
    'docs/design/R17-BINARY-REVIEW-CONTRACT-v2.json',
    ...Object.keys(deps.metafile.inputs),
  ],
  () => artifacts,
);
