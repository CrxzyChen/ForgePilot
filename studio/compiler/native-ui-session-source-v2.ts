import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { NativeUiCatalog } from "../contracts/compiled-project.ts";
import { ProjectError } from "../contracts/project.ts";
import { nativeUiDelivery } from "./native-ui-delivery.ts";
import {
  nativeUiBackendIdentityAsyncV2,
  nativeUiCompilerBackendV2,
  type NativeUiCompilerBackendV2,
} from "./native-ui-backend-v2.ts";
import { loadNativeUiFontAsyncV2 } from "./native-ui-font-v2.ts";
import { prepareNativeUiTextSourceV2, attachNativeUiImagesV2 } from "./native-ui-resource-source-v2.ts";
import { prepareNativeUiImagesAsyncV2 } from './native-ui-images-v2.ts';
import { usesNativeUiDocument2 } from './native-ui-catalog.ts';
import { prepareNativeUiProjectSource } from './native-ui-project-source.ts';

/** Cold session admission against the active compiled catalog. Never reconstruct
 * raw source with JSON.stringify: the native UI process checks the original JSON. */
export async function prepareNativeUiSessionSourceV2(
  root: string,
  catalog: NativeUiCatalog,
  id: string,
  backend?: NativeUiCompilerBackendV2,
  assertCurrent: () => void = () => {},
  signal?: AbortSignal,
) {
  const entry = catalog.documents.find((row) => row.id === id);
  if (
    !usesNativeUiDocument2(catalog.version) ||
    !entry ||
    !catalog.resourcesV2
  )
    throw new ProjectError(
      "NATIVE_UI_DOCUMENT_UNKNOWN",
      "No active compiled UI2 document.",
    );
  const installed = nativeUiCompilerBackendV2(backend);
  const identity = await nativeUiBackendIdentityAsyncV2(installed, assertCurrent);
  const bundle = nativeUiDelivery(root, {
    ...catalog,
    entry: id,
    documents: [entry],
    stateDocuments: catalog.stateDocuments?.filter((row) => row.id === id),
  })!;
  const row = bundle.documents[0]!;
  const canonical = realpathSync(root);
  const read = (path: string, limit: number) => {
    const file = realpathSync(resolve(canonical, path));
    const local = relative(canonical, file);
    if (
      isAbsolute(local) ||
      local === ".." ||
      local.startsWith("..\\") ||
      local.startsWith("../")
    )
      throw new ProjectError("NATIVE_UI_SOURCE_ESCAPE", path);
    const fd = openSync(file, "r");
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > limit)
        throw new ProjectError("NATIVE_UI_IMAGE_SIZE", path);
      const bytes = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < bytes.length) {
        const n = readSync(
          fd,
          bytes,
          count,
          Math.min(65536, bytes.length - count),
          null,
        );
        if (!n) break;
        count += n;
      }
      if (count !== stat.size)
        throw new ProjectError("NATIVE_UI_SOURCE_CHANGED", path);
      return bytes.subarray(0, count);
    } finally {
      closeSync(fd);
    }
  };
  const resources = catalog.resourcesV2;
  const source = await (async () => {
    if (catalog.version === 'native-ui-catalog/6')
      return prepareNativeUiProjectSource(row.text, row.sha256, resources.font,
        resources.sources, read, installed.imageInspectorExecutable, signal);
    const text = prepareNativeUiTextSourceV2(
      row.text, row.sha256, await loadNativeUiFontAsyncV2(installed.uiFontPath, assertCurrent),
    );
    const images = await prepareNativeUiImagesAsyncV2(text.imageIds, resources.sources, read, installed.imageInspectorExecutable, signal);
    return attachNativeUiImagesV2(text, images);
  })();
  assertCurrent();
  const selected = new Set(source.images.map((image) => image.id));
  if (
    !isDeepStrictEqual('kind' in source ? source.fonts : source.font.metadata, resources.font) ||
    !isDeepStrictEqual(
      [...source.images].sort((a, b) => a.id.localeCompare(b.id)),
      catalog.resourcesV2.images
        .filter((image) => selected.has(image.id))
        .sort((a, b) => a.id.localeCompare(b.id)),
    )
  )
    throw new ProjectError(
      "NATIVE_UI_RESOURCE_CHANGED",
      "Compiled and session UI resources differ.",
    );
  if (await nativeUiBackendIdentityAsyncV2(installed, assertCurrent) !== identity)
    throw new ProjectError(
      "NATIVE_UI_BACKEND_CHANGED",
      "Installed UI resources changed during opening.",
    );
  return source;
}
