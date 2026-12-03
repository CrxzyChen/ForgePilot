import { ProjectError } from '../contracts/project.ts';
import type { NativeUiAuthoringView } from '../contracts/native-ui-authoring.ts';
import type { NativeUiDeliveryV2 } from '../contracts/native-ui-session-v2.ts';
import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { prepareNativeUiAuthoringSource } from '../compiler/native-ui-authoring-source.ts';
import { readNativeUiPresentationResourceV2 } from '../compiler/native-ui-presentation-resource-v2.ts';
import { verifyNativeUiFontSourceV2 } from '../compiler/native-ui-font-verification-v2.ts';
import { NativeUiSessionOwnerV2 } from '../runtime-host/native-ui-session-owner-v2.ts';
import {
  copyNativeUiCommandV2,
  copyNativeUiPairV2,
} from '../resource-validation/native-ui-command-v2.ts';

const stale = () =>
  new ProjectError('NATIVE_UI_SESSION_STALE', '创作预览已关闭或被替换。');
function fields(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    throw new ProjectError(
      'NATIVE_UI_COMMAND_ARGUMENT',
      '创作预览参数不完整。',
    );
  return value as Record<string, unknown>;
}
function text(value: unknown, limit = 256): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value) > limit
  )
    throw new ProjectError(
      'NATIVE_UI_COMMAND_ARGUMENT',
      '创作预览文本超出容量。',
    );
  return value;
}

/** Workspace-owned scratch preview. No game instance, state bindings or actions.
 * A complete source replacement retires the old process before opening another. */
export class NativeUiAuthoringService {
  readonly #owner: NativeUiSessionOwnerV2;
  readonly #componentOwner: NativeUiSessionOwnerV2;
  #componentTask: Promise<unknown> | undefined;
  #componentAbort: AbortController | undefined;
  readonly #root: string;
  readonly #backend: NativeUiCompilerBackendV2;
  readonly #lifetime: AbortSignal;
  #epoch = 0;
  #abort: AbortController | undefined;
  #opening: Promise<NativeUiAuthoringView> | undefined;
  #view: NativeUiAuthoringView | undefined;
  #prepared:
    | Awaited<ReturnType<typeof prepareNativeUiAuthoringSource>>
    | undefined;
  constructor(
    root: string,
    executable: string,
    backend: NativeUiCompilerBackendV2,
    lifetime: AbortSignal,
    publish: NativeUiDeliveryV2,
  ) {
    this.#root = root;
    this.#backend = backend;
    this.#lifetime = lifetime;
    this.#owner = new NativeUiSessionOwnerV2({
      projectRoot: root,
      executable,
      observeWork: false,
      presentation: 'native-ui-paint-state/1',
      publish,
    });
    this.#componentOwner = new NativeUiSessionOwnerV2({
      projectRoot: root,
      executable,
      observeWork: false,
      presentation: 'native-ui-paint-state/1',
      publish: () => {},
    });
  }
  owns(token: string) {
    return this.#view?.token === token && this.#owner.owns(token);
  }
  #current(token: string) {
    if (this.#lifetime.aborted || !this.owns(token)) throw stale();
  }
  async execute(command: string, value: unknown) {
    if (this.#lifetime.aborted) throw stale();
    if (command === 'authoring.ui.component.inspect') {
      const a = fields(value, ['token', 'source', 'draft', 'baseHash']);
      const token = text(a.token),
        source = text(a.source),
        draft = text(a.draft, 4194304),
        baseHash = text(a.baseHash, 64);
      this.#current(token);
      if (this.#componentTask)
        throw new ProjectError('NATIVE_UI_SESSION_BUSY', '组件正在校验。');
      const epoch = this.#epoch;
      const abort = new AbortController();
      this.#componentAbort = abort;
      const current = () => {
        this.#current(token);
        if (epoch !== this.#epoch) throw stale();
      };
      const task = (async () => {
        try {
          const prepared = await prepareNativeUiAuthoringSource(
            this.#root,
            source,
            draft,
            baseHash,
            this.#backend,
            current,
            abort.signal,
            'file',
          );
          current();
          await ('kind' in prepared.source ? this.#componentOwner.openWithProjectResources(prepared.source,[960,540]) : this.#componentOwner.openWithResources(prepared.source,[960,540]));
          current();
          return {
            version: 'native-ui-component-view/1',
            source,
            baseHash,
            draft,
            images: prepared.source.images.map((image) => image.id),
          };
        } finally {
          await this.#componentOwner.close();
        }
      })();
      this.#componentTask = task;
      try {
        return await task;
      } finally {
        if (this.#componentTask === task) this.#componentTask = undefined;
        if (this.#componentAbort === abort) this.#componentAbort = undefined;
      }
    }
    if (command === 'authoring.ui.cancel') {
      fields(value, []);
      await this.close();
      return { closed: true };
    }
    if (command === 'authoring.ui.open') {
      const a = fields(value, ['source', 'draft', 'baseHash', 'viewport']);
      if (this.#opening)
        throw new ProjectError(
          'NATIVE_UI_SESSION_BUSY',
          '已有界面预览正在准备。',
        );
      const viewport = copyNativeUiPairV2(a.viewport, true);
      const source = text(a.source),
        draft = text(a.draft, 4194304),
        baseHash = text(a.baseHash, 64);
      const epoch = ++this.#epoch;
      this.#componentAbort?.abort();
      this.#abort?.abort();
      this.#view = undefined;
      this.#prepared = undefined;
      const abort = new AbortController();
      this.#abort = abort;
      const current = () => {
        if (
          epoch !== this.#epoch ||
          abort.signal.aborted ||
          this.#lifetime.aborted
        )
          throw stale();
      };
      const task = (async () => {
        await this.#owner.close();
        current();
        const prepared = await prepareNativeUiAuthoringSource(
          this.#root,
          source,
          draft,
          baseHash,
          this.#backend,
          current,
          abort.signal,
          source.endsWith('.ui-component.json') ? 'draft' : undefined,
        );
        current();
        const project = 'kind' in prepared.source ? prepared.source : undefined;
        const opened = await ('kind' in prepared.source ? this.#owner.openWithProjectResources(prepared.source,viewport) : this.#owner.openWithResources(prepared.source,viewport));
        current();
        const view: NativeUiAuthoringView = {
          version: 'native-ui-view/2',
          token: opened.token,
          source: {
            source,
            sha256: prepared.source.layout.sha256,
            bytes: prepared.source.layout.bytes,
          },
          nodes: prepared.source.layout.nodes,
          font: 'font' in prepared.source ? prepared.source.font.metadata : null,
          ...(project ? {projectFont:{id:project.fonts.id,faces:project.fonts.fonts.map(({id,sha256,bytes})=>({id,sha256,bytes}))}} : {}),
          catalog: prepared.catalog,
          images: prepared.source.images,
          observeWork: false,
          presentation: project ? 'native-ui-project-paint/1' : 'native-ui-paint-state/1',
          protectedNodes: prepared.protectedNodes,
        };
        this.#prepared = prepared;
        this.#view = view;
        return view;
      })();
      this.#opening = task;
      try {
        return await task;
      } catch (error) {
        await this.#owner.close();
        throw error;
      } finally {
        if (this.#opening === task) this.#opening = undefined;
        if (this.#abort === abort) this.#abort = undefined;
      }
    }
    const op = command.slice('authoring.ui.'.length);
    const keys: Record<string, string[]> = {
      close: ['token'],
      snapshot: ['token'],
      resize: ['token', 'viewport'],
      input: ['token', 'event'],
      scroll: ['token', 'node', 'offset'],
    };
    if (!command.startsWith('authoring.ui.') || !keys[op])
      throw new ProjectError(
        'NATIVE_UI_COMMAND_ARGUMENT',
        '未知创作预览命令。',
      );
    const a = fields(value, keys[op]!);
    const token = text(a.token);
    this.#current(token);
    if (op === 'close') {
      await this.close();
      return { closed: true };
    }
    let request: unknown;
    if (op === 'snapshot') request = { op };
    else if (op === 'resize') request = { op, viewport: a.viewport };
    else if (op === 'scroll') request = { op, id: a.node, offset: a.offset };
    else {
      const event = a.event as Record<string, unknown> | undefined;
      if (event?.type === 'wheel') {
        fields(event, ['type', 'point', 'delta', 'unit']);
        request = {
          op: 'wheel',
          point: event.point,
          delta: event.delta,
          unit: event.unit,
        };
      } else request = { op: 'input', event };
    }
    return this.#owner.request(token, copyNativeUiCommandV2(request));
  }
  async resource(token: string, id: string) {
    this.#current(token);
    const view = this.#view!;
    return readNativeUiPresentationResourceV2(
      this.#root,
      view,
      this.#prepared!.resources,
      id,
      this.#backend,
      () => this.#current(token),
    );
  }
  async font(token: string, id: string) {
    this.#current(token);
    return verifyNativeUiFontSourceV2(this.#view!, id, this.#backend, () =>
      this.#current(token),
    );
  }
  async close() {
    ++this.#epoch;
    this.#abort?.abort();
    this.#abort = undefined;
    this.#view = undefined;
    this.#prepared = undefined;
    const opening = this.#opening;
    const componentTask = this.#componentTask;
    this.#componentAbort?.abort();
    await this.#componentOwner.close();
    await this.#owner.close();
    await opening?.catch(() => {});
    await componentTask?.catch(() => {});
  }
}
