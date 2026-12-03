import { NativeProjectSession as RuntimeProjectSession } from '../runtime-host/native-project-session.ts';
import { sessionProjectionFactories } from '../presentation/session-projection-factories.ts';

/** Control composition installs existing presentation ports; the host owns execution. */
export type NativeProjectSession = RuntimeProjectSession;
export const NativeProjectSession = {
  open(
    root: string,
    executable: string,
    options: Parameters<typeof RuntimeProjectSession.open>[2] = {},
  ) {
    return RuntimeProjectSession.open(
      root,
      executable,
      options,
      sessionProjectionFactories,
    );
  },
};
