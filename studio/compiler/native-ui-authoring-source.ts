import {prepareNativeUiProjectSource} from './native-ui-project-source.ts';
import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { resolveWorkspacePath } from './project-path.ts';
import {
  nativeUiCatalogSelection,
  nativeUiProjectCatalogHeader,
  compileNativeUiActionBindings,
} from './native-ui-catalog.ts';
import { compileNativeUiStateDocument } from './native-ui-state-source.ts';
import { readNativeResourceCatalog } from './native-resource-catalog.ts';
import { loadNativeUiFontAsyncV2 } from './native-ui-font-v2.ts';
import {
  nativeUiBackendIdentityAsyncV2,
  nativeUiCompilerBackendV2,
  type NativeUiCompilerBackendV2,
} from './native-ui-backend-v2.ts';
import {
  prepareNativeUiTextSourceV2,
  attachNativeUiImagesV2,
} from './native-ui-resource-source-v2.ts';
import { prepareNativeUiImagesAsyncV2 } from './native-ui-images-v2.ts';

/** Cold authoring admission only: selected UI resources, never a game world.
 * The native process receives the original draft to reject duplicate fields. */
export async function prepareNativeUiAuthoringSource(
  root: string,
  source: string,
  draft: string,
  baseHash: string,
  backend: NativeUiCompilerBackendV2,
  current: () => void,
  signal: AbortSignal,
  component?: 'file' | 'draft',
) {
  const fail = (code: string): never => {
    throw new ProjectError(code, code);
  };
  if (
    !/^[a-f0-9]{64}$/u.test(baseHash) ||
    typeof draft !== 'string' ||
    draft.length > 4194304 ||
    Buffer.byteLength(draft) > 4194304 ||
    /\p{Cs}/u.test(draft)
  )
    fail('NATIVE_UI_SOURCE_LIMIT');
  const canonical = realpathSync(root);
  const read = (path: string, limit: number): Buffer => {
    current();
    const target = realpathSync(resolveWorkspacePath(canonical, path));
    const local = relative(canonical, target);
    if (
      isAbsolute(local) ||
      local === '..' ||
      local.startsWith('../') ||
      local.startsWith('..\\')
    )
      fail('NATIVE_UI_SOURCE_ESCAPE');
    const fd = openSync(target, 'r');
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > limit) fail('NATIVE_UI_SOURCE_LIMIT');
      const bytes = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < bytes.length) {
        current();
        const n = readSync(
          fd,
          bytes,
          count,
          Math.min(65536, bytes.length - count),
          count,
        );
        if (!n) break;
        count += n;
      }
      if (count !== stat.size) fail('NATIVE_UI_SOURCE_CHANGED');
      return bytes.subarray(0, count);
    } finally {
      closeSync(fd);
    }
  };
  const hash = (bytes: string | Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  const manifestBytes = read('scripts/runtime.json', 1048576);
  const manifest = JSON.parse(
    new TextDecoder('utf8', { fatal: true }).decode(manifestBytes),
  );
  const selected = nativeUiCatalogSelection(manifest.ui);
  if (
    manifest.version !== 'game-project/10' ||
    !['native-ui-catalog/5','native-ui-catalog/6'].includes(selected?.version ?? '')
  )
    fail('NATIVE_UI_AUTHORING_SELECTION');
  const catalogBytes = read(selected!.source, 262144);
  const catalog = JSON.parse(
    new TextDecoder('utf8', { fatal: true }).decode(catalogBytes),
  );
  if(selected!.version==='native-ui-catalog/6')nativeUiProjectCatalogHeader(catalog);
  if (
    catalog.version !== selected!.version ||
    !Array.isArray(catalog.documents) ||
    catalog.documents.length > 64 ||
    (!component &&
      catalog.documents.filter(
        (row: { source?: string }) => row?.source === source,
      ).length !== 1)
  )
    fail('NATIVE_UI_DOCUMENT_UNKNOWN');
  if (component && !source.endsWith('.ui-component.json'))
    fail('NATIVE_UI_COMPONENT_PATH');
  if (hash(read(source, 4194304)) !== baseHash)
    fail('NATIVE_UI_SOURCE_CHANGED');
  if (component === 'file' && hash(draft) !== baseHash)
    fail('NATIVE_UI_SOURCE_CHANGED');
  const entry = catalog.documents.find(
    (row: { source: string }) => row.source === source,
  );
  const parsed = JSON.parse(draft);
  if (
    !Array.isArray(parsed?.nodes) ||
    parsed.version !== 'native-ui-document/2'
  )
    fail('NATIVE_UI_AUTHORING_SELECTION');
  if (
    component &&
    (parsed.nodes.length === 0 ||
      parsed.nodes[0]?.parent !== null ||
      parsed.nodes.some(
        (node: { parent?: unknown; fixed_list?: unknown }, index: number) =>
          !node ||
          (index > 0 && node.parent === null) ||
          node.fixed_list != null,
      ))
  )
    fail('NATIVE_UI_COMPONENT_STRUCTURE');
  const state = compileNativeUiStateDocument(
    component ? 'ui:component' : entry.id,
    parsed.nodes,
    component ? [] : entry.stateBindings,
    'native-ui-document/2',
  );
  const actions = compileNativeUiActionBindings(
    parsed.nodes,
    component ? [] : entry.bindings,
    manifest.input_actions ?? {},
  );
  const protectedNodes = [
    ...new Set([...state.bindings, ...actions].map((binding) => binding.node)),
  ];
  const metadata = new Map<string, Buffer>();
  const resources = readNativeResourceCatalog(
    manifest.resource_catalog,
    manifest.version,
    (path, limit) => {
      const bytes = read(path, limit);
      metadata.set(path, bytes);
      return new TextDecoder('utf8', { fatal: true }).decode(bytes);
    },
  );
  const installed = nativeUiCompilerBackendV2(backend);
  const identity = await nativeUiBackendIdentityAsyncV2(installed, current);
  const projectFonts = selected!.version === 'native-ui-catalog/6';
  const projectSource = projectFonts ? await prepareNativeUiProjectSource(draft,hash(draft),catalog.font,resources,read,installed.imageInspectorExecutable,signal) : undefined;
  const text = projectFonts ? undefined : prepareNativeUiTextSourceV2(
    draft,
    hash(draft),
    await loadNativeUiFontAsyncV2(installed.uiFontPath, current),
  );
  const images = text ? await prepareNativeUiImagesAsyncV2(
    text.imageIds,
    resources,
    read,
    installed.imageInspectorExecutable,
    signal,
  ) : undefined;
  if ((await nativeUiBackendIdentityAsyncV2(installed, current)) !== identity)
    fail('NATIVE_UI_BACKEND_CHANGED');
  current();
  if(projectSource) for(const font of projectSource.fonts.fonts)
    if(hash(read(font.path,font.bytes+1))!==font.sha256)fail('TEXT_FONT_CHANGED');
  if (
    hash(read(source, 4194304)) !== baseHash ||
    !manifestBytes.equals(read('scripts/runtime.json', 1048576)) ||
    !catalogBytes.equals(read(selected!.source, 262144)) ||
    [...metadata].some(([path, bytes]) => !bytes.equals(read(path, 1048576)))
  )
    fail('NATIVE_UI_SOURCE_CHANGED');
  current();
  return {
    source: projectSource ?? attachNativeUiImagesV2(text!, images!),
    catalog: {source:selected!.source,version:selected!.version,document:component?null:entry.id,bindings:actions,stateBindings:state.bindings},
    resources,
    path: source,
    protectedNodes,
  };
}
