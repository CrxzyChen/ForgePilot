import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { commandError } from '../commands/command-result.ts';
export type AssetBrokerHttpOptions = {
  token: string;
  path?: string;
  responseBytes?: number;
  activeRoot: () => string | null;
  dispatch: (name: string, input: unknown) => Promise<unknown>;
};
function assetToolString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ProjectError(
      'ASSET_BROKER_ARGUMENT_INVALID',
      `${name} 必须是非空字符串。`,
    );
  }
  return value;
}
function sendAssetBrokerResponse(
  response: ServerResponse,
  status: number,
  value: unknown,
  responseBytes?: number,
): void {
  const body = JSON.stringify(value);
  if (responseBytes !== undefined && Buffer.byteLength(body) > responseBytes)
    throw new ProjectError(
      'RUNTIME_BRIDGE_RESPONSE_LIMIT',
      'Runtime reply exceeds the configured byte limit; operation may already be committed.',
    );
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}
export async function handleAssetBrokerRequest(
  options: AssetBrokerHttpOptions,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  try {
    if (
      request.method !== 'POST' ||
      request.url !== (options.path ?? '/v1/asset-tools') ||
      request.headers.authorization !== `Bearer ${options.token}`
    ) {
      sendAssetBrokerResponse(response, 404, { ok: false });
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.byteLength;
      if (size > 256 * 1024) {
        throw new ProjectError(
          'ASSET_BROKER_REQUEST_TOO_LARGE',
          '资源 Broker 请求超过 256 KiB 限制。',
        );
      }
      chunks.push(bytes);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      projectRoot?: unknown;
      name?: unknown;
      arguments?: unknown;
    };
    const activeRoot = options.activeRoot();
    if (
      !activeRoot ||
      typeof input.projectRoot !== 'string' ||
      resolve(input.projectRoot) !== resolve(activeRoot)
    ) {
      throw new ProjectError(
        'ASSET_BROKER_PROJECT_REJECTED',
        '资源 Broker 请求不属于当前打开项目。',
      );
    }
    const value = await options.dispatch(
      assetToolString(input.name, 'name'),
      input.arguments,
    );
    sendAssetBrokerResponse(
      response,
      200,
      { ok: true, value },
      options.responseBytes,
    );
  } catch (error) {
    sendAssetBrokerResponse(response, 400, {
      ok: false,
      error: commandError(error),
    });
  }
}
