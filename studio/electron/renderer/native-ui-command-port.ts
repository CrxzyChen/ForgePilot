import type { NativeUiViewPort } from './native-ui-view.ts';
import type { StudioDesktopApi } from '../contracts.ts';

/** Bind once: never look up a new project or UI token while servicing old input. */
export function nativeUiCommandPort(
  execute: StudioDesktopApi['workspace']['nativeUi'],
  projectRoot: string,
  token: string,
  subscribe?: StudioDesktopApi['workspace']['subscribeNativeUi'],
): NativeUiViewPort {
  let closed = false;
  let closing: Promise<void> | undefined;
  async function call<T>(
    command: string,
    input: Record<string, unknown>,
  ): Promise<T> {
    const reply = await execute(projectRoot, command, { ...input, token });
    if (!reply.ok)
      throw Object.assign(new Error(reply.error.message), {
        code: reply.error.code,
      });
    return reply.value as T;
  }
  function active<T>(
    command: string,
    input: Record<string, unknown> = {},
  ): Promise<T> {
    if (closed) return Promise.reject(Error('NATIVE_UI_VIEW_CLOSED'));
    return call<T>(command, input).then((value) => {
      if (closed) throw Error('NATIVE_UI_VIEW_CLOSED');
      return value;
    });
  }
  return {
    subscribe: subscribe ? listener => subscribe(projectRoot,token,value => {
      if(value.version !== 'native-ui-publication/1')throw Error('NATIVE_UI_VIEW_VERSION');
      listener(value);
    }) : undefined,
    patch: (node, fields) => active('runtime.ui.patch', { node, fields }),
    snapshot: () => active('runtime.ui.snapshot'),
    input: (event) => active('runtime.ui.input', { event }),
    resize: (viewport) => active('runtime.ui.resize', { viewport }),
    scroll: (node, offset) => active('runtime.ui.scroll', { node, offset }),
    close: () => {
      if (!closing) {
        closed = true;
        closing = call('runtime.ui.close', {}).then(
          () => {},
          (error: unknown) => {
            // Teardown may race game stop or project replacement, which already
            // revoked this token. Other close failures remain visible.
            const code = (error as { code?: string }).code;
            if (
              code !== 'NATIVE_UI_SESSION_STALE' &&
              code !== 'WORKSPACE_CHANGED'
            )
              throw error;
          },
        );
      }
      return closing;
    },
  };
}
