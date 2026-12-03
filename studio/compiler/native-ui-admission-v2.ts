import {isDeepStrictEqual} from 'node:util';
import { spawnSync } from "node:child_process";
import { ProjectError } from "../contracts/project.ts";
import type { NativeUiCatalog } from "../contracts/compiled-project.ts";
import type { RuntimeAssetReference } from "../contracts/runtime-session-protocol.ts";
import { nativeUiDelivery } from "./native-ui-delivery.ts";
import {
  nativeUiCompilerBackendV2,
  type NativeUiCompilerBackendV2,
} from "./native-ui-backend-v2.ts";

/** Native grammar/geometry admission precedes accepting a compiled project.
 * Exact source bytes reach the installed Player; JSON.parse is not the oracle. */
export function admitNativeUiCatalogV2(
  root: string,
  catalog: NativeUiCatalog,
  actions: Record<string, unknown>,
  registry: unknown,
  resources: readonly RuntimeAssetReference[],
  backend?: NativeUiCompilerBackendV2,
) {
  const selected = nativeUiCompilerBackendV2(backend);
  const bundle = nativeUiDelivery(root, catalog)!;
  const input = JSON.stringify({ bundle, actions, registry, resources });
  if (Buffer.byteLength(input) > 128 * 1024 * 1024)
    throw new ProjectError(
      "NATIVE_UI_BUNDLE_LIMIT",
      "UI2 independent admission exceeds transport budget.",
    );
  const result = spawnSync(
    selected.imageInspectorExecutable,
    ["--inspect-ui-bundle-v3-stdin", root],
    {
      input,
      encoding: "utf8",
      windowsHide: true,
      timeout: 20000,
      maxBuffer: 1024 * 1024,
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        NODE_ENV: "production",
      },
    },
  );
  if (result.error || result.status !== 0)
    throw new ProjectError(
      "NATIVE_UI_NATIVE_ADMISSION",
      "Installed UI2 source/resource admission failed.",
      {
        exit: result.status,
        detail: (result.stderr ?? result.error?.message ?? "").slice(0, 4096),
      },
    );
  let report: unknown;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new ProjectError(
      "NATIVE_UI_NATIVE_ADMISSION",
      "Malformed installed UI2 admission reply.",
    );
  }
  if (!report || typeof report !== "object" || Array.isArray(report))
    throw new ProjectError(
      "NATIVE_UI_NATIVE_ADMISSION",
      "Incomplete installed UI2 admission reply.",
    );
  const r = report as Record<string, unknown>;
  const rows = r.documents;
  const images = r.images as Record<string, unknown> | null;
  const font = r.font as Record<string, unknown> | null;
  if (
    r.kind !== "ui-bundle/3" ||
    r.entry !== catalog.entry ||
    !Array.isArray(rows) ||
    rows.length !== catalog.documents.length ||
    rows.some(
      (row, i) =>
        !row ||
        typeof row !== "object" ||
        Object.keys(row).length !== 3 ||
        row.id !== catalog.documents[i]!.id ||
        row.sha256 !== catalog.documents[i]!.sha256 ||
        row.bytes !== catalog.documents[i]!.bytes,
    ) ||
    !font ||
    (catalog.version==='native-ui-catalog/6'
      ? !isDeepStrictEqual(font,catalog.resourcesV2!.font)
      : Object.keys(font).length !== 4 || Object.entries(catalog.resourcesV2!.font).some(([key,value])=>font[key]!==value)) ||
    !images ||
    Object.keys(images).length !== 3 ||
    images.images !== catalog.resourcesV2!.images.length ||
    !["uniqueDecodes", "decodedBytes"].every(
      (k) => Number.isSafeInteger(images[k]) && Number(images[k]) >= 0,
    ) ||
    !Array.isArray(r.diagnostics) ||
    r.diagnostics.length > 256
  )
    throw new ProjectError(
      "NATIVE_UI_NATIVE_ADMISSION",
      "Installed UI2 admission identity differs.",
    );
}
