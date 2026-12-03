import type { StudioDesktopApi } from '../contracts.ts';
import {
  validScenePickHit,
  validSceneSelectionGeometry,
  validSceneSelectionView,
  validSceneObserverCamera,
  type SceneRenderPreview,
  type SceneSelectionGeometry,
  type SceneTransformEdit,
} from '../../contracts/scene-render-preview.ts';
import { TransientPreviewQueue } from '../../model/transient-preview-queue.ts';

type Api = Pick<
  StudioDesktopApi['workspace'],
  | 'sceneRenderPreview'
  | 'sceneRenderView'
  | 'sceneRenderTransform'
  | 'sceneRenderSource'
  | 'sceneRenderPick'
  | 'modelResourcePreviewCancel'
  | 'onSceneRenderRetired'
>;
export type NativeScenePreviewState = {
  status:
    | 'loading'
    | 'ready'
    | 'updating'
    | 'picking'
    | 'committing'
    | 'revalidating'
    | 'error'
    | 'cancelled';
  result?: SceneRenderPreview;
  geometry?: SceneSelectionGeometry;
  sequence: number;
  transforming: boolean;
  error?: string;
  pickNote?: string;
};
type Work = (
  | { kind: 'view'; matrix: number[] | null }
  | {
      kind: 'transform';
      edit: SceneTransformEdit | null;
      finish?: 'commit' | 'cancel';
    }
  | { kind: 'source'; sourceHash: string }
) & { revision: number };
type Frame = {
  work: Work;
  sequence: number;
  image?: SceneRenderPreview;
  readmission?: string;
};
const checkImage = (
  image: SceneRenderPreview,
  id: string,
  path: string,
  source: string,
  geometry: boolean,
  snapshot?: string,
) => {
  if (
    image.kind !== 'scene-render-preview' ||
    image.requestId !== id ||
    image.path !== path ||
    image.sourceHash !== source ||
    image.width !== 960 ||
    image.height !== 540 ||
    !/^[a-f0-9]{64}$/u.test(image.snapshotHash) ||
    !/^[a-f0-9]{64}$/u.test(image.stateHash) ||
    (snapshot !== undefined && image.snapshotHash !== snapshot) ||
    !validSceneSelectionView(image.selectionView) ||
    !validSceneObserverCamera(image.observerCamera) ||
    (geometry
      ? !validSceneSelectionGeometry(image.selectionGeometry)
      : image.selectionGeometry !== undefined) ||
    typeof image.dataUrl !== 'string' ||
    !image.dataUrl.startsWith('data:image/png;base64,') ||
    image.dataUrl.length > 6 * 1024 * 1024
  )
    throw Error('场景画面版本或协议无效。');
  return image;
};

/** Window-side ownership of one source/version stream. React owns pointer
 * geometry; this owner replaces its former IPC/queue/lifetime orchestration. */
export class NativeScenePreviewOwner {
  state: NativeScenePreviewState = {
    status: 'loading',
    sequence: 0,
    transforming: false,
  };
  private api: Api;
  private root: string;
  private path: string;
  private publish: (state: NativeScenePreviewState) => void;
  private choose: (id: string | null, additive: boolean) => void;
  private known: (id: string) => boolean;
  private commit: (
    edit: SceneTransformEdit,
    sourceHash: string,
  ) => Promise<void>;
  private unsubscribe: () => void;
  private previewId = '';
  private admittedHash = '';
  private snapshotHash = '';
  private desiredHash: string | undefined;
  private sourcePending = true;
  private opening = false;
  private sourceWork = false;
  private picking = false;
  private committing = false;
  private halted = false;
  private disposed = false;
  private generation = 0;
  private sequence = 0;
  private revision = 0;
  private appliedRevision = 0;
  private observation: number[] | null = null;
  private queue?: TransientPreviewQueue<Work, Frame>;

  constructor(input: {
    api: Api;
    root: string;
    path: string;
    publish: (state: NativeScenePreviewState) => void;
    choose: (id: string | null, additive: boolean) => void;
    known: (id: string) => boolean;
    commit: (edit: SceneTransformEdit, sourceHash: string) => Promise<void>;
  }) {
    this.api = input.api;
    this.root = input.root;
    this.path = input.path;
    this.publish = input.publish;
    this.choose = input.choose;
    this.known = input.known;
    this.commit = input.commit;
    this.unsubscribe = this.api.onSceneRenderRetired((event) => {
      if (this.disposed || this.halted || event.previewId !== this.previewId)
        return;
      // A normal source-readmission result retires before its IPC returns. All
      // unexpected failures still terminate this owner; no blanket retry.
      if (this.sourceWork && !event.error) return;
      this.fail(Error(event.error ?? '场景预览会话已结束，请刷新画面。'));
    });
  }
  private update(patch: Partial<NativeScenePreviewState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.publish(this.state);
  }
  private retire() {
    ++this.generation;
    this.queue?.dispose();
    this.queue = undefined;
    const id = this.previewId;
    this.previewId = '';
    if (id) void this.api.modelResourcePreviewCancel(id).catch(() => {});
  }
  fail(error: unknown) {
    if (this.disposed || this.halted) return;
    this.halted = true;
    this.retire();
    this.update({ status: 'error', transforming: false, error: String(error) });
  }
  cancel() {
    if (this.disposed) return;
    this.halted = true;
    this.retire();
    this.update({ status: 'cancelled', transforming: false });
  }
  dispose() {
    this.disposed = true;
    this.retire();
    this.unsubscribe();
  }

  source(hash: string | undefined, error?: string) {
    if (this.disposed || this.halted) return;
    if (error) {
      this.fail(Error(error));
      return;
    }
    const pending = this.sourcePending;
    this.desiredHash = hash;
    if (!hash) {
      this.sourcePending = true;
      this.update({ status: this.state.result ? 'revalidating' : 'loading' });
      return;
    }
    if (!/^[a-f0-9]{64}$/u.test(hash)) {
      this.fail(Error('场景源版本无效。'));
      return;
    }
    if (this.opening) return;
    if (!this.previewId) {
      void this.open(hash);
      return;
    }
    if (hash === this.admittedHash && !pending) return;
    this.sourcePending = true;
    this.update({ status: 'revalidating' });
    if (!this.picking) this.enqueue({ kind: 'source', sourceHash: hash });
  }
  private async open(hash: string) {
    this.retire();
    const generation = this.generation;
    this.previewId = 'scene_' + crypto.randomUUID().replaceAll('-', '');
    const id = this.previewId;
    this.opening = true;
    this.sequence = 0;
    this.revision = 0;
    this.appliedRevision = 0;
    this.admittedHash = hash;
    this.snapshotHash = '';
    this.sourcePending = true;
    this.committing = false;
    this.picking = false;
    this.update({
      status: this.state.result ? 'revalidating' : 'loading',
      transforming: false,
      error: undefined,
      pickNote: undefined,
    });
    try {
      const reply = await this.api.sceneRenderPreview(
        { requestId: id, path: this.path, expectedSourceHash: hash },
        this.root,
      );
      if (this.disposed || this.halted || generation !== this.generation)
        return;
      if (!reply.ok) throw Error(reply.error.code + ': ' + reply.error.message);
      const image = checkImage(reply.value, id, this.path, hash, true);
      this.snapshotHash = image.snapshotHash;
      this.queue = new TransientPreviewQueue(
        (work) =>
          this.run(work, generation).catch((error) => {
            if (generation === this.generation) this.fail(error);
            throw error;
          }),
        (frame) => this.accept(frame, generation),
        (error) => this.fail(error),
        true,
      );
      this.sourcePending = this.desiredHash !== hash;
      this.update({
        status: this.sourcePending ? 'revalidating' : 'ready',
        result: image,
        geometry: image.selectionGeometry,
        sequence: 0,
      });
      if (this.desiredHash && this.desiredHash !== hash)
        this.enqueue({ kind: 'source', sourceHash: this.desiredHash });
      else if (this.observation) {
        this.update({ status: 'updating' });
        this.enqueue({ kind: 'view', matrix: this.observation });
      }
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    } finally {
      if (generation === this.generation) this.opening = false;
    }
  }
  private enqueue(
    work:
      | Omit<Extract<Work, { kind: 'view' }>, 'revision'>
      | Omit<Extract<Work, { kind: 'transform' }>, 'revision'>
      | Omit<Extract<Work, { kind: 'source' }>, 'revision'>,
  ) {
    this.queue?.request({ ...work, revision: ++this.revision } as Work);
  }
  private async run(work: Work, generation: number): Promise<Frame> {
    if (this.disposed || this.halted || generation !== this.generation)
      throw Error('预览已关闭。');
    const sequence = ++this.sequence,
      id = this.previewId + '_v' + sequence;
    const identity = {
      previewId: this.previewId,
      requestId: id,
      sequence,
      expectedSourceHash: this.admittedHash,
    };
    if (work.kind === 'source') {
      this.sourceWork = true;
      try {
        const response = await this.api.sceneRenderSource(
          { ...identity, nextSourceHash: work.sourceHash },
          this.root,
        );
        if (!response.ok)
          throw Error(response.error.code + ': ' + response.error.message);
        const result = response.value;
        if (result.kind === 'source-readmission') {
          if (
            result.requestId !== id ||
            result.path !== this.path ||
            result.sourceHash !== work.sourceHash ||
            result.previousSourceHash !== identity.expectedSourceHash
          )
            throw Error('场景重新准入版本无效。');
          return { work, sequence, readmission: work.sourceHash };
        }
        if (
          result.kind !== 'source-adopted' ||
          typeof result.reusedFrame !== 'boolean'
        )
          throw Error('源接续响应无效。');
        const image = checkImage(
          result.image,
          id,
          this.path,
          work.sourceHash,
          true,
          this.snapshotHash,
        );
        this.admittedHash = work.sourceHash;
        return { work, sequence, image };
      } finally {
        this.sourceWork = false;
      }
    }
    const response =
      work.kind === 'view'
        ? await this.api.sceneRenderView(
            { ...identity, worldMatrix: work.matrix },
            this.root,
          )
        : await this.api.sceneRenderTransform(
            { ...identity, edit: work.edit },
            this.root,
          );
    if (!response.ok)
      throw Error(response.error.code + ': ' + response.error.message);
    return {
      work,
      sequence,
      image: checkImage(
        response.value,
        id,
        this.path,
        identity.expectedSourceHash,
        work.kind === 'transform',
        this.snapshotHash,
      ),
    };
  }
  private accept(frame: Frame, generation: number) {
    if (this.disposed || this.halted || generation !== this.generation) return;
    if (frame.readmission) {
      void this.open(this.desiredHash ?? frame.readmission);
      return;
    }
    const { work, image } = frame;
    if (!image) return;
    this.appliedRevision = work.revision;
    if (work.kind === 'view') this.observation = work.matrix;
    if (work.kind === 'source') {
      this.sourcePending = this.desiredHash !== work.sourceHash;
      this.committing = false;
    }
    const last = work.revision === this.revision;
    const finish = work.kind === 'transform' && last ? work.finish : undefined;
    const canCommit =
      finish === 'commit' &&
      !this.sourcePending &&
      this.desiredHash === this.admittedHash;
    this.update({
      result: image,
      geometry: image.selectionGeometry ?? this.state.geometry,
      sequence: frame.sequence,
      transforming:
        work.kind === 'source' || finish === 'cancel'
          ? false
          : this.state.transforming,
      status: this.sourcePending
        ? 'revalidating'
        : canCommit
          ? 'committing'
          : last
            ? 'ready'
            : 'updating',
      pickNote: undefined,
    });
    if (canCommit && work.kind === 'transform' && work.edit) {
      this.committing = true;
      void this.commit(work.edit, this.admittedHash).catch((error) => {
        if (generation === this.generation) this.fail(error);
      });
    }
  }
  get canView() {
    return (
      !this.disposed &&
      !this.halted &&
      !this.opening &&
      !this.sourcePending &&
      !this.picking &&
      !this.committing &&
      !this.state.transforming &&
      !!this.state.result
    );
  }
  view(matrix: number[] | null) {
    if (!this.canView) return;
    this.update({ status: 'updating' });
    this.enqueue({ kind: 'view', matrix });
  }
  beginTransform() {
    if (
      !this.canView ||
      this.state.status !== 'ready' ||
      this.appliedRevision !== this.revision
    )
      return false;
    this.update({ transforming: true });
    return true;
  }
  transform(edit: SceneTransformEdit | null, finish?: 'commit' | 'cancel') {
    if (
      this.disposed ||
      this.halted ||
      !this.state.transforming ||
      this.committing ||
      this.picking ||
      this.sourcePending
    )
      return;
    this.update({ status: 'updating' });
    this.enqueue({ kind: 'transform', edit, finish });
  }
  async pick(point: [number, number], additive: boolean) {
    if (!this.canView || this.appliedRevision !== this.revision) return;
    const sequence = ++this.sequence,
      id = this.previewId + '_p' + sequence,
      generation = this.generation,
      frame = this.state.sequence;
    this.picking = true;
    this.update({ status: 'picking', pickNote: undefined });
    try {
      const response = await this.api.sceneRenderPick(
        {
          previewId: this.previewId,
          requestId: id,
          sequence,
          expectedSourceHash: this.admittedHash,
          frameSequence: frame,
          point,
        },
        this.root,
      );
      if (this.disposed || this.halted || generation !== this.generation)
        return;
      if (!response.ok)
        throw Error(response.error.code + ': ' + response.error.message);
      const hit = response.value;
      if (
        !validScenePickHit(hit) ||
        hit.requestId !== id ||
        hit.path !== this.path ||
        hit.sourceHash !== this.admittedHash ||
        hit.snapshotHash !== this.snapshotHash ||
        hit.frameSequence !== frame ||
        hit.stateHash !== this.state.result?.stateHash
      )
        throw Error('场景选择结果版本无效。');
      const known = hit.objectId === null || this.known(hit.objectId);
      if (!this.sourcePending && !hit.unavailableDraws && known)
        this.choose(hit.objectId, additive);
      this.update({
        status: this.sourcePending ? 'revalidating' : 'ready',
        pickNote: hit.unavailableDraws
          ? `${hit.unavailableDraws}项几何不可查询，已保留选择，请使用对象树。`
          : !known
            ? '命中对象不属于当前场景，请使用对象树。'
            : undefined,
      });
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    } finally {
      if (generation === this.generation) {
        this.picking = false;
        if (this.sourcePending && this.desiredHash && !this.halted)
          this.enqueue({ kind: 'source', sourceHash: this.desiredHash });
      }
    }
  }
}
