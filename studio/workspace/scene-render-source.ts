import { SceneAuthoringService } from './scene-authoring-service.ts';
import {
  validSceneTransformEdit,
  type SceneTransformEdit,
} from '../contracts/scene-render-preview.ts';
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import { ProjectError } from '../contracts/project.ts';
import { SceneResourceContextReader } from './scene-resource-context.ts';
import { sceneResourceRenderSelection } from '../contracts/scene-resource-context.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { compileNativeSceneSource } from '../compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../presentation/player-preflight.ts';
import type { SceneRenderPreviewRequest } from '../contracts/scene-render-preview.ts';
export type SceneRenderPreviewInput = SceneRenderPreviewRequest & {
  kind: 'scene-render-preview';
  projectRoot: string;
  inspectorExecutable: string;
  /** Trusted host tool path; Windows worker admission requires it explicitly. */
  computeGuardExecutable?: string;
  /** Trusted installed UI backend; never accepted from scene or project content. */
  uiFontPath?: string;
  /** Host-owned private scratch; reclaimed after worker/process-tree retirement. */
  outputDirectory: string;
};

const hash = (v: Uint8Array | string) =>
  createHash('sha256').update(v).digest('hex');
const fail = (code: string, message: string) =>
  new ProjectError('SCENE_RENDER_PREVIEW_' + code, message);

/** Fixed admitted source and its version checks, owned by the retained native GPU view. */
export async function prepareSceneRenderSource(
  input: SceneRenderPreviewInput,
  signal: AbortSignal,
  reportProgress = true,
) {
  const check = () => {
    if (signal.aborted) throw fail('CANCELLED', '场景画面预览已取消。');
  };
  check();
  if(reportProgress)process.send?.({ type: 'progress', phase: 'reading' });
  const reader = new SceneResourceContextReader();
  const context = await reader.read(
    input.projectRoot,
    input.path,
    () => !signal.aborted,
  );
  if (
    context.state !== 'BOUND' ||
    sceneResourceRenderSelection(context)?.version !== 'native-scene-render/1'
  )
    throw fail('UNBOUND', '场景没有选择原生渲染运行契约。');
  if (context.source.rawSha256 !== input.expectedSourceHash)
    throw fail('STALE', '场景已变化，请刷新画面。');
  assertModelTransactionPaths(input.projectRoot, [input.path]);
  const source = await open(join(input.projectRoot, input.path), 'r');
  let bytes: Buffer;
  try {
    const info = await source.stat();
    if (!info.isFile() || info.size > 16 * 1024 * 1024)
      throw fail('BUDGET', '场景源超过16MiB。');
    bytes = Buffer.alloc(info.size + 1);
    let count = 0;
    for (;;) {
      check();
      const r = await source.read(bytes, count, bytes.length - count, null);
      if (!r.bytesRead) break;
      count += r.bytesRead;
      if (count === bytes.length) throw fail('STALE', '场景读取时发生变化。');
    }
    bytes = bytes.subarray(0, count);
    if (hash(bytes) !== input.expectedSourceHash)
      throw fail('STALE', '场景读取时发生变化。');
  } finally {
    await source.close();
  }
  check();
  const scene = JSON.parse(bytes.toString('utf8')) as SceneDocument;
  if (scene.space !== '3d' && scene.space !== 'mixed')
    throw fail('SPACE', '引擎画面需要3D场景。');
  const compile = (content: string) => compileNativeSceneSource(
    input.projectRoot,
    context.manifest!,
    { path: input.path, expectedSourceHash: input.expectedSourceHash, content },
    validatePlayerPresentation,
    { imageInspectorExecutable: input.inspectorExecutable, ...(input.uiFontPath ? { uiFontPath: input.uiFontPath } : {}) },
  );
  const sourceEnvelope = (compiled: ReturnType<typeof compile>) => {
    const value = JSON.stringify({ version: 'scene-preview-source/1', owner: input.requestId,
      native: compiled.runtime.native, scene: compiled.scene });
    if (Buffer.byteLength(value) > 64 * 1024 * 1024)
      throw fail('BUDGET', '原生场景源超过64MiB。');
    return value;
  };
  const compiled = compile(bytes.toString('utf8'));
  const snapshot = sourceEnvelope(compiled);
  const authoring = new SceneAuthoringService(input.projectRoot);
  // Every file actually read by the ordinary compiler is retained as a hash,
  // including scripts, schemas, controllers, UI and resources. Only the selected
  // scene differs across transform/rebase; native fixed-payload admission remains.
  const identity = (prepared: ReturnType<typeof compile>) => hash(JSON.stringify({
    ...context,
    source: { path: context.source.path, sceneId: context.source.sceneId },
    dependencies: context.dependencies.filter(dependency => dependency.path !== input.path),
    sourceDependencies: prepared.dependencies.filter(dependency => dependency.path !== input.path),
    backendIdentity: prepared.backendIdentity,
  }));
  const resourceIdentity = identity(compiled);
  return {
    snapshot,
    resourceIdentity,
    /** Candidate only. The existing semantic commit remains the only file writer. */
    transform(edit: SceneTransformEdit | null) {
      check();
      if (edit === null) return snapshot;
      if (!validSceneTransformEdit(edit))
        throw fail('INPUT', '无效场景变换候选。');
      const object = scene.objects.find((o) => o.id === edit.objectId);
      if (
        !object ||
        object.locked ||
        object.enabled === false ||
        !object.components.some(
          (c) => c.type === 'core:transform3d' && c.enabled !== false,
        )
      )
        throw fail(
          'TRANSFORM_UNAVAILABLE',
          '对象没有可编辑的3D变换，或已锁定/禁用。',
        );
      const mutation = authoring.mutate(`scene.transform.${edit.tool}`, {
        scene: input.path,
        objectId: edit.objectId,
        delta: edit.delta,
        expectedSourceHash: input.expectedSourceHash,
      });
      const candidateSource = mutation.after.find(
        (f) => f.path === input.path,
      )?.content;
      if (
        !candidateSource ||
        Buffer.byteLength(candidateSource) > 16 * 1024 * 1024
      )
        throw fail('BUDGET', '场景变换候选超过源预算。');
      const candidate = compile(candidateSource);
      if (identity(candidate) !== resourceIdentity)
        throw fail('STALE', '变换期间编译依赖发生变化。');
      const projected = sourceEnvelope(candidate);
      check();
      return projected;
    },
    assertCurrent: async () => {
      check();
      const after = await reader.read(
        input.projectRoot,
        input.path,
        () => !signal.aborted,
      );
      if (JSON.stringify(context) !== JSON.stringify(after))
        throw fail('STALE', '场景或资源版本在预览中变化。');
      compiled.assertCurrent();
      check();
    },
  };
}
