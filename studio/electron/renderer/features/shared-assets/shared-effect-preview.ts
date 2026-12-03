import type { SharedAssetRelease } from '../../../../contracts/shared-assets.ts';

const imageLimit = 4 * 1024 * 1024;
const pngPrefix = 'data:image/png;base64,';
const digest = (value: unknown) =>
  typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const integer = (
  value: unknown,
  minimum: number,
  maximum: number,
): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= minimum &&
  value <= maximum;

/** Validate only the bounded wire image envelope and fixed PNG header/trailer.
 * Native admission owns PNG generation; the browser owns full image decoding. */
function image(value: unknown): boolean {
  if (
    typeof value !== 'string' ||
    !value.startsWith(pngPrefix) ||
    value.length > pngPrefix.length + 4 * Math.ceil(imageLimit / 3)
  )
    return false;
  const payload = value.slice(pngPrefix.length);
  if (
    payload.length < 60 ||
    payload.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/u.test(payload)
  )
    return false;
  const bytes =
    (payload.length / 4) * 3 -
    (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0);
  if (bytes > imageLimit) return false;
  try {
    const header = Uint8Array.from(atob(payload.slice(0, 44)), (c) =>
      c.charCodeAt(0),
    );
    const tail = Uint8Array.from(atob(payload.slice(-24)), (c) =>
      c.charCodeAt(0),
    ).slice(-12);
    const expected = [
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
    ];
    return (
      expected.every((v, i) => header[i] === v) &&
      new DataView(header.buffer).getUint32(16) === 960 &&
      new DataView(header.buffer).getUint32(20) === 540 &&
      [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130].every(
        (v, i) => tail[i] === v,
      )
    );
  } catch {
    return false;
  }
}

/** Release identity is verified here; request-generation ownership remains with
 * PreviewRequestOwner. Source/binding/recipe bytes are never reparsed on the UI. */
export function matchesSharedEffectPreview(
  value: unknown,
  release: SharedAssetRelease,
  releaseHash: string,
): boolean {
  if (!object(value)) return false;
  if (release.content.kind !== 'effect') return value.kind !== 'effect';
  const pkg = release.content.effect;
  if (
    value.kind !== 'effect' ||
    release.version !== 'shared-asset-release/6' ||
    pkg?.version !== 'shared-effect-package/1' ||
    !digest(releaseHash) ||
    !digest(pkg.sourceHash) ||
    !object(value.identity) ||
    !object(value.audio) ||
    !Array.isArray(value.samples)
  )
    return false;
  const id = value.identity;
  if (
    id.libraryId !== release.libraryId ||
    id.assetId !== release.assetId ||
    !integer(id.revision, 1, Number.MAX_SAFE_INTEGER) ||
    id.revision !== release.revision ||
    id.releaseHash !== releaseHash ||
    id.resourceId !== release.content.resourceId ||
    id.sourceHash !== pkg.sourceHash ||
    !digest(id.bindingHash) ||
    !digest(id.recipeHash) ||
    value.name !== release.name ||
    value.ticksPerSecond !== 60 ||
    !integer(value.durationTicks, 1, 4200) ||
    value.audio.playback !== 'NOT_PLAYED' ||
    !integer(value.audio.cueCount, 0, 16) ||
    value.samples.length < 1 ||
    value.samples.length > 4
  )
    return false;
  const audioResources = release.content.assets.filter(
    (asset) => asset.kind === 'audio',
  ).length;
  if (
    value.audio.cueCount < audioResources ||
    (audioResources === 0 && value.audio.cueCount !== 0)
  )
    return false;
  let previous = -1;
  for (const [index, sample] of value.samples.entries()) {
    if (
      !object(sample) ||
      sample.index !== index ||
      !integer(sample.tick, 0, value.durationTicks) ||
      sample.tick <= previous ||
      sample.width !== 960 ||
      sample.height !== 540 ||
      !digest(sample.snapshotHash) ||
      !digest(sample.observationHash) ||
      !integer(sample.burstEmissionCount, 0, 256) ||
      !image(sample.dataUrl)
    )
      return false;
    previous = sample.tick;
  }
  return true;
}
