import { useEffect, useState } from 'react';
import { loadModelTextures } from './model-texture-loader.ts';

/** Read-only inspection: does not bind a material or modify the resource manifest. */
export function useUvBackground(id: string, assets: Record<string, unknown>[]) {
  const asset = assets.find((row) => row.id === id);
  const sha256 = typeof asset?.sha256 === 'string' ? asset.sha256 : '';
  const ready = asset?.kind === 'image' && asset.status === 'ready';
  const key = JSON.stringify([id, sha256, ready]);
  const [result, setResult] = useState({ key: '', url: '', error: '' });
  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    void (async () => {
      let textures: Map<string, ImageBitmap> | undefined;
      try {
        let url = '';
        textures = await loadModelTextures(
          [
            {
              id: 'material:uv-inspection',
              name: 'UV inspection',
              baseColor: [1, 1, 1, 1],
              baseColorTexture: { resourceId: id },
            },
          ],
          [
            {
              id,
              sha256,
              kind: 'image',
              status: ready ? 'ready' : 'unavailable',
            },
          ],
          async (resourceId, hash) => {
            const response =
              await window.aiGameStudio.workspace.modelTexturePreview(
                resourceId,
                hash,
              );
            if (!response.ok) throw new Error(response.error.message);
            url = response.value.dataUrl;
            return response.value;
          },
          abort.signal,
        );
        if (!abort.signal.aborted) setResult({ key, url, error: '' });
      } catch (error) {
        if (!abort.signal.aborted)
          setResult({ key, url: '', error: String(error) });
      } finally {
        for (const bitmap of textures?.values() ?? []) bitmap.close();
      }
    })();
    return () => abort.abort();
  }, [id, sha256, ready, key]);
  return !id
    ? { url: '', error: '', loading: false }
    : result.key === key
      ? { ...result, loading: false }
      : { url: '', error: '', loading: true };
}
