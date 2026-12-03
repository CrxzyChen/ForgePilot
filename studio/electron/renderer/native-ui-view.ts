import { NativeUiSurface } from './native-ui-surface.ts';
import { NativeUiInputBinding } from './native-ui-input.ts';
import { NativeUiViewport } from './native-ui-viewport.ts';
import type { NativeUiInputEvent, NativeUiInputReply, NativeUiStatePatch, NativeUiStateReply, NativeUiStatePublication } from '../../contracts/native-ui-protocol.ts';

export type NativeUiViewPort = {
  subscribe?(listener: (value: NativeUiStatePublication)=>void): Promise<()=>void>;
  patch?(node: string, fields: NativeUiStatePatch): Promise<NativeUiStateReply>;
  snapshot(): Promise<{ nodes: unknown; focus: string | null; sequence?: number }>;
  input(event: NativeUiInputEvent): Promise<NativeUiInputReply>;
  scroll(node: string, offset: number): ReturnType<NativeUiViewPort['resize']>;
  resize(
    viewport: [number, number],
  ): Promise<
    { changed: false } | { changed: true; nodes: unknown; focus: string | null; sequence?: number }
  >;
  close(): Promise<void>;
};
type Hooks = {
  deliver(event: NativeUiInputEvent, reply: NativeUiInputReply): void;
  resetGameInput(): void;
  failed(error: unknown): void;
  gameKey?: (code: string, pressed: boolean) => void;
};

/** Renderer ownership for one native UI session. The port must be bound to that
 * session; it must never resolve operations against the current global project. */
export class NativeUiView {
  readonly #surface: NativeUiSurface;
  readonly #root: HTMLElement;
  readonly #port: NativeUiViewPort;
  readonly #hooks: Hooks;
  #input: NativeUiInputBinding | undefined;
  #closed = false;
  #started = false;
  #closing: Promise<void> | undefined;
  #resizing = false;
  #viewport: NativeUiViewport | undefined;
  #unsubscribe: (()=>void) | undefined;
  #nodeSequences = new Map<string,number>();
  #focusSequence = 0;
  #buffer = new Map<string,NativeUiStatePublication['updates'][number]>();
  #bufferFocus: {sequence:number;focus:string|null} | undefined;


  constructor(root: HTMLElement, port: NativeUiViewPort, hooks: Hooks) {
    this.#root = root;
    this.#surface = new NativeUiSurface(root);
    this.#port = port;
    this.#hooks = hooks;
  }
  get work() {
    return {
      surface: this.#surface.work,
      input: this.#input?.work,
      closed: this.#closed,
      viewport: this.#viewport?.work,
    };
  }
  async start() {
    if (this.#closed || this.#started) throw Error('NATIVE_UI_VIEW_STATE');
    this.#started = true;
    try {
      if(this.#port.subscribe) {
        const unsubscribe=await this.#port.subscribe(value=>{
          if(this.#closed)return;
          try {this.#published(value);} catch(error) {void this.dispose().catch(closeError=>this.#hooks.failed(closeError));this.#hooks.failed(error);}
        });
        if(this.#closed){unsubscribe();throw Error('NATIVE_UI_VIEW_CLOSED');}
        this.#unsubscribe=unsubscribe;
      }
      const snapshot = await this.#port.snapshot();
      if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
      this.#surface.replace(snapshot.nodes);
      for(const node of snapshot.nodes as {id:string}[])this.#nodeSequences.set(node.id,snapshot.sequence ?? 0);
      this.#focus(snapshot.focus,snapshot.sequence);
      this.#input = new NativeUiInputBinding(this.#root, {
        route: async (event) => {
          const reply = await this.#port.input(event);
          if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
          if (reply.layout) this.#project(reply.layout,reply.sequence,true);
          return reply;
        },
        deliver: (event, reply) => {
          this.#focus(reply.focus,reply.sequence);
          this.#hooks.deliver(event, reply);
        },
        resetGameInput: () => this.#hooks.resetGameInput(),
        gameKey: this.#hooks.gameKey,
        failed: (error) => {
          void this.dispose().catch((closeError) =>
            this.#hooks.failed(closeError),
          );
          this.#hooks.failed(error);
        },
      });
      this.#applyUpdates([...this.#buffer.values()]);this.#buffer.clear();
      if(this.#bufferFocus)this.#focus(this.#bufferFocus.focus,this.#bufferFocus.sequence);
      this.#bufferFocus=undefined;
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }
  #focus(focus: string|null, sequence?: number) {
    if(sequence!==undefined && sequence<this.#focusSequence)return;
    this.#surface.setFocus(focus);
    if(sequence!==undefined)this.#focusSequence=sequence;
  }
  #project(nodes: unknown, sequence?: number, full = false) {
    if(full) {
      const ids=[...this.#nodeSequences.keys()];
      if(!Array.isArray(nodes) || nodes.length!==ids.length || nodes.some((node,i)=>!node || node.id!==ids[i]))throw Error('NATIVE_UI_SURFACE_STRUCTURE');
    }
    if(sequence===undefined){this.#surface.patchState(nodes);return;}
    if(!Array.isArray(nodes))throw Error('NATIVE_UI_PUBLICATION_INVALID');
    this.#applyUpdates(nodes.map(node=>({node,sequence})));
  }
  #applyUpdates(updates: NativeUiStatePublication['updates']) {
    const selected=updates.filter(u=>u.sequence>(this.#nodeSequences.get((u.node as {id:string}).id) ?? -1));
    this.#surface.patchState(selected.map(u=>u.node));
    for(const u of selected)this.#nodeSequences.set((u.node as {id:string}).id,u.sequence);
  }
  #published(value: NativeUiStatePublication) {
    if(value.version!=='native-ui-publication/1' || !Number.isSafeInteger(value.sequence) || value.sequence<1 || !Array.isArray(value.updates) || value.updates.length>4096 || (value.focus!==null && typeof value.focus!=='string'))throw Error('NATIVE_UI_PUBLICATION_INVALID');
    for(const u of value.updates) {
      if(!Number.isSafeInteger(u.sequence) || u.sequence<1 || u.sequence>value.sequence || !u.node || typeof (u.node as {id:string}).id!=='string')throw Error('NATIVE_UI_PUBLICATION_INVALID');
    }
    if(this.#input){this.#applyUpdates(value.updates);this.#focus(value.focus,value.sequence);return;}
    for(const u of value.updates) {
      const id=(u.node as {id:string}).id;
      if(!this.#buffer.has(id) && this.#buffer.size>=4096)throw Error('NATIVE_UI_PUBLICATION_CAPACITY');
      if(u.sequence>(this.#buffer.get(id)?.sequence ?? -1))this.#buffer.set(id,u);
    }
    if(value.sequence>(this.#bufferFocus?.sequence ?? -1))this.#bufferFocus={sequence:value.sequence,focus:value.focus};
  }
  /** Observe an untransformed, borderless container in logical CSS pixels. */
  observeViewport() {
    if (this.#closed || !this.#input || this.#viewport || this.#resizing)
      throw Error('NATIVE_UI_VIEW_STATE');
    this.#viewport = new NativeUiViewport(
      this.#root,
      (size) => this.resize(size),
      (error) => this.#hooks.failed(error),
    );
  }
  /** Consume a validated native projection, never author game state here. */
  patch(nodes: unknown) {
    if (this.#closed || !this.#input) throw Error('NATIVE_UI_VIEW_STATE');
    this.#surface.patch(nodes);
  }
  async updateState(node: string, fields: NativeUiStatePatch) {
    if (this.#closed || !this.#input) throw Error('NATIVE_UI_VIEW_STATE');
    if (!this.#port.patch) throw Error('NATIVE_UI_PATCH_UNSUPPORTED');
    const result = await this.#port.patch(node, fields);
    if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
    this.#project(result.nodes,result.sequence);
    this.#focus(result.focus,result.sequence);
    return result;
  }
  async resize(viewport: [number, number]) {
    const size: [number, number] = [viewport[0], viewport[1]];
    return this.#layout(() => this.#port.resize(size));
  }
  async scroll(node: string, offset: number) {
    return this.#layout(() => this.#port.scroll(node, offset));
  }
  async #layout(operation: () => ReturnType<NativeUiViewPort['resize']>) {
    if (this.#closed || !this.#input || this.#resizing)
      throw Error('NATIVE_UI_VIEW_STATE');
    this.#resizing = true;
    try {
      const result = await operation();
      if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
      if (result.changed) {
        this.#project(result.nodes,result.sequence,true);
        this.#focus(result.focus,result.sequence);
      }
    } catch (error) {
      const report = !!this.#viewport && !this.#closed;
      await this.dispose();
      if (report) this.#hooks.failed(error);
      throw error;
    } finally {
      this.#resizing = false;
    }
  }
  dispose(): Promise<void> {
    if (this.#closing) return this.#closing;
    this.#closed = true;
    this.#unsubscribe?.();this.#unsubscribe=undefined;
    this.#buffer.clear();this.#nodeSequences.clear();this.#bufferFocus=undefined;
    this.#viewport?.dispose();
    let cleanupFailed = false;
    let cleanupError: unknown;
    // Publish the closing Promise before callbacks: resetGameInput can reenter
    // disposal. Callback failure must not prevent closing the native process.
    this.#closing = Promise.resolve().then(async () => {
      await this.#port.close();
      if (cleanupFailed) throw cleanupError;
    });
    try {
      this.#input?.dispose();
    } catch (error) {
      cleanupFailed = true;
      cleanupError = error;
    } finally {
      this.#surface.dispose();
    }
    return this.#closing;
  }
}
