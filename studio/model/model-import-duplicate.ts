import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';

const hash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const baseOf = (id: string) => `models/imports/${hash(id)}`;
function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_DUPLICATE_INVALID',
    '/duplicate',
    message,
  );
}
type State = { path: string; content: string | null; encoding: 'base64' };

/** File planning only. Caller must reconstruct/validate the source and check destination ownership before committing. */
export function planImportDuplicate(
  input: {
    sourceImportId: string;
    expectedDescriptorHash: string;
    importId: string;
    modelId: string;
    resourceId: string;
  },
  read: (path: string, maximum: number) => Buffer,
) {
  for (const id of [
    input.sourceImportId,
    input.importId,
    input.modelId,
    input.resourceId,
  ])
    if (
      typeof id !== 'string' ||
      id.length > 4096 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id)
    )
      fail('Invalid semantic identity.');
  if (input.sourceImportId === input.importId)
    fail('A copy requires a distinct import identity.');
  const sourceBase = baseOf(input.sourceImportId),
    destinationBase = baseOf(input.importId);
  const guards = new Map<string, State>(),
    writes = new Map<string, State>();
  const load = (path: string, maximum = 2 * 1024 * 1024) => {
    const bytes = read(path, maximum);
    if (bytes.length > maximum) fail('Copy source byte budget exceeded.');
    const state = {
      path,
      content: bytes.toString('base64'),
      encoding: 'base64' as const,
    };
    const previous = guards.get(path);
    if (previous && previous.content !== state.content)
      fail('Source changed during copy planning.');
    guards.set(path, state);
    return bytes;
  };
  const remap = (path: string) => {
    if (
      typeof path !== 'string' ||
      !path.startsWith(`${sourceBase}/`) ||
      path.includes('\\') ||
      path
        .split('/')
        .some(
          (part) =>
            !part || part === '.' || part === '..' || part.includes(':'),
        )
    )
      fail('Source dependency escapes its owned snapshot.');
    return destinationBase + path.slice(sourceBase.length);
  };
  const put = (path: string, bytes: Buffer) => {
    const state = {
      path,
      content: bytes.toString('base64'),
      encoding: 'base64' as const,
    };
    const previous = writes.get(path);
    if (previous && previous.content !== state.content)
      fail('Conflicting destination contents.');
    writes.set(path, state);
  };
  const encode = (value: unknown) => {
    const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
    if (bytes.length > 2 * 1024 * 1024) fail('Copy metadata budget exceeded.');
    return bytes;
  };
  const descriptorPath = `${sourceBase}/model.import.json`;
  const descriptorBytes = load(descriptorPath);
  if (hash(descriptorBytes) !== input.expectedDescriptorHash)
    fail('Source descriptor changed before copy.');
  const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
  if (
    descriptor.kind !== 'imported-mesh' ||
    descriptor.importId !== input.sourceImportId ||
    descriptor.mappingPath !== `${sourceBase}/identities.json` ||
    descriptor.overridesPath !== `${sourceBase}/overrides.json` ||
    !Array.isArray(descriptor.sources) ||
    descriptor.sources.length > 256
  )
    fail('Invalid owned import metadata.');
  if (
    descriptor.modelId === input.modelId ||
    descriptor.resourceId === input.resourceId
  )
    fail('A copy requires distinct model and resource identities.');
  const mappingBytes = load(descriptor.mappingPath),
    overrideBytes = load(descriptor.overridesPath);
  if (
    hash(mappingBytes) !== descriptor.mappingHash ||
    hash(overrideBytes) !== descriptor.overridesHash
  )
    fail('Copy mapping or overlay integrity mismatch.');
  const mapping = JSON.parse(mappingBytes.toString('utf8')),
    overrides = JSON.parse(overrideBytes.toString('utf8'));
  if (
    mapping.importId !== input.sourceImportId ||
    overrides.importId !== input.sourceImportId
  )
    fail('Mapping/overlay owner mismatch.');
  const images = overrides.images ?? [];
  if (!Array.isArray(images) || descriptor.sources.length + images.length > 256)
    fail('Copy file budget exceeded.');
  let total = 0;
  for (const file of [...descriptor.sources, ...images]) {
    const destination = remap(file.projectPath);
    const bytes = load(file.projectPath, 128 * 1024 * 1024 - total);
    if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      fail('Copy snapshot integrity mismatch.');
    total += bytes.length;
    put(destination, bytes);
    file.projectPath = destination;
  }
  const origin = {
    kind: 'independent-copy',
    importId: input.sourceImportId,
    modelId: descriptor.modelId,
    resourceId: descriptor.resourceId,
    descriptorHash: input.expectedDescriptorHash,
  };
  mapping.importId = input.importId;
  overrides.importId = input.importId;
  const copiedMapping = encode(mapping),
    copiedOverrides = encode(overrides);
  descriptor.importId = input.importId;
  descriptor.modelId = input.modelId;
  descriptor.resourceId = input.resourceId;
  descriptor.mappingPath = remap(descriptor.mappingPath);
  descriptor.overridesPath = remap(descriptor.overridesPath);
  descriptor.mappingHash = hash(copiedMapping);
  descriptor.overridesHash = hash(copiedOverrides);
  descriptor.origin = origin;
  descriptor.publicationStatus = 'unpublished';
  const copiedDescriptorPath = `${destinationBase}/model.import.json`;
  put(descriptor.mappingPath, copiedMapping);
  put(descriptor.overridesPath, copiedOverrides);
  put(copiedDescriptorPath, encode(descriptor));
  return {
    before: [
      ...guards.values(),
      ...[...writes.keys()].map((path) => ({
        path,
        content: null,
        encoding: 'base64' as const,
      })),
    ],
    after: [...guards.values(), ...writes.values()],
    data: {
      importId: input.importId,
      modelId: input.modelId,
      resourceId: input.resourceId,
      descriptorPath: copiedDescriptorPath,
      origin,
      status: 'imported-unpublished',
    },
  };
}
