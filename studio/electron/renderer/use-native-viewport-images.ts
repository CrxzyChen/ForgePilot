import { useEffect, useRef, useState } from 'react';
import type { RuntimeAssetReference } from '../../contracts/runtime-session-protocol.ts';
import { NativeImageResourceLoader } from './native-image-resource-loader.ts';

type View = { root?: string; sources: Record<string, string>; error?: string; retry: () => void };
const EMPTY: View = { sources: {}, retry: () => {} };
export function useNativeViewportImages(root: string | undefined, resources: RuntimeAssetReference[]) {
  const [view, setView] = useState<View>(EMPTY);
  const latest = useRef(resources);
  const owned = useRef<{ root: string; loader: NativeImageResourceLoader; publish: () => void } | undefined>(undefined);
  useEffect(() => {
    if (!root) return;
    const publish = () => {
      const sources = loader.sources(latest.current);
      setView(previous => previous.root === root && previous.error === loader.error &&
        Object.keys(previous.sources).length === Object.keys(sources).length &&
        Object.entries(sources).every(([path, url]) => previous.sources[path] === url)
          ? previous : { root, sources, error: loader.error, retry: () => loader.retry() });
    };
    const loader = new NativeImageResourceLoader(
      async (path, hash) => {
        const result = await window.aiGameStudio.workspace.nativeImageResource(path, hash, root);
        if (!result.ok) throw Error(result.error.message);
        return result.value;
      }, publish,
      { create: image => URL.createObjectURL(new Blob([Uint8Array.from(image.bytes)], { type: image.mime })), revoke: url => URL.revokeObjectURL(url) },
    );
    owned.current = { root, loader, publish };
    return () => { loader.dispose(); if (owned.current?.loader === loader) owned.current = undefined; };
  }, [root]);
  useEffect(() => {
    latest.current = resources;
    const entry = owned.current;
    if (entry && entry.root === root) { entry.loader.setTargets(resources); entry.publish(); }
  }, [root, resources]);
  return view.root === root ? view : EMPTY;
}
