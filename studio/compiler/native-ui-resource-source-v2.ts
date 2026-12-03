import { ProjectError } from "../contracts/project.ts";
import type { RuntimeAssetReference } from "../contracts/runtime-session-protocol.ts";
import {
  copyNativeUiFontRequestV2,
  nativeUiFontSelectionV2,
  resolveNativeUiTextV2,
} from "../resource-validation/native-ui-font-v2.ts";
import { prepareNativeUiLayoutSourceV2 } from "./native-ui-prepared-source-v2.ts";
import {
  readNativeUiFontV2,
  type NativeUiAdmittedFontV2,
} from "./native-ui-font-v2.ts";
import {
  prepareNativeUiImagesV2,
  readNativeUiImagesV2,
} from "./native-ui-images-v2.ts";
import type { NativeUiImageResourceV2 } from "../contracts/native-ui-resources-v2.ts";

const sources = new WeakSet<object>();
const textSources = new WeakSet<object>();
/** Resource preflight for the explicit UI2 host. Exact grammar/geometry still
 * passes independently through Rust; this is not catalog5/project10 admission. */
export function prepareNativeUiResourceSourceV2(
  text: string,
  expectedSha256: string,
  font: NativeUiAdmittedFontV2,
  resources: readonly RuntimeAssetReference[],
  read: (projectPath: string, limit: number) => Uint8Array,
  installedInspector: string,
) {
  const source = prepareNativeUiTextSourceV2(text, expectedSha256, font);
  return attachNativeUiImagesV2(
    source,
    prepareNativeUiImagesV2(
      source.imageIds,
      resources,
      read,
      installedInspector,
    ),
  );
}
/** Bundle compilation shares one image closure across all documents. */
export function prepareNativeUiTextSourceV2(
  text: string,
  expectedSha256: string,
  font: NativeUiAdmittedFontV2,
) {
  const layout = prepareNativeUiLayoutSourceV2(text, expectedSha256);
  const admittedFont = readNativeUiFontV2(font);
  const document = JSON.parse(text);
  const request = copyNativeUiFontRequestV2(document.font);
  const diagnostics = [...nativeUiFontSelectionV2(request)];
  const texts: Readonly<{ id: string; text: string }>[] = [];
  let textBytes = 0;
  for (const node of document.nodes) {
    const resolved = resolveNativeUiTextV2(
      admittedFont.coverage,
      request,
      node.id,
      node.text,
    );
    textBytes += Buffer.byteLength(node.text);
    if (textBytes > 65536)
      throw new ProjectError(
        "NATIVE_UI_TEXT_INVALID",
        "Source text capacity exceeded.",
      );
    diagnostics.push(...resolved.diagnostics);
    if (diagnostics.length > 256)
      throw new ProjectError(
        "NATIVE_UI_DIAGNOSTIC_CAPACITY",
        "Source diagnostics capacity exceeded.",
      );
    texts.push(Object.freeze({ id: node.id, text: node.text }));
  }
  const ids = [
    ...new Set(
      layout.nodes.flatMap((node) => (node.image ? [node.image.resource] : [])),
    ),
  ];
  const source = Object.freeze({
    layout,
    font: admittedFont,
    request,
    imageIds: Object.freeze(ids),
    texts: Object.freeze(texts),
    diagnostics: Object.freeze(diagnostics),
  });
  textSources.add(source);
  return source;
}
export function attachNativeUiImagesV2(
  source: ReturnType<typeof prepareNativeUiTextSourceV2>,
  images: readonly NativeUiImageResourceV2[],
) {
  if (!source || !textSources.has(source))
    throw new ProjectError(
      "NATIVE_UI_RESOURCE_SOURCE_INVALID",
      "Unrecognized text source.",
    );
  const admitted = new Map(
    readNativeUiImagesV2(images).map((image) => [image.id, image]),
  );
  const selected = source.imageIds.map((id) => {
    const image = admitted.get(id);
    if (!image) throw new ProjectError("NATIVE_UI_IMAGE_RESOURCE", id);
    return image;
  });
  const result = Object.freeze({ ...source, images: Object.freeze(selected) });
  sources.add(result);
  return result;
}
export type NativeUiResourceSourceV2 = ReturnType<
  typeof prepareNativeUiResourceSourceV2
>;
export function readNativeUiResourceSourceV2(
  value: unknown,
): NativeUiResourceSourceV2 {
  if (!value || typeof value !== "object" || !sources.has(value))
    throw new ProjectError(
      "NATIVE_UI_RESOURCE_SOURCE_INVALID",
      "Unrecognized admitted UI resource source.",
    );
  return value as NativeUiResourceSourceV2;
}
