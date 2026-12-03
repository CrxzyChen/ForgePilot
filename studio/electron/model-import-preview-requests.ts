import type { AnimationQueryRequest, AnimationQueryProgress } from '../contracts/commands/animation-queries.ts';
import { parseAnimationBoneLodBinding } from '../resource-validation/animation-bone-lod-binding.ts';
import { ANIMATION_BACKGROUND_COMMANDS } from '../animation/animation-background-commands.ts';
import { parseAnimationNodeMachineBinding } from '../resource-validation/animation-node-machine-binding-parser.js';
import { parseAnimationLodBinding } from '../resource-validation/animation-lod-binding.ts';
import type { AnimationResourcePreviewInput } from '../animation/animation-resource-preview.ts';
import {copyNativeControllerResourceCatalog} from '../resource-validation/native-controller-render.ts';
import { parseAnimationConstraintBinding } from '../resource-validation/animation-constraint-binding.ts';
import { parseSceneAnimationMorphBinding } from '../resource-validation/animation-morph-retarget-binding.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationNodeBinding } from '../resource-validation/animation-node-binding-parser.js';
import { parseAnimationNodeLayerBinding } from '../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { createHash } from 'node:crypto';
import { modelImportSettings } from '../model/model-import-settings.ts';
import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';

export type ModelImportPreviewRequest = {
  requestId: string;
  importId: string;
  expectedDescriptorHash: string;
};
export type ModelImportPreviewProgress = ModelImportPreviewRequest & {
  phase: 'reading' | 'building';
};
export type ModelImportPreview = Awaited<
  ReturnType<StudioCommandRegistry['readImportedModelPreview']>
>;
type Owner = Pick<StudioCommandRegistry, 'readImportedModelPreview'>;
export type AnimationImportInspectionRequest = {
  requestId: string;
  source: Record<string, unknown>;
};
export type AnimationResourcePreviewRequest = Omit<
  AnimationResourcePreviewInput,
  'kind' | 'projectRoot' | 'inspectorExecutable' | 'uiFontPath'
>;
export type AnimationResourcePreview = Awaited<
  ReturnType<StudioCommandRegistry['readAnimationResourcePreview']>
>;
type AnimationResourceOwner = Pick<
  StudioCommandRegistry,
  'readAnimationResourcePreview'
>;
type ResourceOwner = Pick<StudioCommandRegistry, 'readModelResourcePreview'>;
export type ModelResourcePreviewRequest = {
  requestId: string;
  resourceId: string;
  expectedArtifactHash: string;
};
export type ModelResourcePreview = Awaited<
  ReturnType<ResourceOwner['readModelResourcePreview']>
>;
export type ModelResourcePreviewProgress = ModelResourcePreviewRequest & {
  phase: 'reading' | 'building';
};
type InspectionOwner = Pick<StudioCommandRegistry, 'inspectImportedModel'>;
type ReimportOwner = Pick<
  StudioCommandRegistry,
  'previewImportedReimport' | 'readText'
>;
export type ModelImportReimport = Awaited<
  ReturnType<ReimportOwner['previewImportedReimport']>
>;
export type ModelImportReimportRequest = {
  requestId: string;
  source: {
    importId: string;
    expectedDescriptorHash: string;
    sourceRef?: string;
    sourcePath?: string;
    files?: string[];
    missingNormals?: 'reject' | 'generate-flat';
    objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
    materialPolicy?: 'strict' | 'base-color-only';
    resolutions?: { previousId: string; sourceKey: string }[];
  };
};
type SelectionOwner = Pick<StudioCommandRegistry, 'inspectSelectedModel'>;
export type ModelImportSelectionRequest = {
  requestId: string;
  importId: string;
  modelId: string;
  resourceId: string;
  missingNormals?: 'reject' | 'generate-flat';
  objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
  materialPolicy?: 'strict' | 'base-color-only';
};
export type ModelImportSelection = Awaited<
  ReturnType<SelectionOwner['inspectSelectedModel']>
>;
export type ModelImportInspection = Awaited<
  ReturnType<InspectionOwner['inspectImportedModel']>
>;
export type ModelImportInspectionRequest = {
  requestId: string;
  source: {
    importId: string;
    modelId: string;
    resourceId: string;
    sourcePath: string;
    files: string[];
    missingNormals?: 'reject' | 'generate-flat';
    objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
    materialPolicy?: 'strict' | 'base-color-only';
  };
};
export type ModelImportInspectionProgress = {
  requestId: string;
  phase: 'reading' | 'building';
};
function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_PREVIEW_REQUEST',
    '/preview',
    message,
  );
}
function validId(value: unknown) {
  return (
    typeof value === 'string' &&
    value.length <= 4096 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value)
  );
}

/** A request belongs to the exact workspace instance that accepted it. */
export class ModelImportPreviewRequests {
  async animationQuery(
    owner: Pick<StudioCommandRegistry, 'executeAsync'>,
    input: AnimationQueryRequest,
    isCurrent: () => boolean,
    progress: (value: AnimationQueryProgress) => void,
  ) {
    if (
      !input ||
      Object.keys(input).some(
        (k) => !['requestId', 'command', 'input'].includes(k),
      ) ||
      !(ANIMATION_BACKGROUND_COMMANDS as readonly string[]).includes(
        input.command,
      ) ||
      !input.input ||
      typeof input.input !== 'object' ||
      Array.isArray(input.input)
    )
      fail('Invalid animation query request.');
    const args = structuredClone(input.input);
    return this.runOwned(owner, input.requestId, isCurrent, (signal) =>
      owner.executeAsync(input.command, args, {
        signal,
        onObservationProgress: (message) => {
          if (!signal.aborted && isCurrent())
            progress({ requestId: input.requestId, message });
        },
      }),
    );
  }
  async animationInspect(
    owner: Pick<StudioCommandRegistry, 'executeAsync'>,
    input: AnimationImportInspectionRequest,
    isCurrent: () => boolean,
  ) {
    if (
      !input ||
      Object.keys(input).some(
        (key) => !['requestId', 'source'].includes(key),
      ) ||
      !input.source ||
      typeof input.source !== 'object' ||
      Array.isArray(input.source)
    )
      fail('Invalid animation inspection request.');
    const source = structuredClone(input.source);
    return this.runOwned(owner, input.requestId, isCurrent, (signal) =>
      owner.executeAsync('animation.import.inspect', source, { signal }),
    );
  }
  async reimport(
    owner: ReimportOwner,
    input: ModelImportReimportRequest,
    isCurrent: () => boolean,
    progress: (event: ModelImportInspectionProgress) => void,
  ): Promise<ModelImportReimport> {
    const source = input?.source;
    const sha = (value: unknown) =>
      typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
    const path = (value: unknown) =>
      typeof value === 'string' && value.length > 0 && value.length <= 4096;
    if (
      !input ||
      Object.keys(input).some(
        (key) => !['requestId', 'source'].includes(key),
      ) ||
      !source ||
      typeof source !== 'object' ||
      Array.isArray(source) ||
      Object.keys(source).some(
        (key) =>
          ![
            'importId',
            'expectedDescriptorHash',
            'sourceRef',
            'sourcePath',
            'files',
            'missingNormals',
            'objSettings',
            'materialPolicy',
            'resolutions',
          ].includes(key),
      ) ||
      !validId(source.importId) ||
      !sha(source.expectedDescriptorHash)
    )
      fail('Invalid reimport request.');
    if (source.sourceRef !== undefined) {
      if (
        typeof source.sourceRef !== 'string' ||
        !/^model-input:[a-f0-9]{64}$/u.test(source.sourceRef) ||
        source.sourcePath !== undefined ||
        source.files !== undefined
      )
        fail('Use one immutable source reference or selected project files.');
    } else if (
      !path(source.sourcePath) ||
      !Array.isArray(source.files) ||
      !source.files.length ||
      source.files.length > 256 ||
      source.files.some((file) => !path(file)) ||
      new Set(source.files).size !== source.files.length ||
      !source.files.includes(source.sourcePath!)
    )
      fail('Invalid reimport source files.');
    if (
      source.resolutions !== undefined &&
      (!Array.isArray(source.resolutions) ||
        source.resolutions.length > 266 ||
        source.resolutions.some(
          (item) =>
            !item ||
            typeof item !== 'object' ||
            Array.isArray(item) ||
            Object.keys(item).some(
              (key) => !['previousId', 'sourceKey'].includes(key),
            ) ||
            !validId(item.previousId) ||
            !sha(item.sourceKey),
        ))
    )
      fail('Invalid reimport identity resolutions.');
    // Absent settings inherit the persisted import settings in the service.
    modelImportSettings(
      source.objSettings ? 'request.obj' : 'request.gltf',
      source,
    );
    const selected = structuredClone(source),
      requestId = input.requestId;
    return this.runOwned(owner, requestId, isCurrent, async (signal) => {
      const result = await owner.previewImportedReimport(requestId, selected, {
        signal,
        onProgress: (phase) => {
          if (!signal.aborted && isCurrent()) progress({ requestId, phase });
        },
      });
      if (signal.aborted || !isCurrent())
        fail('Reimport cancelled or workspace changed.');
      const descriptor = `models/imports/${createHash('sha256').update(selected.importId).digest('hex')}/model.import.json`;
      if (owner.readText(descriptor).hash !== selected.expectedDescriptorHash)
        fail('Import changed during reimport preview.');
      return result;
    });
  }
  async animationResource(
    owner: AnimationResourceOwner,
    input: AnimationResourcePreviewRequest,
    isCurrent: () => boolean,
  ): Promise<AnimationResourcePreview> {
    if (
      !input ||
      Object.keys(input).some(
        (key) =>
          ![
            'requestId',
            'resourceId',
            'expectedArtifactHash',
            'expectedSourceHash',
            'binding',
            'constraints',
            'morph',
            'animationLod',
            'boneLod',
            'controller',
          ].includes(key),
      ) ||
      !validId(input.resourceId) ||
      typeof input.expectedArtifactHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(input.expectedArtifactHash) ||
      typeof input.expectedSourceHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(input.expectedSourceHash) ||
      !((input.binding as { schemaVersion?: unknown } | undefined)
        ?.schemaVersion === '1.2.0'
        ? parseAnimationLayerBinding(input.binding)
        : (input.binding as { schemaVersion?: string })?.schemaVersion ===
            '1.6.0'
          ? parseAnimationNodeLayerBinding(input.binding)
          : (input.binding as { schemaVersion?: string })?.schemaVersion ===
              '1.7.0'
            ? parseAnimationNodeMachineBinding(input.binding)
            : (input.binding as { schemaVersion?: string })?.schemaVersion ===
                '1.5.0'
              ? parseAnimationNodeBinding(input.binding)
              : parseAnimationSceneBinding(input.binding))
    )
      fail('Invalid animation resource request.');
    if (input.constraints !== undefined)
      parseAnimationConstraintBinding(input.constraints);
    if (input.morph !== undefined) parseSceneAnimationMorphBinding(input.morph);
    if (input.boneLod !== undefined)
      parseAnimationBoneLodBinding(input.boneLod);
    if (input.animationLod !== undefined)
      parseAnimationLodBinding(input.animationLod);
    if (input.controller !== undefined) {
      copyNativeControllerResourceCatalog(input.controller);
      if ((input.binding as {schemaVersion?:unknown})?.schemaVersion !== '1.9.0'
        || input.constraints || input.morph || input.animationLod || input.boneLod)
        fail('Controller preview requires the explicit selected geometry carrier.');
    }
    const request = structuredClone(input);
    return this.runOwned(
      owner,
      request.requestId,
      isCurrent,
      (signal) => owner.readAnimationResourcePreview(request, { signal }),
      true,
    );
  }
  async resource(
    owner: ResourceOwner,
    input: ModelResourcePreviewRequest,
    isCurrent: () => boolean,
    progress: (event: ModelResourcePreviewProgress) => void,
  ): Promise<ModelResourcePreview> {
    if (
      !input ||
      Object.keys(input).some(
        (key) =>
          !['requestId', 'resourceId', 'expectedArtifactHash'].includes(key),
      ) ||
      !validId(input.resourceId) ||
      typeof input.expectedArtifactHash !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(input.expectedArtifactHash)
    )
      fail('Invalid resource preview request.');
    const request = { ...input };
    return this.runOwned(
      owner,
      request.requestId,
      isCurrent,
      (signal) =>
        owner.readModelResourcePreview(
          request.requestId,
          request.resourceId,
          request.expectedArtifactHash,
          {
            signal,
            onProgress: (phase) => {
              if (!signal.aborted && isCurrent())
                progress({ ...request, phase });
            },
          },
        ),
      true,
    );
  }
  private activeCount = 0;
  private retiredOwners = new WeakSet<object>();
  private slotWaiters = new Set<() => void>();
  private selecting = false;
  private pending = new Map<
    string,
    { owner: object; controller: AbortController; closed: Promise<void> }
  >();
  async run(
    owner: Owner,
    input: ModelImportPreviewRequest,
    isCurrent: () => boolean,
    progress: (event: ModelImportPreviewProgress) => void,
  ): Promise<ModelImportPreview> {
    if (
      !input ||
      Object.keys(input).some(
        (key) =>
          !['requestId', 'importId', 'expectedDescriptorHash'].includes(key),
      ) ||
      typeof input.requestId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/u.test(input.requestId) ||
      typeof input.importId !== 'string' ||
      input.importId.length > 4096 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(input.importId) ||
      typeof input.expectedDescriptorHash !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(input.expectedDescriptorHash)
    )
      fail('Invalid preview request.');
    const request = { ...input };
    return this.runOwned(owner, request.requestId, isCurrent, (signal) =>
      owner.readImportedModelPreview(
        request.importId,
        request.expectedDescriptorHash,
        {
          signal,
          onProgress: (phase) => {
            if (!signal.aborted && isCurrent()) progress({ ...request, phase });
          },
        },
      ),
    );
  }
  async inspect(
    owner: InspectionOwner,
    input: ModelImportInspectionRequest,
    isCurrent: () => boolean,
    progress: (event: ModelImportInspectionProgress) => void,
  ): Promise<ModelImportInspection> {
    const source = input?.source;
    if (
      !input ||
      Object.keys(input).some(
        (key) => !['requestId', 'source'].includes(key),
      ) ||
      !source ||
      typeof source !== 'object' ||
      Array.isArray(source) ||
      Object.keys(source).some(
        (key) =>
          ![
            'importId',
            'modelId',
            'resourceId',
            'sourcePath',
            'files',
            'missingNormals',
            'objSettings',
            'materialPolicy',
          ].includes(key),
      ) ||
      !validId(source.importId) ||
      !validId(source.modelId) ||
      !validId(source.resourceId) ||
      typeof source.sourcePath !== 'string' ||
      !source.sourcePath.length ||
      source.sourcePath.length > 4096 ||
      !Array.isArray(source.files) ||
      !source.files.length ||
      source.files.length > 256 ||
      source.files.some(
        (path) =>
          typeof path !== 'string' || !path.length || path.length > 4096,
      ) ||
      new Set(source.files).size !== source.files.length ||
      !source.files.includes(source.sourcePath)
    )
      fail('Invalid inspection request.');
    const requestId = input.requestId;
    const checked = modelImportSettings(source.sourcePath, source).settings;
    const selected = {
      ...source,
      files: [...source.files],
      ...(source.missingNormals !== undefined
        ? { missingNormals: checked.missingNormals }
        : {}),
      ...(checked.objSettings ? { objSettings: checked.objSettings } : {}),
    };
    return this.runOwned(owner, requestId, isCurrent, (signal) =>
      owner.inspectImportedModel(requestId, selected, {
        signal,
        onProgress: (phase) => {
          if (!signal.aborted && isCurrent()) progress({ requestId, phase });
        },
      }),
    );
  }
  async select(
    owner: SelectionOwner,
    input: ModelImportSelectionRequest,
    isCurrent: () => boolean,
    choose: () => Promise<string | null>,
    progress: (event: ModelImportInspectionProgress) => void,
  ): Promise<ModelImportSelection | null> {
    if (
      !input ||
      Object.keys(input).some(
        (key) =>
          ![
            'requestId',
            'importId',
            'modelId',
            'resourceId',
            'missingNormals',
            'objSettings',
            'materialPolicy',
          ].includes(key),
      ) ||
      !validId(input.importId) ||
      !validId(input.modelId) ||
      !validId(input.resourceId)
    )
      fail('Invalid selection request.');
    const checked = modelImportSettings(
      input.objSettings ? 'selection.obj' : 'selection.gltf',
      input,
    ).settings;
    const request = {
      ...input,
      ...(checked.objSettings ? { objSettings: checked.objSettings } : {}),
    };
    return this.runOwned(
      owner,
      request.requestId,
      isCurrent,
      async (signal) => {
        if (this.selecting) fail('A file selection is already active.');
        this.selecting = true;
        let selectedFile: string | null;
        try {
          selectedFile = await choose();
        } finally {
          this.selecting = false;
        }
        if (signal.aborted || !isCurrent())
          fail('Selection cancelled or workspace changed.');
        if (!selectedFile) return null;
        return owner.inspectSelectedModel(
          request.requestId,
          selectedFile,
          {
            importId: request.importId,
            modelId: request.modelId,
            resourceId: request.resourceId,
            ...(checked.materialPolicy !== undefined
              ? { materialPolicy: checked.materialPolicy }
              : {}),
            ...(request.missingNormals !== undefined
              ? { missingNormals: checked.missingNormals }
              : {}),
            ...(/\.obj$/iu.test(selectedFile)
              ? { objSettings: request.objSettings }
              : {}),
          },
          {
            signal,
            onProgress: (phase) => {
              if (!signal.aborted && isCurrent())
                progress({ requestId: request.requestId, phase });
            },
          },
        );
      },
    );
  }
  /** Main-process preparation only; shares workspace cancellation and concurrency limits. */
  async prepareChange<T>(
    owner: object,
    requestId: string,
    isCurrent: () => boolean,
    prepare: (signal: AbortSignal) => Promise<T>,
    waitForSlotMs?: number,
  ): Promise<T> {
    if (waitForSlotMs !== undefined && (!Number.isSafeInteger(waitForSlotMs) || waitForSlotMs < 1 || waitForSlotMs > 45000)) fail('Invalid preview admission deadline.');
    return this.runOwned(owner, requestId, isCurrent, prepare, waitForSlotMs ?? false);
  }

  private async runOwned<T>(
    owner: object,
    requestId: string,
    isCurrent: () => boolean,
    run: (signal: AbortSignal) => Promise<T>,
    queue: boolean | number = false,
  ): Promise<T> {
    if (
      typeof requestId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/u.test(requestId)
    )
      fail('Invalid request identity.');
    if (this.pending.has(requestId)) fail('Preview request is already active.');
    if (!queue && this.pending.size >= 2)
      fail('Two preview requests are already active.');
    if (this.pending.size >= 16) fail('Preview resource queue is full.');
    if (this.retiredOwners.has(owner) || !isCurrent()) fail('Workspace changed before preview.');
    let release!: () => void;
    const closed = new Promise<void>(resolve => { release = resolve; });
    const entry = { owner, controller: new AbortController(), closed };
    this.pending.set(requestId, entry);
    let acquired = false, timedOut = false;
    const admissionTimer = typeof queue === 'number' ? setTimeout(()=>{timedOut=true;entry.controller.abort();},queue) : undefined;
    try {
      while (this.activeCount >= 2 && !entry.controller.signal.aborted) {
        await new Promise<void>((resolve) => {
          const wake = () => {
            this.slotWaiters.delete(wake);
            entry.controller.signal.removeEventListener('abort', wake);
            resolve();
          };
          this.slotWaiters.add(wake);
          entry.controller.signal.addEventListener('abort', wake, {
            once: true,
          });
        });
      }
      if (admissionTimer) clearTimeout(admissionTimer);
      if (timedOut) fail('Preview admission timed out.');
      if (entry.controller.signal.aborted || !isCurrent())
        fail('Preview cancelled or workspace changed.');
      this.activeCount++;
      acquired = true;
      const result = await run(entry.controller.signal);
      if (entry.controller.signal.aborted || !isCurrent())
        fail('Preview cancelled or workspace changed.');
      return result;
    } finally {
      if (admissionTimer) clearTimeout(admissionTimer);
      this.pending.delete(requestId);
      if (acquired) this.activeCount--;
      for (const wake of this.slotWaiters) wake();
      release();
    }
  }
  cancel(owner: object, requestId: string) {
    const entry = this.pending.get(requestId);
    if (!entry || entry.owner !== owner) return false;
    entry.controller.abort();
    return true;
  }
  /** Close admission first, cancel only this workspace, then await domain cleanup. */
  async retire(owner: object) {
    this.retiredOwners.add(owner);
    const entries = [...this.pending.values()].filter(entry => entry.owner === owner);
    for (const entry of entries) entry.controller.abort();
    await Promise.all(entries.map(entry => entry.closed));
  }
}
