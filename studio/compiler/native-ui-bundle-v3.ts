import type { NativeResourcePreparationCostObserver } from './native-resource-preparation-cost.ts';
import { ProjectError } from "../contracts/project.ts";
import type { RuntimeAssetReference } from "../contracts/runtime-session-protocol.ts";
import {
  nativeUiRecordV2,
  nativeUiArrayV2,
  nativeUiNodeIdV2,
} from "../resource-validation/native-ui-publication-v2.ts";
import {
  readNativeUiFontV2,
  type NativeUiAdmittedFontV2,
} from "./native-ui-font-v2.ts";
import { prepareNativeUiImagesV2 } from "./native-ui-images-v2.ts";
import {
  prepareNativeUiTextSourceV2,
  attachNativeUiImagesV2,
} from "./native-ui-resource-source-v2.ts";
import { compileNativeUiStateDocument } from "./native-ui-state-source.ts";

/** Explicit bundle3 producer. Independent native admission must still validate
 * raw document grammar/geometry; this does not register project10/catalog5. */
export function prepareNativeUiBundleV3(
  entry: string,
  documents: unknown,
  font: NativeUiAdmittedFontV2,
  resources: readonly RuntimeAssetReference[],
  actions: Readonly<Record<string, unknown>>,
  read: (projectPath: string, limit: number) => Uint8Array,
  installedInspector: string,
  preparationCost?: NativeResourcePreparationCostObserver,
) {
  const admittedFont = readNativeUiFontV2(font);
  const rows = nativeUiArrayV2(documents, 64);
  const ids = new Set<string>();
  const semantic = (id: unknown): id is string =>
    typeof id === "string" &&
    Buffer.byteLength(id) <= 256 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id);
  const fail = (code: string): never => {
    throw new ProjectError(code, code);
  };
  if (!semantic(entry) || rows.length === 0)
    return fail("NATIVE_UI_BUNDLE_ENTRY");
  let total = 0;
  const prepared = rows.map((value) => {
    const row = nativeUiRecordV2(value, [
      "id",
      "text",
      "sha256",
      "bindings",
      "stateBindings",
    ]);
    if (
      !semantic(row.id) ||
      ids.has(row.id) ||
      typeof row.text !== "string" ||
      typeof row.sha256 !== "string"
    )
      return fail("NATIVE_UI_BUNDLE_SOURCE");
    ids.add(row.id);
    total += Buffer.byteLength(row.text);
    if (total > 16 * 1024 * 1024) return fail("NATIVE_UI_BUNDLE_LIMIT");
    const source = prepareNativeUiTextSourceV2(
      row.text,
      row.sha256,
      admittedFont,
    );
    const buttons = new Set(
      source.layout.nodes
        .filter((node) => node.kind === "button")
        .map((node) => node.id),
    );
    const bound = new Set<string>();
    const bindings = nativeUiArrayV2(row.bindings, 4096).map((value) => {
      const binding = nativeUiRecordV2(value, ["node", "action"]);
      const node = nativeUiNodeIdV2(binding.node);
      if (
        !buttons.has(node) ||
        bound.has(node) ||
        typeof binding.action !== "string" ||
        !Object.hasOwn(actions, binding.action) ||
        Object.getOwnPropertyDescriptor(actions, binding.action)?.value !==
          "number"
      )
        return fail("NATIVE_UI_BUNDLE_BINDING");
      bound.add(node);
      return Object.freeze({ node, action: binding.action });
    });
    const stateInputs = nativeUiArrayV2(row.stateBindings, 4096).map(
      (value) => {
        const binding = nativeUiRecordV2(value, [
          "node",
          "key",
          "maxTextBytes",
        ]);
        const key = nativeUiRecordV2(binding.key, ["object", "component"]);
        return {
          node: binding.node,
          key: { object: key.object, component: key.component },
          maxTextBytes: binding.maxTextBytes,
        };
      },
    );
    const state = compileNativeUiStateDocument(
      row.id,
      JSON.parse(row.text).nodes,
      stateInputs,
      "native-ui-document/2",
    );
    const stateBindings = Object.freeze(
      state.bindings.map((binding) =>
        Object.freeze({ ...binding, key: Object.freeze({ ...binding.key }) }),
      ),
    );
    return {
      source,
      state: Object.freeze({ ...state, bindings: stateBindings }),
      document: Object.freeze({
        id: row.id,
        sha256: row.sha256,
        bytes: source.layout.bytes,
        text: row.text,
        bindings: Object.freeze(bindings),
        stateBindings,
      }),
    };
  });
  if (!ids.has(entry)) return fail("NATIVE_UI_BUNDLE_ENTRY");
  const imageIds = [...new Set(prepared.flatMap((row) => row.source.imageIds))];
  const images = prepareNativeUiImagesV2(
    imageIds,
    resources,
    read,
    installedInspector,
    preparationCost,
  );
  const sources = Object.freeze(
    prepared.map((row) =>
      Object.freeze({
        id: row.document.id,
        source: attachNativeUiImagesV2(row.source, images),
      }),
    ),
  );
  return Object.freeze({
    bundle: Object.freeze({
      version: "native-ui-bundle/3" as const,
      entry,
      documents: Object.freeze(prepared.map((row) => row.document)),
      font: admittedFont.metadata,
      images,
    }),
    stateDocuments: Object.freeze(prepared.map((row) => row.state)),
    sources,
  });
}
