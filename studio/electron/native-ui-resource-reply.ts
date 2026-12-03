import type { IpcMain, IpcMainInvokeEvent, WebContents } from 'electron';
import type { NativeUiPresentationResourceV2 } from '../contracts/native-ui-presentation-resource-v2.ts';
import { ProjectError } from '../contracts/project.ts';
import { IPC_CHANNELS } from './contracts.ts';
import { trustedCommandHandler } from './command-handler.ts';

type Pending = { frame: string; receipt: string; resource?: NativeUiPresentationResourceV2 };
/** One cold resource lane. The receiver acknowledges only after IPC cloning. */
export class NativeUiResourceReplyOwner {
  #pending: Pending | undefined;
  #reading = 0;
  async read(frame: string, receipt: unknown, read: () => Promise<NativeUiPresentationResourceV2>) {
    if (typeof receipt !== 'string' || !/^[0-9a-f-]{36}$/u.test(receipt))
      throw new ProjectError('NATIVE_UI_RESOURCE_RECEIPT_INVALID', 'Invalid resource receipt.');
    // Retirement invalidates delivery, but cannot cancel a running IO promise.
    // Allow one predecessor to drain while its replacement starts; repeated
    // navigation must not turn retired promises into an unbounded read queue.
    if (this.#pending || this.#reading >= 2)
      throw new ProjectError('NATIVE_UI_RESOURCE_BUSY', 'One resource reply may be in flight.');
    const pending: Pending = { frame, receipt };
    this.#pending = pending;
    this.#reading++;
    try {
      const resource = await read();
      if (this.#pending !== pending) {
        resource.bytes.buffer.transfer(0);
        throw new ProjectError('NATIVE_UI_SESSION_STALE', 'Resource reply receiver retired.');
      }
      pending.resource = resource;
      return resource;
    } catch (error) {
      if (this.#pending === pending) this.#pending = undefined;
      throw error;
    } finally {
      this.#reading--;
    }
  }
  acknowledge(frame: string, receipt: unknown): boolean {
    const pending = this.#pending;
    if (!pending || pending.frame !== frame || pending.receipt !== receipt || !pending.resource) return false;
    pending.resource.bytes.buffer.transfer(0);
    this.#pending = undefined;
    return true;
  }
  retire(framePrefix: string): void {
    if (!this.#pending?.frame.startsWith(framePrefix)) return;
    this.#pending.resource?.bytes.buffer.transfer(0);
    this.#pending = undefined;
  }
}

/** Internal transport receipts never become game/public resource identifiers. */
export function registerNativeUiResourceReply(
  ipc: Pick<IpcMain, 'handle'>,
  rendererUrl: string,
  read: (project: unknown, token: unknown, id: unknown) => Promise<NativeUiPresentationResourceV2>,
) {
  const owner = new NativeUiResourceReplyOwner();
  const watched = new WeakSet<WebContents>();
  const frameKey = (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    if (!frame || frame.isDestroyed() || frame.detached)
      throw new ProjectError('NATIVE_UI_SESSION_STALE', 'Resource reply frame retired.');
    return `${event.sender.id}/${frame.processId}/${frame.frameToken}`;
  };
  const watch = (sender: WebContents) => {
    if (watched.has(sender)) return;
    watched.add(sender);
    const prefix = `${sender.id}/`;
    sender.on('destroyed', () => owner.retire(prefix));
    sender.on('render-process-gone', () => owner.retire(prefix));
    sender.on('did-start-navigation', (details) => {
      if (details.isSameDocument && details.url === rendererUrl) return;
      if (details.isMainFrame) owner.retire(prefix);
      else if (details.frame) owner.retire(`${prefix}${details.frame.processId}/${details.frame.frameToken}`);
    });
  };
  ipc.handle(IPC_CHANNELS.workspaceNativeUiResource, (event, project, token, id, receipt) =>
    trustedCommandHandler(rendererUrl, () => {
      watch(event.sender);
      return owner.read(frameKey(event), receipt, () => read(project, token, id));
    })(event));
  ipc.handle(IPC_CHANNELS.workspaceNativeUiResourceReceived, (event, receipt) =>
    trustedCommandHandler(rendererUrl, () => ({ acknowledged: owner.acknowledge(frameKey(event), receipt) }))(event));
  return owner;
}
