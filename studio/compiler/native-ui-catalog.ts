import {prepareProjectFontResources} from './native-ui-project-fonts.ts';
import {validateNativeUiTheme} from '../resource-validation/native-ui-theme.ts';
import {nativeUiStyles} from '../resource-validation/native-ui-styles.ts';
import type { NativeResourcePreparationCostObserver } from './native-resource-preparation-cost.ts';
import { prepareNativeUiBundleV3 } from "./native-ui-bundle-v3.ts";
import { loadNativeUiFontV2 } from "./native-ui-font-v2.ts";
import {
  nativeUiCompilerBackendV2,
  type NativeUiCompilerBackendV2,
} from "./native-ui-backend-v2.ts";
import type { RuntimeAssetReference } from "../contracts/runtime-session-protocol.ts";
import type { NativeUiCatalog } from "../contracts/compiled-project.ts";
import { createHash } from "node:crypto";
import { ProjectError } from "../contracts/project.ts";
import { compileNativeUiStateDocument } from "./native-ui-state-source.ts";
import { type NativeUiStateDocument } from "../contracts/compiled-project.ts";
function invalid(message: string): never {
  throw new ProjectError("NATIVE_UI_CATALOG_INVALID", message);
}
function object(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("Expected catalog object.");
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== fields.length ||
    fields.some((key) => !Object.hasOwn(record, key))
  )
    invalid("Unexpected catalog fields.");
  return record;
}
function path(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 256 ||
    !value.endsWith(".json") ||
    /[\\:\p{Cc}]/u.test(value) ||
    value
      .split("/")
      .some((part) => !part || part === "../runtime" || part === "..")
  )
    invalid("Expected portable project-relative JSON path.");
  return value;
}
export function usesNativeUiDocument2(version: unknown): version is 'native-ui-catalog/5' | 'native-ui-catalog/6' {
  return version === 'native-ui-catalog/5' || version === 'native-ui-catalog/6';
}

/** Selection-only discovery shares the compiler's version/path checks. */
export function nativeUiCatalogSelection(
  selection: unknown,
): { version: NativeUiCatalog["version"]; source: string } | undefined {
  if (selection === undefined) return undefined;
  const selected = object(selection, ["version", "source"]);
  if (
    selected.version !== "native-ui-catalog/1" &&
    selected.version !== "native-ui-catalog/2" &&
    selected.version !== "native-ui-catalog/3" &&
    selected.version !== "native-ui-catalog/4" &&
    !usesNativeUiDocument2(selected.version)
  )
    invalid("Unsupported UI catalog version.");
  return { version: selected.version, source: path(selected.source) };
}
/** Shared catalog6 header admission for compiler and isolated draft preview.
 * Document bodies/resources remain with their respective cold admission owner. */
export function nativeUiProjectCatalogHeader(value:unknown) {
  const catalog=object(value,['version','entry','font','documents']);
  if(catalog.version!=='native-ui-catalog/6'||!Array.isArray(catalog.documents)||!catalog.documents.length||catalog.documents.length>64)invalid('Expected up to 64 UI documents.');
  const ids=new Set<string>(),sources=new Set<string>();
  const documents=(catalog.documents as unknown[]).map(value=>{
    const row=object(value,['id','source','bindings','stateBindings']);
    if(typeof row.id!=='string'||row.id.length>256||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(row.id)||ids.has(row.id))invalid('Invalid or duplicate UI document ID.');
    const source=path(row.source);if(sources.has(source))invalid('Duplicate UI document source.');
    ids.add(row.id as string);sources.add(source);
    return {...row,id:row.id as string,source};
  });
  if(typeof catalog.entry!=='string'||!ids.has(catalog.entry))invalid('Entry must identify a declared UI document.');
  return {...catalog,documents};
}
/** Shared catalog/authoring binding admission; does not execute game actions. */
export function compileNativeUiActionBindings(
  nodes: Array<{id?: unknown; kind?: unknown}>,
  raw: unknown,
  actions: Record<string, unknown>,
): Array<{node: string; action: string}> {
      if (!Array.isArray(raw) || raw.length > 4096)
        invalid("Expected at most 4096 button bindings.");
      const buttons = new Set(
        nodes
          .filter(
            (node) =>
              node && typeof node === "object" && node.kind === "button",
          )
          .map((node) => node.id),
      );
      const bound = new Set<string>();
      return raw.map((value) => {
        const binding = object(value, ["node", "action"]);
        if (
          typeof binding.node !== "string" ||
          !buttons.has(binding.node) ||
          bound.has(binding.node) ||
          typeof binding.action !== "string" ||
          !Object.hasOwn(actions, binding.action) ||
          actions[binding.action] !== "number"
        )
          invalid(
            "Bindings require unique button IDs and declared number actions.",
          );
        bound.add(binding.node);
        return { node: binding.node, action: binding.action };
      });
}

/** Admit versioned source dependencies. Node/layout validation remains in the UI
 * kernel when opened; this catalog is not guest SDK or Player UI support. */
export function compileNativeUiCatalog(
  selection: unknown,
  read: (path: string, limit: number) => string,
  actions: Record<string, unknown> = {},
  resources?: {
    catalog: readonly RuntimeAssetReference[];
    read: (path: string, limit: number) => Uint8Array;
    backend?: NativeUiCompilerBackendV2;
    preparationCost?: NativeResourcePreparationCostObserver;
  },
): NativeUiCatalog | undefined {
  const selected = nativeUiCatalogSelection(selection);
  if (!selected) return undefined;
  const projectFonts = selected.version === "native-ui-catalog/6";
  const ui2 = usesNativeUiDocument2(selected.version);
  const stateful = ui2 || selected.version === "native-ui-catalog/4";
  const sourceRows: Array<{
    id: string;
    text: string;
    sha256: string;
    bindings: unknown;
    stateBindings: unknown;
  }> = [];
  const catalog = object(JSON.parse(read(path(selected.source), 256 * 1024)), [
    "version",
    "documents",
    ...(projectFonts ? ["font"] : []),
    ...([
      "native-ui-catalog/3",
      "native-ui-catalog/4",
      "native-ui-catalog/5",
      "native-ui-catalog/6",
    ].includes(String(selected.version))
      ? ["entry"]
      : []),
  ]);
  if(projectFonts)nativeUiProjectCatalogHeader(catalog);
  if (
    catalog.version !== selected.version ||
    !Array.isArray(catalog.documents) ||
    catalog.documents.length > 64 ||
    (ui2 && catalog.documents.length === 0)
  )
    invalid("Expected up to 64 UI documents.");
  const ids = new Set<string>(),
    sources = new Set<string>();
  let total = 0;
  const stateDocuments: NativeUiStateDocument[] = [];
  const documents = catalog.documents.map((item) => {
    const entry = object(
      item,
      selected.version !== "native-ui-catalog/1"
        ? ["id", "source", "bindings", ...(stateful ? ["stateBindings"] : [])]
        : ["id", "source"],
    );
    if (
      typeof entry.id !== "string" ||
      entry.id.length > 256 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(entry.id) ||
      ids.has(entry.id)
    )
      invalid("Invalid or duplicate UI document ID.");
    const source = path(entry.source);
    if (sources.has(source)) invalid("Duplicate UI document source.");
    ids.add(entry.id);
    sources.add(source);
    const text = read(source, 4 * 1024 * 1024);
    const bytes = Buffer.byteLength(text);
    total += bytes;
    if (total > 16 * 1024 * 1024)
      invalid("UI catalog exceeds aggregate source budget.");
    const rawDocument = JSON.parse(text);
    const document = object(
      rawDocument,
      ui2 ? ["version", "font", "nodes", ...["theme","styles"].filter(k=>rawDocument && typeof rawDocument === "object" && Object.hasOwn(rawDocument,k))] : ["version", "nodes"],
    );
    if(ui2) validateNativeUiTheme(document.theme);
    if(ui2) nativeUiStyles(document);
    const documentVersion = ui2
      ? "native-ui-document/2"
      : "native-ui-document/1";
    if (
      document.version !== documentVersion ||
      !Array.isArray(document.nodes) ||
      document.nodes.length > 4096
    )
      invalid("Expected native-ui-document/1 source with at most 4096 nodes.");
    let bindings: Array<{ node: string; action: string }> | undefined;
    if (stateful)
      stateDocuments.push(
        compileNativeUiStateDocument(
          entry.id,
          document.nodes,
          entry.stateBindings,
          documentVersion,
        ),
      );
    if (selected.version !== "native-ui-catalog/1") {
      bindings = compileNativeUiActionBindings(document.nodes, entry.bindings, actions);
    }
    if (ui2)
      sourceRows.push({
        id: entry.id,
        text,
        sha256: createHash("sha256").update(text).digest("hex"),
        bindings: entry.bindings,
        stateBindings: entry.stateBindings,
      });
    return {
      id: entry.id,
      source,
      bytes,
      sha256: createHash("sha256").update(text).digest("hex"),
      ...(bindings ? { bindings } : {}),
    };
  });
  if (selected.version === "native-ui-catalog/3" || stateful) {
    if (typeof catalog.entry !== "string" || !ids.has(catalog.entry))
      invalid("Entry must identify a declared UI document.");
    let resourcesV2: NativeUiCatalog["resourcesV2"];
    if (ui2) {
      if (!resources)
        invalid(
          "UI2 requires an admitted resource catalog and trusted backend.",
        );
      const backend = nativeUiCompilerBackendV2(resources.backend);
      if(projectFonts) resourcesV2=prepareProjectFontResources(catalog.font,sourceRows,resources.catalog,resources.read,backend.imageInspectorExecutable);
      else {
      const prepared = prepareNativeUiBundleV3(
        catalog.entry,
        sourceRows,
        loadNativeUiFontV2(backend.uiFontPath),
        resources.catalog,
        actions,
        resources.read,
        backend.imageInspectorExecutable,
        resources.preparationCost,
      );
      resourcesV2 = {
        font: prepared.bundle.font,
        images: prepared.bundle.images,
        sources: resources.catalog.filter(resource => prepared.bundle.images.some(image => image.id === resource.id)),
      };
      }
    }
    return {
      version: selected.version,
      ...(resourcesV2 ? { resourcesV2 } : {}),
      documents,
      entry: catalog.entry,
      ...(stateful ? { stateDocuments } : {}),
    };
  }
  return { version: selected.version, documents };
}
