import type { ChangeSetFileReviewInput } from './commands/changesets.ts';
import { reviewedSourcePath } from './project-trash.ts';
import type { AudioCandidateInspection } from './commands/asset-jobs.ts';

const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  glb: 'model/gltf-binary',
} as const;
export type ChangeSetResourceMime = (typeof MIME)[keyof typeof MIME];
/** Editable import snapshots use authoring admission, never runtime admission. */
export function isImportedModelSourceReviewPath(path: string): boolean {
  path = reviewedSourcePath(path);
  if (isImportedAnimationSourceReviewPath(path)) return true;
  const match = /^models\/imports\/[a-f0-9]{64}\/source\/(.+\.glb)$/i.exec(path);
  return !!match && match[1]!.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}
export function isImportedAnimationSourceReviewPath(path: string): boolean {
  return /^models\/imports\/animation-[a-f0-9]{32}\/source\.glb$/u.test(reviewedSourcePath(path));
}
export function changeSetResourceMime(
  path: string,
): ChangeSetResourceMime | null {
  const extension = reviewedSourcePath(path).split('.').at(-1)?.toLowerCase();
  return extension && Object.hasOwn(MIME, extension)
    ? MIME[extension as keyof typeof MIME]
    : null;
}
export type ChangeSetResourceInspection =
  | {
      kind: 'model-image';
      mimeType: string;
      width: number;
      height: number;
      decodedBytes: number;
      hasTransparency: boolean;
      sha256: string;
    }
  | AudioCandidateInspection
  | {
      kind: 'static-glb';
      admission?: 'authoring-source';
      parts: number;
      triangles: number;
      images: number;
      gpuRendered: false;
    };
export type ChangeSetResourceSide = {
  side: 'before' | 'after';
  fileHash: string | null;
  bytes: Uint8Array | null;
  inspection: ChangeSetResourceInspection | null;
};
/** Local desktop evidence only; decode/display never grants apply authority. */
export type ChangeSetResourceReview = ChangeSetFileReviewInput & {
  mime: ChangeSetResourceMime;
  before: ChangeSetResourceSide;
  after: ChangeSetResourceSide;
};
