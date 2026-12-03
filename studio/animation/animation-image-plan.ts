import { createHash } from 'node:crypto';
import type { importAnimationGlb } from './animation-glb-import.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Content-addressed image registration candidates; no asset is registered by this function. */
export function planAnimationImages(
  imported: ReturnType<typeof importAnimationGlb>,
) {
  const resources = new Map<
    string,
    {
      asset: {
        id: string;
        kind: 'image';
        status: 'ready';
        path: string;
        mime: string;
        bytes: number;
        sha256: string;
        width: number;
        height: number;
      };
      content: Buffer;
    }
  >();
  const imageIds = new Map<number, string>();
  for (const image of imported.images) {
    const bytes = Buffer.from(image.bytes);
    if (createHash('sha256').update(bytes).digest('hex') !== image.sha256)
      throw new ModelDocumentError(
        'ANIMATION_IMAGE_STALE',
        '/images',
        'Decoded image bytes changed before resource planning.',
      );
    const id = `image:${image.sha256}`;
    const path = `assets/images/${image.sha256}.${image.mimeType === 'image/png' ? 'png' : 'jpg'}`;
    imageIds.set(image.adapterImageIndex, id);
    resources.set(id, {
      asset: {
        id,
        kind: 'image',
        status: 'ready',
        path,
        mime: image.mimeType,
        bytes: bytes.length,
        sha256: image.sha256,
        width: image.width,
        height: image.height,
      },
      content: bytes,
    });
  }
  return { imageIds, resources: [...resources.values()] };
}
