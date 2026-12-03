import { utf8ByteLength } from './utf8.ts';
import type { RuntimeCameraProjection } from './runtime-session-protocol.ts';

/** Detached native camera, bound to the accepted editor source/state. */
export type SceneObserverCamera = Pick<RuntimeCameraProjection,
  'id' | 'space' | 'primary' | 'transform3d' | 'worldMatrix' |
  'near' | 'far' | 'verticalFovRadians' | 'orthographicHeight'>;

export function validSceneObserverCamera(value: unknown): value is SceneObserverCamera | null {
  if (value === null) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as SceneObserverCamera;
  if (Object.keys(v).some(k => !['id', 'space', 'primary', 'transform3d', 'worldMatrix', 'near', 'far', 'verticalFovRadians', 'orthographicHeight'].includes(k)) ||
      typeof v.id !== 'string' || v.id.length < 1 || v.id.length > 4096 ||
      v.space !== '3d' || typeof v.primary !== 'boolean') return false;
  if (v.worldMatrix !== undefined) {
    const m = v.worldMatrix;
    if (!numeric(m, 16) || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) return false;
    const determinant = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
    if (!Number.isFinite(determinant) || determinant === 0) return false;
  }
  if (v.transform3d !== undefined) {
    const t = v.transform3d;
    if (!t || Object.keys(t).some(k => !['position', 'rotation', 'scale'].includes(k)) ||
        !numeric(t.position, 3) || !numeric(t.rotation, 4) || !numeric(t.scale, 3) ||
        Math.hypot(...t.rotation) === 0 || t.scale.some(n => n === 0)) return false;
  }
  if (v.worldMatrix === undefined && v.transform3d === undefined) return false;
  if (v.near !== undefined && !Number.isFinite(v.near) || v.far !== undefined && !Number.isFinite(v.far)) return false;
  const near = v.near ?? 0.1, far = v.far ?? 1000;
  if (!Number.isFinite(near) || !Number.isFinite(far) || near <= 0 || far <= near) return false;
  if (v.verticalFovRadians !== undefined && (!Number.isFinite(v.verticalFovRadians) || v.verticalFovRadians <= 0 || v.verticalFovRadians >= Math.PI)) return false;
  if (v.orthographicHeight !== undefined && (!Number.isFinite(v.orthographicHeight) || v.orthographicHeight <= 0)) return false;
  return utf8ByteLength(JSON.stringify(v)) <= 16384;
}

export type SceneRenderPreviewRequest = {
  requestId: string;
  path: string;
  expectedSourceHash: string;
};
export type SceneRenderPreview = {
  kind: 'scene-render-preview';
  requestId: string;
  path: string;
  sourceHash: string;
  snapshotHash: string;
  stateHash: string;
  width: 960;
  height: 540;
  dataUrl: string;
  selectionView: SceneSelectionView;
  observerCamera: SceneObserverCamera | null;
  /** Sent with admission and state updates; camera-only frames retain geometry. */
  selectionGeometry?: SceneSelectionGeometry;
};

export type SceneSelectionShape = {
  objectId: string;
  localBounds: readonly [readonly number[], readonly number[]];
  worldMatrix: readonly number[];
};
export type SceneSelectionGeometry = {
  version: 'scene-selection/1';
  shapes: readonly SceneSelectionShape[];
  unavailableDraws: number;
};
export type SceneSelectionView = {
  viewProjection: readonly number[];
  inverseViewProjection: readonly number[];
};
const numeric = (v: unknown, count: number): v is number[] =>
  Array.isArray(v) && v.length === count && v.every(Number.isFinite);
export function validSceneSelectionView(v: unknown): v is SceneSelectionView {
  if (!v || typeof v !== 'object') return false;
  const x = v as SceneSelectionView;
  return numeric(x.viewProjection, 16) && numeric(x.inverseViewProjection, 16);
}
export function validSceneSelectionGeometry(
  v: unknown,
): v is SceneSelectionGeometry {
  if (!v || typeof v !== 'object') return false;
  const x = v as SceneSelectionGeometry;
  return (
    x.version === 'scene-selection/1' &&
    Number.isSafeInteger(x.unavailableDraws) &&
    x.unavailableDraws >= 0 &&
    Array.isArray(x.shapes) &&
    x.shapes.length <= 32768 &&
    x.shapes.every(
      (s) =>
        s &&
        typeof s.objectId === 'string' &&
        s.objectId.length > 0 &&
        s.objectId.length <= 4096 &&
        numeric(s.worldMatrix, 16) &&
        s.worldMatrix[3] === 0 &&
        s.worldMatrix[7] === 0 &&
        s.worldMatrix[11] === 0 &&
        s.worldMatrix[15] === 1 &&
        Array.isArray(s.localBounds) &&
        s.localBounds.length === 2 &&
        numeric(s.localBounds[0], 3) &&
        numeric(s.localBounds[1], 3) &&
        s.localBounds[0].every(
          (n: number, i: number) => n <= s.localBounds[1][i],
        ),
    )
  );
}
export type SceneRenderViewRequest = {
  previewId: string;
  expectedSourceHash: string;
  requestId: string;
  sequence: number;
  worldMatrix: readonly number[] | null;
};
export type SceneRenderRetired = {
  previewId: string;
  sourceHash: string;
  error?: string;
};

export function validSceneRenderRequest(
  v: unknown,
): v is SceneRenderPreviewRequest {
  if (!v || typeof v !== 'object') return false;
  const x = v as SceneRenderPreviewRequest;
  return (
    typeof x.requestId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/u.test(x.requestId) &&
    typeof x.expectedSourceHash === 'string' &&
    /^[a-f0-9]{64}$/u.test(x.expectedSourceHash) &&
    typeof x.path === 'string' &&
    x.path.length <= 1024 &&
    !/[\\:\p{Cc}]/u.test(x.path) &&
    x.path.split('/').every((p) => !!p && p !== '.' && p !== '..') &&
    /\.(game|scene)\.json$/u.test(x.path)
  );
}

export type ScenePickControl = {
  requestId: string;
  sequence: number;
  frameSequence: number;
  point: readonly [number, number];
};
export type ScenePickRequest = ScenePickControl & {
  previewId: string;
  expectedSourceHash: string;
};
export type ScenePickHit = {
  objectId: string | null;
  unavailableDraws: number;
  trianglesTested: number;
  queryMs: number;
};
export type ScenePickResult = ScenePickHit & {
  requestId: string;
  path: string;
  sourceHash: string;
  snapshotHash: string;
  stateHash: string;
  frameSequence: number;
};
export function validScenePickControl(v: unknown): v is ScenePickControl {
  if (!v || typeof v !== 'object') return false;
  const x = v as ScenePickControl;
  return (
    Object.keys(x).every((k) =>
      ['requestId', 'sequence', 'frameSequence', 'point'].includes(k),
    ) &&
    typeof x.requestId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/u.test(x.requestId) &&
    Number.isSafeInteger(x.sequence) &&
    x.sequence > 0 &&
    Number.isSafeInteger(x.frameSequence) &&
    x.frameSequence >= 0 &&
    x.frameSequence < x.sequence &&
    numeric(x.point, 2) &&
    x.point[0] >= 0 &&
    x.point[0] <= 960 &&
    x.point[1] >= 0 &&
    x.point[1] <= 540
  );
}
export function validScenePickHit(v: unknown): v is ScenePickHit {
  if (!v || typeof v !== 'object') return false;
  const x = v as ScenePickHit;
  return (
    (x.objectId === null ||
      (typeof x.objectId === 'string' &&
        x.objectId.length > 0 &&
        x.objectId.length <= 4096)) &&
    Number.isSafeInteger(x.unavailableDraws) &&
    x.unavailableDraws >= 0 &&
    Number.isSafeInteger(x.trianglesTested) &&
    x.trianglesTested >= 0 &&
    Number.isFinite(x.queryMs) &&
    x.queryMs >= 0
  );
}

/** Local authored transform values; never native/GPU storage handles. */
export type SceneTransformEdit = {
  objectId: string;
  tool: 'move' | 'rotate' | 'scale';
  delta: { x: number; y: number; z: number };
};
export function validSceneTransformEdit(
  value: unknown,
): value is SceneTransformEdit {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as SceneTransformEdit;
  return (
    Object.keys(v).length === 3 &&
    Object.keys(v).every((k) => ['objectId', 'tool', 'delta'].includes(k)) &&
    typeof v.objectId === 'string' &&
    v.objectId.length > 0 &&
    v.objectId.length <= 4096 &&
    ['move', 'rotate', 'scale'].includes(v.tool) &&
    !!v.delta &&
    typeof v.delta === 'object' &&
    !Array.isArray(v.delta) &&
    Object.keys(v.delta).length === 3 &&
    Object.keys(v.delta).every((k) => ['x', 'y', 'z'].includes(k)) &&
    [v.delta.x, v.delta.y, v.delta.z].every(Number.isFinite)
  );
}

export type SceneTransformControl = {
  requestId: string;
  sequence: number;
  edit: SceneTransformEdit | null;
};
export type SceneTransformRequest = SceneTransformControl & {
  previewId: string;
  expectedSourceHash: string;
};
export function validSceneTransformControl(
  value: unknown,
): value is SceneTransformControl {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as SceneTransformControl;
  return (
    Object.keys(v).length === 3 &&
    Object.keys(v).every((k) =>
      ['requestId', 'sequence', 'edit'].includes(k),
    ) &&
    typeof v.requestId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/u.test(v.requestId) &&
    Number.isSafeInteger(v.sequence) &&
    v.sequence > 0 &&
    (v.edit === null || validSceneTransformEdit(v.edit))
  );
}

export type SceneSourceControl = {
  requestId: string;
  sequence: number;
  expectedSourceHash: string;
  nextSourceHash: string;
};
export type SceneSourceRequest = SceneSourceControl & { previewId:string };
export type SceneSourceResult =
  | { kind:'source-adopted'; image:SceneRenderPreview; reusedFrame:boolean }
  | { kind:'source-readmission'; requestId:string; path:string; previousSourceHash:string; sourceHash:string };
export function validSceneSourceControl(value:unknown):value is SceneSourceControl {
  if(!value || typeof value!=='object' || Array.isArray(value))return false;
  const v=value as SceneSourceControl;
  return Object.keys(v).length===4 && Object.keys(v).every(k=>['requestId','sequence','expectedSourceHash','nextSourceHash'].includes(k)) &&
    typeof v.requestId==='string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(v.requestId) &&
    Number.isSafeInteger(v.sequence) && v.sequence>0 &&
    typeof v.expectedSourceHash==='string' && /^[a-f0-9]{64}$/u.test(v.expectedSourceHash) &&
    typeof v.nextSourceHash==='string' && /^[a-f0-9]{64}$/u.test(v.nextSourceHash);
}
