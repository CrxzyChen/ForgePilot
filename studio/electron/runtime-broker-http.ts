import type { IncomingMessage, ServerResponse } from 'node:http';
import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { handleAssetBrokerRequest } from './asset-broker-http.ts';
import { ProjectError } from '../contracts/project.ts';
import { NATIVE_LIVE_TOOLS } from '../commands/native-live-tools.ts';
export function handleRuntimeBrokerRequest(
  options: {
    token: string;
    activeRoot: () => string | null;
    owner: () => StudioCommandRegistry;
  },
  request: IncomingMessage,
  response: ServerResponse,
) {
  return handleAssetBrokerRequest(
    {
      token: options.token,
      path: '/v1/runtime-tools',
      responseBytes: 4 * 1024 * 1024,
      activeRoot: options.activeRoot,
      dispatch: async (name, input) => {
        if (!NATIVE_LIVE_TOOLS.has(name))
          throw new ProjectError(
            'RUNTIME_BRIDGE_TOOL_UNSUPPORTED',
            'Live runtime command is not supported.',
          );
        const owner = options.owner(),
          root = options.activeRoot();
        const value = await owner.executeNativeLive(name, input);
        if (
          options.activeRoot() !== root ||
          options.owner() !== owner ||
          owner.lifetimeSignal.aborted
        )
          throw new ProjectError(
            'WORKSPACE_CHANGED',
            'Live runtime owner changed; result discarded.',
          );
        return value;
      },
    },
    request,
    response,
  );
}
