import type { IpcMainInvokeEvent } from 'electron';
import { ProjectError } from '../contracts/project.ts';
import { commandResult } from '../commands/command-result.ts';

/** Authenticate the calling renderer before invoking any application operation. */
export function trustedCommandHandler<Args extends unknown[], Value>(
  rendererUrl: string,
  operation: (...args: Args) => Value | Promise<Value>,
) {
  return (event: IpcMainInvokeEvent, ...args: Args) => {
    if (event.senderFrame?.url !== rendererUrl)
      throw new ProjectError(
        'STUDIO_IPC_SENDER_REJECTED',
        'IPC 请求不是来自受信任的 Studio renderer。',
      );
    return commandResult(() => operation(...args));
  };
}
