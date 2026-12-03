import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { resolveGltfSource } from './model-gltf-source.ts';
import { resolveObjSource } from './model-obj-source.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

type SnapshotInput = {
  sourcePath: string;
  files: { path: string; bytes: number; sha256: string; content: Uint8Array }[];
};
const sha = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
function fail(message: string): never {
  throw new ModelDocumentError('MODEL_INPUT_INVALID', '/sourceRef', message);
}
const base = '.aigame/local/model-inputs';
const resolveSnapshot = (
  path: string,
  files: ReadonlyMap<string, Uint8Array>,
) =>
  path.toLowerCase().endsWith('.obj')
    ? resolveObjSource(path, files, { missingNormals: 'generate-flat' })
    : resolveGltfSource(path, files);

/** Local, unversioned input cache, never an asset or source of a published game.
 * Synchronous methods run in the model worker / existing transactional planner.
 * Physical cache paths never enter logical snapshot hashes or part IDs.
 */
export class ModelInputStore {
  private root: string;
  constructor(projectRoot: string) {
    this.root = realpathSync(projectRoot);
  }
  private path(path: string) {
    assertModelTransactionPaths(this.root, [path]);
    return join(this.root, path);
  }
  private read(path: string, max: number) {
    const target = this.path(path),
      before = lstatSync(target);
    if (!before.isFile() || before.size > max)
      fail('Input file exceeds budget or is not regular.');
    const fd = openSync(target, 'r');
    try {
      this.path(path);
      const opened = fstatSync(fd);
      if (
        opened.dev !== before.dev ||
        opened.ino !== before.ino ||
        opened.size !== before.size
      )
        fail('Input changed while opening.');
      const bytes = Buffer.alloc(opened.size);
      for (let offset = 0; offset < bytes.length;) {
        const count = readSync(
          fd,
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!count) fail('Input truncated during read.');
        offset += count;
      }
      const after = fstatSync(fd);
      if (
        after.size !== opened.size ||
        after.mtimeMs !== opened.mtimeMs ||
        after.ctimeMs !== opened.ctimeMs ||
        readSync(fd, Buffer.alloc(1), 0, 1, bytes.length)
      )
        fail('Input changed during read.');
      return bytes;
    } finally {
      closeSync(fd);
    }
  }
  put(input: SnapshotInput) {
    if (
      !input ||
      !Array.isArray(input.files) ||
      !input.files.length ||
      input.files.length > 256
    )
      fail('Invalid input snapshot.');
    const files = new Map<string, Uint8Array>();
    let total = 0;
    for (const file of input.files) {
      if (
        !file ||
        typeof file.path !== 'string' ||
        !(file.content instanceof Uint8Array) ||
        file.bytes !== file.content.byteLength ||
        files.has(file.path)
      )
        fail('Invalid input file.');
      total += file.bytes;
      if (total > 128 * 1024 * 1024) fail('Input snapshot exceeds 128 MiB.');
      if (sha(file.content) !== file.sha256)
        fail('Input payload hash mismatch.');
      files.set(file.path, file.content);
    }
    const source = resolveSnapshot(input.sourcePath, files);
    if (source.snapshot.length !== files.size)
      fail('Snapshot contains unreferenced files.');
    const sourceRef = `model-input:${source.snapshotHash}`;
    const destination = `${base}/${source.snapshotHash}`;
    if (existsSync(this.path(destination))) {
      this.get(sourceRef);
      return { sourceRef, snapshotHash: source.snapshotHash };
    }
    const cache = this.path(base);
    mkdirSync(cache, { recursive: true });
    if (readdirSync(cache).length >= 16)
      fail('Local model input cache is full (16 snapshots).');
    const temporary = mkdtempSync(join(cache, '.pending-'));
    const temporaryRelative = relative(this.root, temporary).replaceAll(
      '\\',
      '/',
    );
    try {
      for (const [path, content] of files) {
        const target = this.path(`${temporaryRelative}/payload/${path}`);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, { flag: 'wx' });
      }
      const manifest = JSON.stringify({
        schemaVersion: '1.0.0',
        sourceRef,
        sourcePath: input.sourcePath,
        snapshotHash: source.snapshotHash,
        sourceHash: source.sourceHash,
        files: source.snapshot,
      });
      if (Buffer.byteLength(manifest) > 2 * 1024 * 1024)
        fail('Input manifest exceeds 2 MiB.');
      writeFileSync(this.path(`${temporaryRelative}/snapshot.json`), manifest, {
        flag: 'wx',
      });
      renameSync(this.path(temporaryRelative), this.path(destination));
      return { sourceRef, snapshotHash: source.snapshotHash };
    } finally {
      // Only this invocation's generated pending directory is eligible for cleanup.
      if (existsSync(temporary))
        rmSync(this.path(temporaryRelative), { recursive: true });
    }
  }
  get(sourceRef: string) {
    if (
      typeof sourceRef !== 'string' ||
      !/^model-input:[a-f0-9]{64}$/u.test(sourceRef)
    )
      fail('Invalid input reference.');
    const digest = sourceRef.slice('model-input:'.length),
      directory = `${base}/${digest}`;
    const manifestBytes = this.read(
      `${directory}/snapshot.json`,
      2 * 1024 * 1024,
    );
    const record = JSON.parse(manifestBytes.toString('utf8'));
    if (
      !record ||
      record.schemaVersion !== '1.0.0' ||
      record.sourceRef !== sourceRef ||
      record.snapshotHash !== digest ||
      typeof record.sourcePath !== 'string' ||
      !Array.isArray(record.files) ||
      !record.files.length ||
      record.files.length > 256
    )
      fail('Invalid input manifest.');
    const files = new Map<string, Uint8Array>();
    let total = 0;
    for (const file of record.files) {
      if (
        !file ||
        typeof file.path !== 'string' ||
        !Number.isSafeInteger(file.bytes) ||
        file.bytes < 0 ||
        files.has(file.path)
      )
        fail('Invalid cached dependency.');
      total += file.bytes;
      if (total > 128 * 1024 * 1024) fail('Cached snapshot exceeds budget.');
      const bytes = this.read(`${directory}/payload/${file.path}`, file.bytes);
      if (bytes.length !== file.bytes || sha(bytes) !== file.sha256)
        fail('Cached dependency integrity mismatch.');
      files.set(file.path, bytes);
    }
    const source = resolveSnapshot(record.sourcePath, files);
    if (
      source.snapshotHash !== digest ||
      source.sourceHash !== record.sourceHash ||
      source.snapshot.length !== files.size ||
      !manifestBytes.equals(
        this.read(`${directory}/snapshot.json`, 2 * 1024 * 1024),
      )
    )
      fail('Cached snapshot integrity mismatch.');
    return {
      sourceRef,
      sourcePath: record.sourcePath as string,
      files,
      snapshotHash: source.snapshotHash,
      sourceHash: source.sourceHash,
    };
  }
}
