import { createHash } from 'node:crypto';
import { modelObservationFocus, type ModelObservationFocus } from './model-observation-focus.ts';
import { DEFAULT_MODEL_LIGHTING, modelObservationLighting, type ModelObservationLighting } from './model-observation-lighting.ts';
import type { ModelBuildArtifact } from './model-build.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { modelObservationReport } from './model-observation-report.ts';
import { RUNTIME_PROTOCOL_VERSION, type RuntimeAssetReference, type RuntimeRenderSnapshot, type Quaternion, type Vector3 } from '../contracts/runtime-session-protocol.ts';

export const MODEL_OBSERVATION_VERSION = 'forgepilot-model-observation/1';
export const MODEL_OBSERVATION_VIEW_NAMES = [
  'front',
  'side',
  'perspective',
  'back',
  'left-perspective',
] as const;
export type ModelObservationViewName =
  (typeof MODEL_OBSERVATION_VIEW_NAMES)[number];
export function modelObservationSelection(
  value: unknown,
): ModelObservationViewName[] {
  if (value === undefined) return ['front', 'side', 'perspective'];
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 5 ||
    new Set(value).size !== value.length ||
    value.some((name) => !MODEL_OBSERVATION_VIEW_NAMES.includes(name))
  )
    throw new ModelDocumentError(
      'MODEL_OBSERVATION_VIEWS',
      '/views',
      'Expected 1–5 distinct named model views.',
    );
  return [...value] as ModelObservationViewName[];
}

/** Pure projection: no project edits, GPU handles, windows or publication. */
export function modelObservationViews(input: {
  artifact: ModelBuildArtifact;
  asset: RuntimeAssetReference;
  expectedSourceHash: string;
  viewport: readonly [number, number];
  views?: ModelObservationViewName[];
  lighting?: ModelObservationLighting;
  focus?: ModelObservationFocus;
}) {
  const { artifact, asset, expectedSourceHash, viewport } = input;
  const lighting = modelObservationLighting(input.lighting);
  const focus = modelObservationFocus(input.focus);
  const fail = (code: string, message: string): never => {
    throw new ModelDocumentError(code, '', message);
  };
  if (
    !/^[a-f0-9]{64}$/.test(expectedSourceHash) ||
    artifact.sourceHash !== expectedSourceHash
  )
    fail(
      'MODEL_OBSERVATION_SOURCE_CONFLICT',
      'Observation requires the exact requested source revision.',
    );
  if (
    viewport.some((axis) => !Number.isInteger(axis) || axis < 64 || axis > 2048)
  )
    fail(
      'MODEL_OBSERVATION_VIEWPORT_BUDGET',
      'Each model view must be between 64 and 2048 pixels.',
    );
  if (asset.kind !== 'mesh' || !/^[a-f0-9]{64}$/.test(asset.sourceHash))
    fail(
      'MODEL_OBSERVATION_ASSET',
      'Expected a verified derived mesh reference.',
    );
  const bounds = artifact.geometry.bounds;
  if (!bounds || !artifact.geometry.meshes.length)
    fail('MODEL_OBSERVATION_EMPTY', 'No model geometry to observe.');
  const box = bounds!;
  if (
    [...box.min, ...box.max].some((value) => !Number.isFinite(value)) ||
    box.min.some((value, axis) => value > box.max[axis]!)
  )
    fail(
      'MODEL_OBSERVATION_BOUNDS',
      'Model bounds must be finite and ordered.',
    );
  const modelCenter = box.min.map(
    (value, axis) => (value + box.max[axis]!) / 2,
  ) as unknown as Vector3;
  const modelRadius = Math.max(
    0.001,
    Math.hypot(...box.min.map((value, axis) => box.max[axis]! - value)) / 2,
  );
  const center = focus?.center ?? modelCenter,
    radius = focus?.radius ?? modelRadius;
  const fov = Math.PI / 4;
  const halfAngle = Math.min(
    fov / 2,
    Math.atan((Math.tan(fov / 2) * viewport[0]) / viewport[1]),
  );
  const distance = (radius * 1.2) / Math.sin(halfAngle);
  const quality = modelObservationReport(artifact);
  if (quality.diagnostics.some((diagnostic) => diagnostic.severity === 'error'))
    fail(
      'MODEL_OBSERVATION_GEOMETRY_INVALID',
      'Cannot observe invalid geometry.',
    );
  const settings = {
    front: { yaw: 0, pitch: 0 },
    side: { yaw: Math.PI / 2, pitch: 0 },
    perspective: { yaw: Math.PI / 4, pitch: -Math.PI / 6 },
    back: { yaw: Math.PI, pitch: 0 },
    'left-perspective': { yaw: -Math.PI / 4, pitch: -Math.PI / 6 },
  };
  const views = modelObservationSelection(input.views).map((name) => ({
    name,
    ...settings[name],
  }));
  return views.map(({ name, yaw, pitch }) => {
    const rotation: Quaternion = [
      Math.cos(yaw / 2) * Math.sin(pitch / 2),
      Math.sin(yaw / 2) * Math.cos(pitch / 2),
      -Math.sin(yaw / 2) * Math.sin(pitch / 2),
      Math.cos(yaw / 2) * Math.cos(pitch / 2),
    ];
    const position: Vector3 = [
      center[0] + distance * Math.sin(yaw) * Math.cos(pitch),
      center[1] - distance * Math.sin(pitch),
      center[2] + distance * Math.cos(yaw) * Math.cos(pitch),
    ];
    const camera = {
      id: `model-view:${name}` as const,
      space: '3d' as const,
      primary: true,
      transform3d: { position, rotation, scale: [1, 1, 1] as Vector3 },
      verticalFovRadians: fov,
      near: radius * 0.01,
      far: focus
        ? distance +
          Math.hypot(...center.map((v, i) => v - modelCenter[i])) +
          modelRadius * 3
        : distance + radius * 3,
    };
    const snapshot: RuntimeRenderSnapshot = {
      protocolVersion: RUNTIME_PROTOCOL_VERSION,
      kind: 'render.snapshot',
      sessionId: 'session:model-observation',
      generation: 1,
      sequence: 1,
      tick: 0,
      payload: {
        activeSceneId: 'scene:model-observation',
        cameras: [camera],
        drawables: [
          {
            id: 'model-observation:mesh',
            objectId: artifact.modelId as `${string}:${string}`,
            space: '3d',
            primitive: 'mesh3d',
            visible: true,
            layer: 0,
            transform3d: {
              position: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            asset,
            tint: [1, 1, 1, 1],
          },
        ],
        lights: [
          {
            id: 'model-observation:light',
            objectId: 'model-observation:light',
            kind: 'directional',
            color: [...(lighting ?? DEFAULT_MODEL_LIGHTING).color, 1],
            intensity: (lighting ?? DEFAULT_MODEL_LIGHTING).intensity,
            ...(lighting?.ambientIntensity !== undefined
              ? { ambientIntensity: lighting.ambientIntensity }
              : {}),
            direction: [...(lighting ?? DEFAULT_MODEL_LIGHTING).direction],
            ...(lighting?.shadow
              ? { shadow: structuredClone(lighting.shadow) }
              : {}),
          },
        ],
        resources: [asset],
      },
    };
    const binding = {
      version: MODEL_OBSERVATION_VERSION,
      modelId: artifact.modelId,
      sourceHash: artifact.sourceHash,
      artifactHash: artifact.artifactHash,
      adapterTuple: artifact.adapterTuple,
      assetHash: asset.sourceHash,
      view: name,
      projection: 'perspective',
      viewport,
      camera,
      partIds: artifact.geometry.meshes.map((mesh) => mesh.partId),
      quality,
      ...(lighting ? { lighting } : {}),
      ...(focus ? { focus } : {}),
    };
    return {
      ...binding,
      observationId: `model-observation:${createHash('sha256').update(JSON.stringify({ binding, snapshot })).digest('hex')}`,
      snapshot,
    };
  });
}
