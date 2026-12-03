import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { NativeUiCatalog } from '../contracts/compiled-project.ts';
import { ProjectError } from '../contracts/project.ts';

/** Cold export closure. Embed exact validated bytes as UTF-8 text; Player never
 * resolves UI source paths against a development checkout. */
export function nativeUiDelivery(
  root: string,
  catalog: NativeUiCatalog | undefined,
) {
  if (!catalog) return undefined;
  const states =
    catalog.stateDocuments &&
    new Map(
      catalog.stateDocuments.map((document) => [
        document.id,
        document.bindings,
      ]),
    );
  const canonical = realpathSync(root);
  const documents = catalog.documents.map((entry) => {
    const stateBindings = states?.get(entry.id);
    if (states && !stateBindings)
      throw new ProjectError('NATIVE_UI_STATE_DELIVERY_INVALID', entry.id);
    const path = realpathSync(resolve(canonical, entry.source));
    const local = relative(canonical, path);
    if (
      isAbsolute(local) ||
      local === '..' ||
      local.startsWith('..') ||
      local.startsWith('..')
    )
      throw new ProjectError('NATIVE_UI_SOURCE_ESCAPE', entry.source);
    const file = openSync(path, 'r');
    try {
      const stat = fstatSync(file);
      if (
        !stat.isFile() ||
        stat.size !== entry.bytes ||
        stat.size > 4 * 1024 * 1024
      )
        throw new ProjectError('NATIVE_UI_SOURCE_CHANGED', entry.source);
      const buffer = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < buffer.length) {
        const size = readSync(
          file,
          buffer,
          count,
          Math.min(65536, buffer.length - count),
          null,
        );
        if (!size) break;
        count += size;
      }
      const bytes = buffer.subarray(0, count);
      if (
        count !== entry.bytes ||
        createHash('sha256').update(bytes).digest('hex') !== entry.sha256
      )
        throw new ProjectError('NATIVE_UI_SOURCE_CHANGED', entry.source);
      const text = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      return {
        id: entry.id,
        sha256: entry.sha256,
        text,
        ...((catalog.version === 'native-ui-catalog/5' || catalog.version === 'native-ui-catalog/6') ? {bytes:entry.bytes} : {}),
        bindings: entry.bindings ?? [],
        ...(stateBindings ? { stateBindings } : {}),
      };
    } finally {
      closeSync(file);
    }
  });
  if ((catalog.version === 'native-ui-catalog/5' || catalog.version === 'native-ui-catalog/6')) {
    if (!states || !catalog.entry || !catalog.resourcesV2)
      throw new ProjectError('NATIVE_UI_STATE_DELIVERY_INVALID','UI2 compiled resource closure is missing.');
    return {version:catalog.version==='native-ui-catalog/6'?'native-ui-bundle/4':'native-ui-bundle/3',entry:catalog.entry,documents,font:catalog.resourcesV2.font,images:catalog.resourcesV2.images};
  }
  return {
    version: states ? 'native-ui-bundle/2' : 'native-ui-bundle/1',
    entry: catalog.entry ?? null,
    documents,
  };
}
