import { resourcePreparationOwners, type NativeResourcePreparationCostObserver } from './native-resource-preparation-cost.ts';
import { createHash } from "node:crypto";
import type { RuntimeAssetReference } from "../contracts/runtime-session-protocol.ts";
import type { NativeUiImageResourceV2 } from "../contracts/native-ui-resources-v2.ts";
import { ProjectError } from "../contracts/project.ts";
import {
  inspectNativeUiImageV2,
  inspectNativeUiImageAsyncV2,
  NATIVE_UI_IMAGE_LIMITS_V2,
  type NativeUiImageInspectionV2,
} from "./native-ui-image-inspection-v2.ts";
const admittedImages = new WeakSet<object>();
export function readNativeUiImagesV2(
  value: unknown,
): readonly NativeUiImageResourceV2[] {
  if (!value || typeof value !== "object" || !admittedImages.has(value))
    throw new ProjectError(
      "NATIVE_UI_IMAGE_RESOURCE",
      "Unrecognized admitted image closure.",
    );
  return value as readonly NativeUiImageResourceV2[];
}

/** Admit a catalog's selected semantic image IDs. The bounded reader is supplied
 * by the compiler's canonical project-root boundary. All aliases are read/hash
 * checked; only actual decoding and residency are reused by content hash/MIME.
 * This helper does not itself register project10/catalog5 admission. */
export function prepareNativeUiImagesV2(
  selectedIds: readonly string[],
  resources: readonly RuntimeAssetReference[],
  read: (projectPath: string, limit: number) => Uint8Array,
  installedInspector: string,
  preparationCost?: NativeResourcePreparationCostObserver,
): readonly NativeUiImageResourceV2[] {
  const preparation = prepareImages(selectedIds, resources, read, installedInspector, preparationCost);
  let next = preparation.next();
  while (!next.done) next = preparation.next(next.value.inspect());
  return next.value;
}

export async function prepareNativeUiImagesAsyncV2(
  selectedIds: readonly string[],
  resources: readonly RuntimeAssetReference[],
  read: (projectPath: string, limit: number) => Uint8Array,
  installedInspector: string,
  signal?: AbortSignal,
) {
  const current = () => {
    if (signal?.aborted) throw new ProjectError('NATIVE_UI_SESSION_STALE', 'UI image admission retired.');
  };
  current();
  const preparation = prepareImages(selectedIds, resources, (path, limit) => { current(); return read(path, limit); }, installedInspector);
  try {
    let next = preparation.next();
    while (!next.done) {
      const request = next.value;
      const result = await inspectNativeUiImageAsyncV2(request.bytes, request.mime, request.budget, installedInspector, signal);
      current();
      next = preparation.next(result);
    }
    current();
    return next.value;
  } finally {
    // Close the suspended generator and release its encoded bytes on rejection.
    preparation.return([]);
  }
}

type ImageInspectionRequest = {
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
  budget: number;
  inspect: () => NativeUiImageInspectionV2;
};
function* prepareImages(
  selectedIds: readonly string[],
  resources: readonly RuntimeAssetReference[],
  read: (projectPath: string, limit: number) => Uint8Array,
  installedInspector: string,
  preparationCost?: NativeResourcePreparationCostObserver,
): Generator<ImageInspectionRequest, readonly NativeUiImageResourceV2[], NativeUiImageInspectionV2> {
  const limits = NATIVE_UI_IMAGE_LIMITS_V2;
  const fail = (code: string, detail: string): never => {
    throw new ProjectError(code, detail);
  };
  if (
    !Array.isArray(selectedIds) ||
    selectedIds.length > limits.entries ||
    !Array.isArray(resources) ||
    resources.length > limits.entries
  )
    return fail(
      "NATIVE_UI_IMAGE_CAPACITY",
      "Too many selected images or resources.",
    );
  const catalog = new Map<string, RuntimeAssetReference>();
  for (const resource of resources) {
    if (
      !resource ||
      typeof resource.id !== "string" ||
      catalog.has(resource.id)
    )
      return fail(
        "NATIVE_UI_IMAGE_RESOURCE",
        "Duplicate or invalid resource identity.",
      );
    catalog.set(resource.id, resource);
  }
  const costKey = (r: RuntimeAssetReference) => (r.derivedHash ?? r.sourceHash) + (/\.png$/iu.test(r.projectPath) ? ':image/png' : ':image/jpeg');
  const owners = preparationCost ? resourcePreparationOwners(resources.filter(r => r.kind === 'image' && selectedIds.includes(r.id)), costKey) : undefined;
  const selected = new Set<string>();
  const decoded = new Map<string, NativeUiImageInspectionV2>();
  const images: NativeUiImageResourceV2[] = [];
  let residentBytes = 0;
  for (const id of selectedIds) {
    if (
      typeof id !== "string" ||
      Buffer.byteLength(id) > 256 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id) ||
      selected.has(id)
    )
      return fail(
        "NATIVE_UI_IMAGE_RESOURCE",
        "Invalid or duplicate selected image ID.",
      );
    selected.add(id);
    const resource = catalog.get(id);
    if (!resource || resource.kind !== "image")
      return fail("NATIVE_UI_IMAGE_RESOURCE", id);
    const path = resource.projectPath;
    const hash = resource.derivedHash ?? resource.sourceHash;
    if (
      typeof path !== "string" ||
      path.length > 1024 ||
      /[\\:]|\p{Cc}/u.test(path) ||
      !path
        .split("/")
        .every((part) => part !== "" && part !== "." && part !== "..") ||
      !/\.(png|jpe?g)$/iu.test(path) ||
      typeof hash !== "string" ||
      !/^[a-f0-9]{64}$/u.test(hash)
    )
      return fail("NATIVE_UI_IMAGE_RESOURCE", id);
    const mime = /\.png$/iu.test(path) ? "image/png" : "image/jpeg";
    const bytes = read(path, limits.encodedBytes);
    if (
      !(bytes instanceof Uint8Array) ||
      !(bytes.buffer instanceof ArrayBuffer) ||
      bytes.byteLength < 8 ||
      bytes.byteLength > limits.encodedBytes
    )
      return fail("NATIVE_UI_IMAGE_SIZE", id);
    if (createHash("sha256").update(bytes).digest("hex") !== hash)
      return fail("NATIVE_UI_IMAGE_HASH_MISMATCH", id);
    const key = hash + ":" + mime;
    let inspection = decoded.get(key);
    if (!inspection) {
      const inspect = () => inspectNativeUiImageV2(bytes, mime, limits.aggregateDecodedBytes - residentBytes, installedInspector,
        preparationCost?.player ? () => preparationCost.player!.select(resource, bytes.byteLength) : undefined);
      inspection = yield {bytes, mime, budget: limits.aggregateDecodedBytes - residentBytes, inspect: () => preparationCost ? preparationCost.measure({ phase: 'ui-image-inspection',
        inputPath: path, inputBytes: bytes.byteLength, references: owners!.get(key)!,
      }, inspect, value => ({ outputBytes: value.decodedBytes, elementCount: value.width * value.height })) : inspect()};
      residentBytes += inspection.decodedBytes;
      decoded.set(key, inspection);
    }
    images.push(Object.freeze({ id, sha256: hash, ...inspection }));
  }
  const result = Object.freeze(images);
  admittedImages.add(result);
  return result;
}
