import { ProjectError } from '../contracts/project.ts';
/** Explicit Studio connection only. Never retry a potentially committed command
 * or fall back to an independent world after a transport failure. */
export async function callNativeRuntimeBridge(
  projectRoot: string,
  name: string,
  args: Record<string, unknown>,
  connection: { url?: string; token?: string },
  signal?: AbortSignal,
): Promise<unknown> {
  if (!connection.url || !connection.token)
    throw new ProjectError(
      'RUNTIME_BRIDGE_CONNECTION',
      'Studio runtime bridge credentials are missing.',
    );
  let url: URL;
  try {
    url = new URL(connection.url);
  } catch {
    throw new ProjectError(
      'RUNTIME_BRIDGE_CONNECTION',
      'Invalid runtime bridge URL.',
    );
  }
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new ProjectError(
      'RUNTIME_BRIDGE_CONNECTION',
      'Runtime bridge must use the configured loopback endpoint.',
    );
  url.pathname = '/v1/runtime-tools';
  const body = JSON.stringify({ projectRoot, name, arguments: args });
  if (Buffer.byteLength(body) > 256 * 1024)
    throw new ProjectError(
      'RUNTIME_BRIDGE_REQUEST_LIMIT',
      'Runtime request exceeds 256 KiB.',
    );
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${connection.token}`,
        'content-type': 'application/json',
      },
      body,
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
        : AbortSignal.timeout(30000),
    });
  } catch {
    throw new ProjectError(
      'RUNTIME_BRIDGE_UNAVAILABLE',
      'Studio runtime bridge did not confirm the operation; no retry or local fallback was performed.',
    );
  }
  if (!response.body)
    throw new ProjectError(
      'RUNTIME_BRIDGE_RESPONSE',
      'Missing runtime response.',
    );
  const reader = response.body.getReader();
  let total = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > 4 * 1024 * 1024)
        throw new ProjectError(
          'RUNTIME_BRIDGE_RESPONSE_LIMIT',
          'Runtime reply exceeds 4 MiB.',
        );
      chunks.push(part.value);
    }
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError(
      'RUNTIME_BRIDGE_UNAVAILABLE',
      'Studio runtime reply was interrupted; operation outcome is unknown. No retry was performed.',
    );
  } finally {
    await reader.cancel().catch(() => {});
  }
  let result: {
    ok?: boolean;
    value?: unknown;
    error?: { code?: string; message?: string; details?: unknown };
  };
  try {
    result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ProjectError('RUNTIME_BRIDGE_RESPONSE', 'Invalid runtime reply.');
  }
  if (
    !result ||
    typeof result !== 'object' ||
    Array.isArray(result) ||
    typeof result.ok !== 'boolean' ||
    (result.ok && !Object.hasOwn(result, 'value')) ||
    (!result.ok &&
      result.error !== undefined &&
      (!result.error ||
        typeof result.error !== 'object' ||
        typeof result.error.code !== 'string' ||
        typeof result.error.message !== 'string'))
  )
    throw new ProjectError(
      'RUNTIME_BRIDGE_RESPONSE',
      'Invalid runtime response envelope.',
    );
  if (!response.ok || result?.ok !== true)
    throw new ProjectError(
      result?.error?.code ?? 'RUNTIME_BRIDGE_UNAVAILABLE',
      result?.error?.message ?? 'Studio runtime bridge rejected the operation.',
      result?.error?.details,
    );
  return result.value;
}
