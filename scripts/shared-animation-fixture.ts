import { readFileSync } from 'node:fs';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import type {
  SharedAssetContent,
  SharedAssetRecord,
} from '../studio/contracts/shared-assets.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { hash, json } from '../studio/asset-library/files.ts';

/** Neutral authored derivative of the existing analytic strip; no native tool or generated asset.
 * Static nodes remain; the new fixture deliberately authors two bone-only clips. */
export function sharedAnimationFixture() {
  const source = JSON.parse(
    readFileSync(
      new URL(
        '../tests/fixtures/animation/deformation-strip.animation.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as AnimationSource;
  source.clips[0].tracks = source.clips[0].tracks.filter(
    (track) => track.target.kind === 'bone',
  );
  const second = structuredClone(source.clips[0]);
  second.id = 'clip:second';
  for (const track of second.tracks) {
    track.id += '-second';
    for (const key of track.keys) key.id += '-second';
  }
  second.durationTicks = 60.25;
  source.clips.push(second);
  const sourcePath = 'animations/neutral.animation.json',
    modelPath = 'models/neutral.model.json';
  const modelBytes = readFileSync(
    new URL(
      '../tests/fixtures/animation/deformation-strip.model.json',
      import.meta.url,
    ),
  );
  const glb = exportModelGlb(modelBytes.toString('utf8'));
  const sourceBytes = json(source);
  const mesh: SharedAssetRecord = {
    id: source.skins[0].meshResourceId,
    kind: 'mesh',
    status: 'ready',
    path: 'assets/neutral.glb',
    mime: 'model/gltf-binary',
    bytes: glb.bytes.length,
    sha256: hash(glb.bytes),
    source: {
      type: 'model-recipe',
      path: modelPath,
      modelId: glb.modelId,
      sourceHash: hash(modelBytes),
    },
  };
  const files = new Map([
    [sourcePath, sourceBytes],
    [modelPath, modelBytes],
    [mesh.path, glb.bytes],
  ]);
  const content: SharedAssetContent = {
    kind: 'animation',
    resourceId: source.animationId,
    assets: [mesh],
    animation: {
      version: 'shared-animation-package/1',
      sourcePath,
      sourceHash: hash(sourceBytes),
      skinId: source.skins[0].id,
      meshResourceId: mesh.id,
      previewClipId: source.clips[0].id,
    },
    sourceProject: null,
    sourceGuards: [],
    provenance: [],
    payloadBytes: 0,
    files: [],
  };
  const refresh = () => {
    content.files = [...files].map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: hash(bytes),
    }));
    content.payloadBytes = [...files.values()].reduce(
      (n, bytes) => n + bytes.length,
      0,
    );
    content.animation!.sourceHash = hash(files.get(sourcePath)!);
  };
  refresh();
  return { content, files, source, sourcePath, modelPath, refresh };
}
